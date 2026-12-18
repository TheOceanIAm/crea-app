import { useCallback, useMemo, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { KeyboardAwareScrollView } from '@/components/KeyboardAwareScrollView'
import { useFocusEffect, useRouter } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ChevronLeft } from 'lucide-react-native'
import { getAuthUser } from '@/lib/getAuthUser'
import { supabase } from '@/lib/supabase'
import { isCompanyProfile, resolveAppRole } from '@/lib/profileRole'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { Segmented } from '@/components/ui/Segmented'
import { color, size, space, type as typeScale } from '@/lib/theme'
import { parseIsoDateInput } from '@/lib/isoDateInput'
import { formatJobCategoryRoles } from '@/lib/jobCategoryRoles'
import {
  FEATURED_JOB_LISTING_ROLES,
  filterJobListingRoleCategories,
} from '@/lib/jobListingRoleCategories'
import {
  companyFreeJobListingLimitMessage,
  companyJobListingMonthStartUtc,
  companyJobListingPostCap,
} from '@/lib/company-plan'
import { proToolsUnlocked } from '@/lib/proEntitlement'

const BUDGET_TYPES = [
  { id: 'fixed', label: 'Fixed budget' },
  { id: 'day_rate', label: 'Day rate' },
  { id: 'negotiable', label: 'Negotiable' },
] as const
const LOCATIONS = [
  { id: 'on_site', label: 'On-site' },
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
] as const

export default function CompanyPostJobScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [roleFilter, setRoleFilter] = useState('')
  const [rolesExpanded, setRolesExpanded] = useState(false)
  const [budgetType, setBudgetType] = useState<(typeof BUDGET_TYPES)[number]['id']>('negotiable')
  const [budgetAmount, setBudgetAmount] = useState('')
  const [budgetCurrency, setBudgetCurrency] = useState('EUR')
  const [locationType, setLocationType] = useState<(typeof LOCATIONS)[number]['id']>('hybrid')
  const [description, setDescription] = useState('')
  const [prodStart, setProdStart] = useState('')
  const [prodEnd, setProdEnd] = useState('')

  useFocusEffect(
    useCallback(() => {
      let cancelled = false
      ;(async () => {
        const user = await getAuthUser()
        if (!user) {
          if (!cancelled) {
            setAllowed(false)
            setLoading(false)
            router.replace('/login')
          }
          return
        }
        const { data: p } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .single()
        const role = resolveAppRole(p?.role, user)
        if (!cancelled) {
          setAllowed(isCompanyProfile(role))
          setLoading(false)
        }
      })()
      return () => {
        cancelled = true
      }
    }, [router])
  )

  const filteredRoles = useMemo(
    () => filterJobListingRoleCategories(roleFilter),
    [roleFilter]
  )

  const toggleRole = useCallback((role: string) => {
    setSelectedCategories((prev) =>
      prev.includes(role) ? prev.filter((x) => x !== role) : [...prev, role]
    )
  }, [])

  const onPublish = async () => {
    const user = await getAuthUser()
    if (!user || !allowed) return
    const t = title.trim()
    if (!t) {
      Alert.alert('Project title', 'Please enter a project title.')
      return
    }
    if (selectedCategories.length === 0) {
      Alert.alert('Roles', 'Pick at least one role.')
      return
    }
    let amount: number | null = null
    if (budgetType !== 'negotiable') {
      const raw = budgetAmount.replace(',', '.').trim()
      const n = parseFloat(raw)
      if (Number.isNaN(n) || n <= 0) {
        Alert.alert('Budget', 'Enter a positive number for the budget or day rate.')
        return
      }
      amount = n
    }

    const curRaw = budgetCurrency.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3)
    const budget_currency = curRaw.length === 3 ? curRaw : 'EUR'

    const ps = prodStart.trim()
    const pe = prodEnd.trim()
    if ((ps && !pe) || (!ps && pe)) {
      Alert.alert('Production window', 'Enter both start and end (YYYY-MM-DD), or leave both empty.')
      return
    }
    const prodA = ps ? parseIsoDateInput(ps) : null
    const prodB = pe ? parseIsoDateInput(pe) : null
    if (ps && !prodA) {
      Alert.alert('Production window', 'Start date must be YYYY-MM-DD.')
      return
    }
    if (pe && !prodB) {
      Alert.alert('Production window', 'End date must be YYYY-MM-DD.')
      return
    }
    if (prodA && prodB && prodB < prodA) {
      Alert.alert('Production window', 'End date must be on or after start.')
      return
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('trial_ends_at, billing_status, stripe_sub_id')
      .eq('id', user.id)
      .maybeSingle()
    const unlocked = proToolsUnlocked({
      trialEndsAt: profile?.trial_ends_at,
      billingStatus: profile?.billing_status,
      stripeSubId: profile?.stripe_sub_id,
    })
    const cap = companyJobListingPostCap(unlocked ? 'pro' : 'free', false)
    if (Number.isFinite(cap)) {
      const monthStart = companyJobListingMonthStartUtc()
      const { count, error: countErr } = await supabase
        .from('jobs')
        .select('*', { count: 'exact', head: true })
        .eq('company_id', user.id)
        .gte('created_at', monthStart)
      if (countErr) {
        Alert.alert('Could not verify limit', countErr.message)
        return
      }
      if ((count ?? 0) >= cap) {
        Alert.alert(
          'Monthly listing limit reached',
          companyFreeJobListingLimitMessage(),
          [{ text: 'View plans', onPress: () => router.push('/paywall') }, { text: 'OK', style: 'cancel' }]
        )
        return
      }
    }

    setSaving(true)
    const { data: inserted, error } = await supabase
      .from('jobs')
      .insert({
        title: t,
        category: formatJobCategoryRoles(selectedCategories),
        budget_type: budgetType,
        budget_amount: amount,
        budget_currency,
        location_type: locationType,
        description: description.trim() || null,
        company_id: user.id,
        status: 'active',
        is_solo_workspace: false,
      })
      .select('id')
      .maybeSingle()
    if (!error && inserted?.id && prodA && prodB) {
      const { error: pErr } = await supabase
        .from('projects')
        .update({
          scheduling_start_date: prodA,
          scheduling_end_date: prodB,
        })
        .eq('id', inserted.id)
      if (pErr) {
        setSaving(false)
        Alert.alert(
          'Published without schedule',
          `${pErr.message}\n\nYour listing is live; open the project workspace Overview to set production dates.`
        )
        router.replace('/(tabs)/jobs')
        return
      }
    }
    setSaving(false)
    if (error) {
      Alert.alert(
        'Could not publish',
        'Could not publish this project. Try again in a moment.'
      )
      return
    }
    Alert.alert('Published', 'Your project is live in the feed.', [
      { text: 'OK', onPress: () => router.replace('/(tabs)/jobs') },
    ])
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
          <Pressable
            style={styles.backRow}
            onPress={() => returnToPreviousScreen(router)}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <View style={styles.center}>
            <Text style={styles.blockTitle}>Companies only</Text>
            <Text style={styles.blockSub}>
              The public job board is for company accounts. Freelancers create private projects (Dashboard → Private
              projects) and invite others there — those listings never appear in Jobs.
            </Text>
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          style={styles.backRow}
          onPress={() => returnToPreviousScreen(router)}
          accessibilityRole="button"
          accessibilityLabel="Tools"
        >
          <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          <Text style={styles.backText}>Tools</Text>
        </Pressable>
        <Text style={[typeScale.subScreenTitle, styles.headerTitle]}>Post a project</Text>
      </View>

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarInset + space.section }]}
      >
        <Text style={styles.sub}>Freelancers can apply from the Jobs tab. Review applicants on Pro.</Text>

        <Field
          label="Project title"
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Spring campaign — hero film"
        />
        <Text style={styles.hint}>
          Shown on the listing; freelancers see it prefilled in the invoice flow and can adjust it.
        </Text>

        <Text style={typeScale.label}>Roles</Text>
        <Text style={styles.hint}>
          Pick every discipline you need — shown as one listing; feed filters match any role.
        </Text>
        {selectedCategories.length > 0 ? (
          <View style={styles.chipRow}>
            {selectedCategories.map((c) => (
              <Chip key={`sel-${c}`} label={`${c} ×`} selected onPress={() => toggleRole(c)} />
            ))}
          </View>
        ) : null}
        {rolesExpanded ? (
          <>
            <Field
              label="Search roles"
              value={roleFilter}
              onChangeText={setRoleFilter}
              placeholder="Search roles…"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.chipRow}>
              {filteredRoles.length === 0 ? (
                <Text style={styles.roleEmpty}>No matching roles</Text>
              ) : (
                filteredRoles.map((c) => (
                  <Chip
                    key={c}
                    label={c}
                    selected={selectedCategories.includes(c)}
                    onPress={() => toggleRole(c)}
                  />
                ))
              )}
            </View>
            <Pressable
              style={styles.roleLessBtn}
              onPress={() => {
                setRolesExpanded(false)
                setRoleFilter('')
              }}
              accessibilityRole="button"
              accessibilityLabel="Show fewer roles"
            >
              <Text style={styles.roleLessBtnText}>Show fewer roles</Text>
            </Pressable>
          </>
        ) : (
          <View style={styles.chipRow}>
            {FEATURED_JOB_LISTING_ROLES.map((c) => (
              <Chip
                key={c}
                label={c}
                selected={selectedCategories.includes(c)}
                onPress={() => toggleRole(c)}
              />
            ))}
            <Chip label="Add role" accessibilityLabel="Show more roles" onPress={() => setRolesExpanded(true)} />
          </View>
        )}

        <Text style={typeScale.label}>Budget</Text>
        <Segmented
          options={BUDGET_TYPES.map((b) => ({ value: b.id, label: b.label }))}
          value={budgetType}
          onChange={(value) => setBudgetType(value as (typeof BUDGET_TYPES)[number]['id'])}
        />
        {budgetType !== 'negotiable' ? (
          <View style={styles.split}>
            <View style={styles.splitItem}>
              <Field
                label={budgetType === 'day_rate' ? 'Day rate' : 'Amount'}
                value={budgetAmount}
                onChangeText={setBudgetAmount}
                placeholder="e.g. 1200"
                keyboardType="decimal-pad"
              />
            </View>
            <View style={styles.currency}>
              <Field
                label="Currency"
                value={budgetCurrency}
                onChangeText={(x) => setBudgetCurrency(x.toUpperCase().replace(/[^A-Za-z]/g, '').slice(0, 3))}
                placeholder="EUR"
                autoCapitalize="characters"
                maxLength={3}
              />
            </View>
          </View>
        ) : null}
        {budgetType !== 'negotiable' ? (
          <Text style={styles.hint}>Currency is a three-letter ISO 4217 code.</Text>
        ) : null}

        <Text style={typeScale.label}>Location</Text>
        <Segmented
          options={LOCATIONS.map((l) => ({ value: l.id, label: l.label }))}
          value={locationType}
          onChange={(value) => setLocationType(value as (typeof LOCATIONS)[number]['id'])}
        />

        <Text style={typeScale.label}>Production window (optional)</Text>
        <Text style={styles.hint}>
          Inclusive dates for the whole job — blocks the lead freelancer&apos;s public calendar when active. Per-role
          lengths: Crew tab in the workspace.
        </Text>
        <View style={styles.split}>
          <View style={styles.splitItem}>
            <Field
              label="Start"
              value={prodStart}
              onChangeText={setProdStart}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
          <View style={styles.splitItem}>
            <Field
              label="End"
              value={prodEnd}
              onChangeText={setProdEnd}
              placeholder="YYYY-MM-DD"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
        </View>

        <Field
          label="Description"
          value={description}
          onChangeText={setDescription}
          placeholder="Deliverables, dates, kit, usage…"
          multiline
        />

        <Button
          label={saving ? 'Publishing…' : 'Publish project'}
          onPress={() => void onPublish()}
          disabled={saving}
        />
      </KeyboardAwareScrollView>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  scroll: { flex: 1 },
  content: { paddingHorizontal: space.screenX, gap: space.section, paddingTop: space.gap },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingHorizontal: space.screenX,
    minHeight: size.touch,
  },
  headerTitle: { flex: 1 },
  backRow: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  backText: { ...typeScale.rowMeta, color: color.text },
  sub: typeScale.rowMeta,
  hint: typeScale.caption,
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  roleLessBtn: { minHeight: size.touch, justifyContent: 'center', alignSelf: 'flex-start' },
  roleLessBtnText: { ...typeScale.pillButton, color: color.text },
  roleEmpty: { ...typeScale.rowMeta, width: '100%' },
  split: { flexDirection: 'row', gap: space.rowY },
  splitItem: { flex: 1, minWidth: 0 },
  currency: { width: 110 },
  blockTitle: { ...typeScale.subScreenTitle, textAlign: 'center', marginBottom: space.gap },
  blockSub: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
})
