import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE } from '@/lib/iconTheme'
import { isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'
import { freelancerHasInvoicing } from '@/lib/freelancerPlan'
import { loadProToolsPlan } from '@/lib/proEntitlement'
import { ACCOUNT_ROLE_COPY } from '@/lib/accountRoleCopy'
import { loadInvoiceBookedFeeForJob } from '@/lib/invoiceBookedFee'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type CompanyOption = { id: string; name: string }

export default function NewInvoiceScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const params = useLocalSearchParams<{ jobId?: string }>()
  const jobIdParam = useMemo(() => {
    const j = params.jobId
    if (typeof j === 'string' && j.trim()) return j.trim()
    if (Array.isArray(j) && j[0]) return String(j[0]).trim()
    return undefined
  }, [params.jobId])
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [needsProPlan, setNeedsProPlan] = useState(false)
  const [companies, setCompanies] = useState<CompanyOption[]>([])
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [currency, setCurrency] = useState('EUR')
  const [dueDate, setDueDate] = useState('')
  const [description, setDescription] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [saving, setSaving] = useState(false)
  const [linkedJobId, setLinkedJobId] = useState<string | null>(null)
  const [bookedFeeHint, setBookedFeeHint] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLinkedJobId(null)
    setSelectedCompany(null)
    setTitle('')
    setAmount('')
    setBookedFeeHint(null)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setAllowed(false)
      setLoading(false)
      return
    }

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    const role = resolveAppRole(profile?.role, user)
    const plan = await loadProToolsPlan(user.id)
    if (!isFreelancerProfile(role)) {
      setAllowed(false)
      setNeedsProPlan(false)
      setLoading(false)
      return
    }
    if (!freelancerHasInvoicing(plan)) {
      setAllowed(false)
      setNeedsProPlan(true)
      setLoading(false)
      return
    }

    setNeedsProPlan(false)
    setAllowed(true)

    const { data: apps } = await supabase
      .from('job_applications')
      .select('job_id')
      .eq('freelancer_id', user.id)

    const jobIdsFromApps = [...new Set((apps ?? []).map((a) => a.job_id).filter(Boolean))] as string[]

    let companyOptions: CompanyOption[] = []

    if (jobIdsFromApps.length > 0) {
      const { data: jobsFromApps } = await supabase.from('jobs').select('company_id').in('id', jobIdsFromApps)
      const companyIds = [...new Set((jobsFromApps ?? []).map((j) => j.company_id).filter(Boolean))] as string[]
      if (companyIds.length > 0) {
        const { data: profiles } = await supabase.from('profiles').select('id, name').in('id', companyIds)
        companyOptions = (profiles ?? []).map((p) => ({
          id: p.id,
          name: (p.name || 'Company').trim(),
        }))
      }
    }

    if (jobIdParam) {
      const { data: job } = await supabase
        .from('jobs')
        .select('id, title, company_id, project_status, status, is_solo_workspace')
        .eq('id', jobIdParam)
        .maybeSingle()

      if (job?.id && job.company_id) {
        const ps = String(job.project_status ?? '').toLowerCase()
        const st = String(job.status ?? '').toLowerCase()
        const completed = ps === 'completed' || st === 'closed'
        const soloOk = Boolean(job.is_solo_workspace) && job.company_id === user.id
        const { data: appRow } = await supabase
          .from('job_applications')
          .select('id')
          .eq('job_id', job.id)
          .eq('freelancer_id', user.id)
          .eq('status', 'accepted')
          .maybeSingle()
        const crewOk = !!appRow

        if (completed && (soloOk || crewOk)) {
          setLinkedJobId(job.id)
          setSelectedCompany(job.company_id)
          const { data: projectTitleRows } = await supabase
            .from('projects')
            .select('title, updated_at')
            .eq('job_id', job.id)
            .order('updated_at', { ascending: false })
            .limit(1)
          const projectTitleOverride =
            typeof projectTitleRows?.[0]?.title === 'string' ? projectTitleRows[0].title.trim() : ''
          const effectiveTitle = projectTitleOverride || (job.title || '').trim()
          setTitle(effectiveTitle || 'Invoice')
          const bookedFee = await loadInvoiceBookedFeeForJob(supabase, {
            jobId: job.id,
            freelancerId: user.id,
          })
          if (bookedFee && bookedFee.netFee > 0) {
            setAmount(
              String(
                Number.isInteger(bookedFee.netFee) ? bookedFee.netFee : bookedFee.netFee.toFixed(2)
              )
            )
            setBookedFeeHint(bookedFee.hint)
          }
          const { data: clientProf } = await supabase
            .from('profiles')
            .select('id, name')
            .eq('id', job.company_id)
            .maybeSingle()
          const nm = (clientProf?.name || (soloOk ? 'Your workspace' : 'Client')).trim()
          if (!companyOptions.some((c) => c.id === job.company_id)) {
            companyOptions.push({ id: job.company_id, name: nm })
          }
          companyOptions.sort((a, b) => a.name.localeCompare(b.name))
        }
      }
    }

    setCompanies(companyOptions)
    setLoading(false)
  }, [jobIdParam])

  useEffect(() => {
    load()
  }, [load])

  const onSave = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || !selectedCompany) {
      Alert.alert('Missing client', 'Select a company you have applied to.')
      return
    }
    const t = title.trim()
    if (!t) {
      Alert.alert('Project title', 'Please enter the project title shown on the invoice.')
      return
    }
    const amt = parseFloat(amount.replace(',', '.'))
    if (Number.isNaN(amt) || amt <= 0) {
      Alert.alert('Amount', 'Enter a valid amount.')
      return
    }

    let dueIso: string | null = null
    if (dueDate.trim()) {
      const d = new Date(dueDate.trim())
      if (Number.isNaN(d.getTime())) {
        Alert.alert('Due date', 'Use a valid date (YYYY-MM-DD).')
        return
      }
      dueIso = d.toISOString().slice(0, 10)
    }

    setSaving(true)
    let versionFields: { supersedes_invoice_id?: string; version_group_id?: string } = {}
    if (linkedJobId) {
      const { data: latestRows } = await supabase
        .from('invoices')
        .select('id, status, version_group_id, created_at')
        .eq('job_id', linkedJobId)
        .eq('freelancer_id', user.id)
        .eq('company_id', selectedCompany)
        .eq('is_latest', true)
        .order('created_at', { ascending: false })
        .limit(1)
      const latest = latestRows?.[0]
      if (latest) {
        const latestStatus = String(latest.status ?? '').toLowerCase()
        if (latestStatus === 'paid') {
          setSaving(false)
          Alert.alert('Invoice', 'This invoice is already paid. Creating another revision is blocked.')
          return
        }
        versionFields = {
          supersedes_invoice_id: String(latest.id),
          version_group_id:
            typeof latest.version_group_id === 'string' && latest.version_group_id.trim()
              ? latest.version_group_id
              : String(latest.id),
        }
      }
    }

    const { data: inserted, error } = await supabase
      .from('invoices')
      .insert({
        company_id: selectedCompany,
        freelancer_id: user.id,
        job_id: linkedJobId,
        invoice_project_title: t,
        amount: amt,
        currency: currency.trim().toUpperCase() || 'EUR',
        due_date: dueIso,
        description: description.trim() || null,
        invoice_number: invoiceNumber.trim() || null,
        status: 'pending',
        ...versionFields,
      })
      .select('id')
      .single()

    setSaving(false)
    if (error) {
      Alert.alert('Could not create invoice', error.message)
      return
    }
    void notifyExpoEvent({ kind: 'invoice', invoiceId: inserted.id, event: 'received' })
    router.replace(`/(tabs)/invoices/${inserted.id}`)
  }

  if (loading) {
    return (
      <ScreenBackground glow>
        <View style={styles.center}>
          <ActivityIndicator color={color.text} size="large" />
        </View>
      </ScreenBackground>
    )
  }

  if (!allowed) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.backLabel}>Invoices</Text>
          </TouchableOpacity>
          <View style={styles.blocked}>
            {needsProPlan ? (
              <>
                <Text style={styles.blockTitle}>Pro required</Text>
                <Text style={styles.blockSub}>
                  Invoicing is included with Pro. Upgrade to create and send invoices from the app.
                </Text>
                <Button label="Upgrade to Pro" onPress={() => router.push('/paywall')} />
              </>
            ) : (
              <>
                <Text style={styles.blockTitle}>{ACCOUNT_ROLE_COPY.invoiceHireOnlyTitle}</Text>
                <Text style={styles.blockSub}>{ACCOUNT_ROLE_COPY.invoiceHireOnlyBody}</Text>
              </>
            )}
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
        <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
        <Text style={styles.backLabel}>Invoices</Text>
      </TouchableOpacity>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarInset + space.section }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.title}>New invoice</Text>
        <Text style={styles.sub}>
          {linkedJobId
            ? 'Project linked — client is pre-selected when the job was marked completed.'
            : 'Companies listed here have roles you have applied to (same client pool as your applications).'}
        </Text>

        {companies.length === 0 ? (
          <Text style={styles.warn}>
            No clients yet. Apply to a job first, or open Finance when a completed project is ready to invoice.
          </Text>
        ) : (
          <View style={styles.card}>
            <Text style={styles.label}>Client (company)</Text>
            <View style={styles.chips}>
              {companies.map((c) => {
                const sel = selectedCompany === c.id
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.chip, sel && styles.chipSelected]}
                    onPress={() => setSelectedCompany(c.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: sel }}
                  >
                    <Text style={styles.chipText}>{c.name}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>
          </View>
        )}

        <Field
          label="Project title"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Spring campaign — director fee"
        />
        {linkedJobId ? (
          <Text style={styles.hintInline}>
            Prefilled from the project / listing; edit if the client expects a different wording.
          </Text>
        ) : null}

        {bookedFeeHint ? <Text style={styles.bookedHint}>{bookedFeeHint}</Text> : null}
        <View style={styles.row2}>
          <View style={styles.inputFlex}>
            <Field
              flush
              label="Amount"
              value={amount}
              onChangeText={setAmount}
              placeholder="0.00"
              keyboardType="decimal-pad"
            />
          </View>
          <View style={styles.curInput}>
            <Field
              flush
              label="Currency"
              value={currency}
              onChangeText={setCurrency}
              placeholder="EUR"
              autoCapitalize="characters"
            />
          </View>
        </View>

        <Field
          label="Due date (YYYY-MM-DD)"
          value={dueDate}
          onChangeText={setDueDate}
          placeholder="2026-04-30"
        />

        <Field
          label="Invoice no. (optional)"
          value={invoiceNumber}
          onChangeText={setInvoiceNumber}
          placeholder="INV-2026-001"
        />

        <Field
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          multiline
          placeholder="Line items, VAT note, PO number…"
        />

        <Button
          label={saving ? 'Saving…' : 'Create invoice'}
          onPress={onSave}
          disabled={saving || !selectedCompany || companies.length === 0}
          style={styles.saveBtn}
        />
      </ScrollView>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  blocked: { flex: 1, justifyContent: 'center', paddingHorizontal: space.screenX, gap: space.group },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: size.touch,
    paddingHorizontal: space.group,
    alignSelf: 'flex-start',
  },
  backLabel: { ...typeScale.button, color: color.text },
  scroll: { flex: 1 },
  content: { paddingHorizontal: space.screenX },
  title: { ...typeScale.subScreenTitle },
  sub: { ...typeScale.caption, marginTop: space.gap },
  warn: { ...typeScale.caption, color: color.warn, marginTop: space.section },
  card: { gap: space.group, marginTop: space.section },
  label: { ...typeScale.label },
  bookedHint: { ...typeScale.caption, marginTop: space.gap },
  hintInline: { ...typeScale.caption, marginTop: space.gap },
  chips: { gap: space.gap },
  chip: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.rowY,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
  },
  chipSelected: { backgroundColor: color.selectedFill },
  chipText: { ...typeScale.body },
  row2: { flexDirection: 'row', alignItems: 'flex-start', gap: space.group, marginTop: space.section },
  inputFlex: { flex: 1 },
  curInput: { width: 110 },
  saveBtn: { marginTop: space.section },
  blockTitle: { ...typeScale.subScreenTitle },
  blockSub: { ...typeScale.caption },
})
