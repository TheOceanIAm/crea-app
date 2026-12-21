import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  RefreshControl,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { useFocusEffect } from '@react-navigation/native'
import { supabase } from '@/lib/supabase'
import { ChevronLeft } from 'lucide-react-native'
import { IconButton } from '@/components/ui/IconButton'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { CardHero } from '@/components/ui/CardHero'
import { GlassCard } from '@/components/ui/GlassCard'
import { ListRow } from '@/components/ui/ListRow'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { Segmented } from '@/components/ui/Segmented'
import { StatusTag } from '@/components/ui/StatusTag'
import {
  formatDate,
  freelancerInvoiceStatusLabel,
  freelancerInvoiceStatusTone,
  invoiceStatusLabel,
  money,
  statusVariant,
} from '@/lib/invoiceFormatting'
import { color, space, type as typeScale } from '@/lib/theme'
import {
  cacheInvoicesList,
  hydrateInvoicesListFromDisk,
  loadInvoicesListCache,
  readCachedInvoicesList,
  type InvoiceListRow,
  type InvoiceBudgetOverview,
  type InvoiceMonthlyPoint,
  type ReadyInvoiceJob,
} from '@/lib/invoicesListLoad'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'

function FinanceHeader() {
  const router = useRouter()
  return (
    <View style={styles.header}>
      <IconButton
        accessibilityLabel="Back"
        onPress={() => returnToPreviousScreen(router)}
        icon={<ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
      />
      <Text style={styles.title}>Finance</Text>
    </View>
  )
}

type InvoiceRow = InvoiceListRow
type BudgetOverview = InvoiceBudgetOverview
type MonthlyPoint = InvoiceMonthlyPoint

function invoiceRole(item: InvoiceRow): string {
  const role = item.invoice_role_label?.trim()
  if (role) return role
  if (Array.isArray(item.invoice_role_lines)) {
    const labels = item.invoice_role_lines
      .map((line) => {
        if (!line || typeof line !== 'object') return ''
        const label = (line as { label?: unknown }).label
        return typeof label === 'string' ? label.trim() : ''
      })
      .filter(Boolean)
    if (labels.length) return labels.join(' · ')
  }
  return item.description?.trim() || 'Invoice'
}

function readInitialInvoices() {
  const uid = peekWarmedOverview()?.userId
  if (!uid) {
    return {
      loading: true,
      rows: [] as InvoiceRow[],
      perspective: null as 'company' | 'freelancer' | null,
      budgetOverview: null as BudgetOverview | null,
      showBudgetOverview: false,
      monthlyPaid: [] as MonthlyPoint[],
      annualBudgetAmount: '',
      annualBudgetCurrency: 'EUR',
      annualBudgetYear: String(new Date().getFullYear()),
      invoicingAllowed: true,
      readyToInvoice: [] as ReadyInvoiceJob[],
    }
  }
  const cached = readCachedInvoicesList(uid)
  if (!cached) {
    return {
      loading: true,
      rows: [] as InvoiceRow[],
      perspective: null as 'company' | 'freelancer' | null,
      budgetOverview: null as BudgetOverview | null,
      showBudgetOverview: false,
      monthlyPaid: [] as MonthlyPoint[],
      annualBudgetAmount: '',
      annualBudgetCurrency: 'EUR',
      annualBudgetYear: String(new Date().getFullYear()),
      invoicingAllowed: true,
      readyToInvoice: [] as ReadyInvoiceJob[],
    }
  }
  return {
    loading: false,
    rows: cached.rows,
    perspective: cached.perspective,
    budgetOverview: cached.budgetOverview,
    showBudgetOverview: cached.showBudgetOverview,
    monthlyPaid: cached.monthlyPaid,
    annualBudgetAmount: cached.annualBudgetAmount,
    annualBudgetCurrency: cached.annualBudgetCurrency,
    annualBudgetYear: cached.annualBudgetYear,
    invoicingAllowed: cached.invoicingAllowed,
    readyToInvoice: cached.readyToInvoice,
  }
}

function invoiceStatusTone(status: string): {
  tone: 'good' | 'warn' | 'neutral'
  dotColor?: string
} {
  const variant = statusVariant(status)
  if (variant === 'paid') return { tone: 'good' }
  if (variant === 'overdue') return { tone: 'warn' }
  return { tone: 'neutral', dotColor: color.textOnGlass }
}

function timeAgo(str: string) {
  const t = new Date(str).getTime()
  if (Number.isNaN(t)) return 'now'
  const diff = Date.now() - t
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

function applyInvoicesCache(
  cached: ReturnType<typeof readInitialInvoices>,
  setters: {
    setRows: (v: InvoiceRow[]) => void
    setPerspective: (v: 'company' | 'freelancer' | null) => void
    setBudgetOverview: (v: BudgetOverview | null) => void
    setShowBudgetOverview: (v: boolean) => void
    setMonthlyPaid: (v: MonthlyPoint[]) => void
    setAnnualBudgetAmount: (v: string) => void
    setAnnualBudgetCurrency: (v: string) => void
    setAnnualBudgetYear: (v: string) => void
    setInvoicingAllowed: (v: boolean) => void
    setReadyToInvoice: (v: ReadyInvoiceJob[]) => void
    setError: (v: string | null) => void
  }
) {
  setters.setRows(cached.rows)
  setters.setPerspective(cached.perspective)
  setters.setBudgetOverview(cached.budgetOverview)
  setters.setShowBudgetOverview(cached.showBudgetOverview)
  setters.setMonthlyPaid(cached.monthlyPaid)
  setters.setAnnualBudgetAmount(cached.annualBudgetAmount)
  setters.setAnnualBudgetCurrency(cached.annualBudgetCurrency)
  setters.setAnnualBudgetYear(cached.annualBudgetYear)
  setters.setInvoicingAllowed(cached.invoicingAllowed)
  setters.setReadyToInvoice(cached.readyToInvoice)
  setters.setError(null)
}

export default function InvoicesListScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const boot = useRef(readInitialInvoices()).current
  const lastFetchedAt = useRef(boot.loading ? 0 : Date.now())
  const [rows, setRows] = useState<InvoiceRow[]>(boot.rows)
  const [loading, setLoading] = useState(boot.loading)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [perspective, setPerspective] = useState<'company' | 'freelancer' | null>(boot.perspective)
  const [budgetOverview, setBudgetOverview] = useState<BudgetOverview | null>(boot.budgetOverview)
  const [showBudgetOverview, setShowBudgetOverview] = useState(boot.showBudgetOverview)
  const [monthlyPaid, setMonthlyPaid] = useState<MonthlyPoint[]>(boot.monthlyPaid)
  const [annualBudgetAmount, setAnnualBudgetAmount] = useState(boot.annualBudgetAmount)
  const [annualBudgetCurrency, setAnnualBudgetCurrency] = useState(boot.annualBudgetCurrency)
  const [annualBudgetYear, setAnnualBudgetYear] = useState(boot.annualBudgetYear)
  const [savingAnnualBudget, setSavingAnnualBudget] = useState(false)
  const [annualBudgetOpen, setAnnualBudgetOpen] = useState(false)
  const [segment, setSegment] = useState<'invoices' | 'budget'>('invoices')
  const [parties, setParties] = useState<Record<string, string>>({})
  const [invoicingAllowed, setInvoicingAllowed] = useState(boot.invoicingAllowed)
  const [readyToInvoice, setReadyToInvoice] = useState<ReadyInvoiceJob[]>(boot.readyToInvoice)

  const load = useCallback(async (opts?: { force?: boolean }) => {
    if (!opts?.force && lastFetchedAt.current > 0 && Date.now() - lastFetchedAt.current < 30_000) {
      setLoading(false)
      setRefreshing(false)
      return
    }
    setError(null)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      setRefreshing(false)
      return
    }

    let cached = readCachedInvoicesList(user.id)
    if (!cached) {
      await hydrateInvoicesListFromDisk(user.id)
      cached = readCachedInvoicesList(user.id)
    }
    if (cached) {
      applyInvoicesCache(
        {
          loading: false,
          rows: cached.rows,
          perspective: cached.perspective,
          budgetOverview: cached.budgetOverview,
          showBudgetOverview: cached.showBudgetOverview,
          monthlyPaid: cached.monthlyPaid,
          annualBudgetAmount: cached.annualBudgetAmount,
          annualBudgetCurrency: cached.annualBudgetCurrency,
          annualBudgetYear: cached.annualBudgetYear,
          invoicingAllowed: cached.invoicingAllowed,
          readyToInvoice: cached.readyToInvoice,
        },
        {
          setRows,
          setPerspective,
          setBudgetOverview,
          setShowBudgetOverview,
          setMonthlyPaid,
          setAnnualBudgetAmount,
          setAnnualBudgetCurrency,
          setAnnualBudgetYear,
          setInvoicingAllowed,
          setReadyToInvoice,
          setError,
        }
      )
      setLoading(false)
    }

    const data = await loadInvoicesListCache(user)
    applyInvoicesCache(
      {
        loading: false,
        rows: data.rows,
        perspective: data.perspective,
        budgetOverview: data.budgetOverview,
        showBudgetOverview: data.showBudgetOverview,
        monthlyPaid: data.monthlyPaid,
        annualBudgetAmount: data.annualBudgetAmount,
        annualBudgetCurrency: data.annualBudgetCurrency,
        annualBudgetYear: data.annualBudgetYear,
        invoicingAllowed: data.invoicingAllowed,
        readyToInvoice: data.readyToInvoice,
      },
      {
        setRows,
        setPerspective,
        setBudgetOverview,
        setShowBudgetOverview,
        setMonthlyPaid,
        setAnnualBudgetAmount,
        setAnnualBudgetCurrency,
        setAnnualBudgetYear,
        setInvoicingAllowed,
        setReadyToInvoice,
        setError,
      }
    )
    if (data.error) setError(data.error)
    cacheInvoicesList(user.id, data)
    lastFetchedAt.current = Date.now()
    setLoading(false)
    setRefreshing(false)
  }, [loading])

  useFocusEffect(
    useCallback(() => {
      void load({ force: true })
    }, [load])
  )

  useEffect(() => {
    const ids = [
      ...new Set(
        rows
          .map((row) => (perspective === 'company' ? row.freelancer_id : row.company_id))
          .filter((id): id is string => Boolean(id))
      ),
    ]
    if (!ids.length) {
      setParties({})
      return
    }
    let cancelled = false
    void supabase
      .from('profiles')
      .select('id, name')
      .in('id', ids)
      .then(({ data }) => {
        if (cancelled || !data) return
        const next: Record<string, string> = {}
        for (const profile of data) {
          next[profile.id] = (profile.name || '').trim() || 'CREA'
        }
        setParties(next)
      })
    return () => {
      cancelled = true
    }
  }, [rows, perspective])

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return
      const onChange = () => void load({ force: true })
      channel = supabase
        .channel(`finance-ready-${user.id}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'jobs' }, onChange)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'projects' }, onChange)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'invoices' }, onChange)
        .subscribe()
    })()
    return () => {
      if (channel) void supabase.removeChannel(channel)
    }
  }, [load])

  const onRefresh = () => {
    setRefreshing(true)
    void load({ force: true })
  }

  const saveAnnualBudget = async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return
    const rawAmount = annualBudgetAmount.trim()
    const parsedAmount = rawAmount === '' ? null : Number(rawAmount.replace(',', '.'))
    if (parsedAmount != null && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
      Alert.alert('Budget', 'Please enter a valid non-negative yearly budget.')
      return
    }
    const parsedYear = Number(annualBudgetYear.trim())
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 3000) {
      Alert.alert('Budget', 'Please enter a valid budget year (e.g. 2026).')
      return
    }
    const currency = annualBudgetCurrency.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'EUR'
    setSavingAnnualBudget(true)
    const { error } = await supabase
      .from('profiles')
      .update({
        annual_budget_amount: parsedAmount,
        annual_budget_currency: currency,
        annual_budget_year: parsedYear,
      })
      .eq('id', user.id)
    setSavingAnnualBudget(false)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    Alert.alert('Saved', 'Annual budget was updated.')
    await load()
  }

  if (loading) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <FinanceHeader />
          <View style={styles.loadingPad}>
            <ScreenListSkeleton rows={6} />
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (perspective === 'freelancer' && !invoicingAllowed) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <FinanceHeader />
          <View style={styles.upgradeCenter}>
            <Text style={styles.upgradeTitle}>Invoicing is a Pro feature</Text>
            <Text style={styles.upgradeSub}>
              Upgrade to Pro to track earnings and see when completed projects are ready to invoice on creaservices.de.
            </Text>
            <Button label="Upgrade to Pro" onPress={() => router.push('/paywall')} />
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  const paidCount = rows.filter((r) => String(r.status).toLowerCase() === 'paid').length
  const pendingCount = rows.filter((r) => String(r.status).toLowerCase() === 'pending').length
  const overdueCount = rows.filter((r) => String(r.status).toLowerCase() === 'overdue').length
  const parsedAnnualBudget = Number(annualBudgetAmount.trim().replace(',', '.'))
  const annualBudgetValue =
    budgetOverview?.annualBudget ??
    (annualBudgetAmount.trim() && Number.isFinite(parsedAnnualBudget) ? parsedAnnualBudget : null)
  const annualSpent = budgetOverview?.paidInvoices ?? 0
  const annualRemaining = annualBudgetValue != null ? annualBudgetValue - annualSpent : null
  const annualCurrency = annualBudgetCurrency.trim() || budgetOverview?.currency || 'EUR'
  const annualProgress =
    annualBudgetValue != null && annualBudgetValue > 0
      ? Math.min(1, Math.max(0, annualSpent / annualBudgetValue))
      : undefined

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <FinanceHeader />

      <View style={styles.segmentWrap}>
        <Segmented
          options={[
            { value: 'invoices', label: 'Invoices' },
            { value: 'budget', label: 'Budget' },
          ]}
          value={segment}
          onChange={(value) => {
            if (value === 'invoices' || value === 'budget') setSegment(value)
          }}
        />
      </View>

      <FlatList
        style={[styles.listFlex, { marginBottom: tabBarInset }]}
        data={segment === 'invoices' ? rows : []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            {segment === 'budget' && showBudgetOverview && budgetOverview ? (
              <>
                <GlassCard style={styles.summaryCard}>
                  <CardHero
                    kicker={
                      perspective === 'company'
                        ? `Total paid · ${paidCount}`
                        : `Earned · ${new Date().getFullYear()}`
                    }
                    hero={money(budgetOverview.paidInvoices, budgetOverview.currency)}
                    progress={perspective === 'company' ? annualProgress : undefined}
                    progressLabel="Annual budget spent"
                  />
                </GlassCard>
                {perspective === 'company' ? (
                  <View style={styles.budgetMetrics}>
                    <ListRow
                      title={`Pending · ${pendingCount}`}
                      value={money(budgetOverview.pendingCosts, budgetOverview.currency)}
                    />
                    <ListRow
                      title={`Overdue · ${overdueCount}`}
                      value={money(budgetOverview.overdueCosts, budgetOverview.currency)}
                    />
                    <ListRow
                      title={`Est. active · ${budgetOverview.projects}`}
                      value={money(budgetOverview.activeProjectCosts, budgetOverview.currency)}
                      divider={false}
                    />
                  </View>
                ) : (
                  <ListRow
                    title={`Pending · ${pendingCount}`}
                    value={money(budgetOverview.pendingCosts, budgetOverview.currency)}
                    divider={false}
                  />
                )}
              </>
            ) : null}
            {segment === 'invoices' && perspective === 'freelancer' && readyToInvoice.length > 0 ? (
              <View style={styles.readyBlock}>
                <Text style={styles.sectionLabel}>Ready to invoice</Text>
                {readyToInvoice.map((r, index) => (
                  <ListRow
                    key={r.jobId}
                    title={r.title}
                    meta={`${timeAgo(r.completedAt)} · Project completed, you can send an invoice.`}
                    divider={index < readyToInvoice.length - 1}
                  />
                ))}
              </View>
            ) : null}
            {segment === 'budget' && perspective === 'company' ? (
              <View style={styles.annualBudgetBlock}>
                <ListRow
                  title="Annual budget"
                  meta={annualBudgetAmount.trim() ? annualBudgetYear : 'Not set'}
                  value={
                    annualBudgetAmount.trim()
                      ? `${annualBudgetAmount.trim()} ${annualBudgetCurrency}`
                      : '+'
                  }
                  onPress={() => setAnnualBudgetOpen((open) => !open)}
                  divider={false}
                />
                {annualBudgetValue != null && annualRemaining != null ? (
                  <>
                    <ListRow title="Spent" value={money(annualSpent, annualCurrency)} />
                    <ListRow
                      title="Remaining"
                      value={money(annualRemaining, annualCurrency)}
                      divider={annualBudgetOpen}
                    />
                  </>
                ) : null}
                {annualBudgetOpen ? (
                  <View style={styles.annualFields}>
                    <Field
                      label="Year"
                      value={annualBudgetYear}
                      onChangeText={setAnnualBudgetYear}
                      placeholder="2026"
                      keyboardType="number-pad"
                    />
                    <Field
                      label="Currency"
                      value={annualBudgetCurrency}
                      onChangeText={setAnnualBudgetCurrency}
                      placeholder="EUR"
                      autoCapitalize="characters"
                    />
                    <Field
                      label="Amount"
                      value={annualBudgetAmount}
                      onChangeText={setAnnualBudgetAmount}
                      placeholder="e.g. 500000"
                      keyboardType="decimal-pad"
                    />
                    <Button
                      label={savingAnnualBudget ? 'Saving…' : 'Save annual budget'}
                      onPress={saveAnnualBudget}
                      disabled={savingAnnualBudget}
                      style={styles.annualSave}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
            {segment === 'invoices' && error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorTitle}>Couldn’t load invoices</Text>
                <Text style={styles.errorText}>{error}</Text>
                <Text style={styles.errorHint}>Try again in a moment.</Text>
              </View>
            ) : null}
          </>
        }
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.text} />
        }
        renderItem={({ item, index }) => {
          const freelancerView = perspective === 'freelancer'
          const freelancerTone = freelancerInvoiceStatusTone(item.status)
          const tone = freelancerView
            ? {
                tone: freelancerTone.tone,
                dotColor: freelancerTone.tone === 'neutral' ? color.textOnGlass : undefined,
              }
            : invoiceStatusTone(item.status)
          const statusLabel = freelancerView
            ? freelancerInvoiceStatusLabel(item.status, item.received_at)
            : invoiceStatusLabel(item.status)
          const partyId = perspective === 'company' ? item.freelancer_id : item.company_id
          const partyName = (partyId && parties[partyId]) || 'Invoice'
          const project = item.invoice_project_title || item.title || ''
          const roleLine = `${invoiceRole(item)}${project ? ` · ${project}` : ''}`
          return (
            <ListRow
              title={partyName}
              meta={`${roleLine}\nDue ${formatDate(item.due_date)}`}
              onPress={() => router.push(`/(tabs)/invoices/${item.id}`)}
              divider={index < rows.length - 1}
              trailing={
                <View style={styles.rowTrail}>
                  <Text style={styles.amount}>{money(item.amount, item.currency)}</Text>
                  <StatusTag label={statusLabel} tone={tone.tone} dotColor={tone.dotColor} />
                </View>
              }
            />
          )
        }}
        ListEmptyComponent={
          segment === 'invoices' && !error ? (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyText}>
                {perspective === 'freelancer' && readyToInvoice.length > 0
                  ? 'No sent invoices yet'
                  : 'No invoices yet'}
              </Text>
              <Text style={styles.emptySub}>
                {perspective === 'freelancer' && readyToInvoice.length > 0
                  ? 'Sent invoices will appear here.'
                  : 'Invoices you send or receive will show up here.'}
              </Text>
            </View>
          ) : null
        }
      />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  loadingPad: { paddingHorizontal: space.screenX, paddingTop: space.group },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    paddingHorizontal: space.screenX,
    paddingBottom: space.gap,
  },
  title: { ...typeScale.subScreenTitle, flex: 1 },
  segmentWrap: { paddingHorizontal: space.screenX, marginTop: space.section },
  listFlex: { flex: 1 },
  list: { paddingHorizontal: space.screenX, paddingTop: space.section, paddingBottom: space.sectionBreak },
  summaryCard: { marginBottom: space.section },
  budgetMetrics: { marginBottom: space.section },
  readyBlock: { marginTop: space.section },
  sectionLabel: { ...typeScale.label },
  annualBudgetBlock: { marginTop: space.sectionBreak },
  annualFields: {},
  annualSave: { marginTop: space.section },
  rowTrail: { alignItems: 'flex-end', gap: space.gap },
  amount: { ...typeScale.button, color: color.text },
  errorBox: { marginTop: space.section, gap: space.gap },
  errorTitle: { ...typeScale.rowTitle, color: color.warn },
  errorText: { ...typeScale.body },
  errorHint: { ...typeScale.caption },
  emptyWrap: { paddingVertical: space.sectionBreak, gap: space.gap },
  emptyText: { ...typeScale.rowTitle },
  emptySub: { ...typeScale.caption },
  upgradeCenter: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.screenX,
    paddingBottom: space.sectionBreak,
    gap: space.group,
  },
  upgradeTitle: { ...typeScale.subScreenTitle },
  upgradeSub: { ...typeScale.caption },
})
