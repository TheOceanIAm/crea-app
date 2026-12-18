import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useRouter, type Href } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ChevronLeft } from 'lucide-react-native'
import { ICON_STROKE } from '@/lib/iconTheme'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import { useCeoAccess } from '@/lib/useCeoAccess'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, size, space, type as typeScale } from '@/lib/theme'
import { formatCeoMrr } from '@/lib/ceoPlatformMetrics'

type SubscriptionBreakdown = {
  payingMrrEur: number
  payingCount: number
  payingFreelancerMrrEur: number
  payingFreelancerCount: number
  payingCompanyMrrEur: number
  payingCompanyCount: number
  onProTrial: number
  proViaVoucher: number
  revenueCatUnpriced: number
  legacyCatalogMrrEur: number
  legacyFreelancerPro: number
  legacyCompanyPro: number
  stripeConfigured: boolean
}

type PlanRow = { label: string; count: number; price: number }

function PlanBreakdown({
  title,
  rows,
  subtotal,
}: {
  title: string
  rows: PlanRow[]
  subtotal: number
}) {
  return (
    <View style={styles.breakdownCard}>
      <Text style={styles.breakdownTitle}>{title}</Text>
      {rows.map((row) => (
        <View key={row.label} style={styles.planRow}>
          <View style={styles.planLeft}>
            <Text style={styles.planLabel}>{row.label}</Text>
            <Text style={styles.planPrice}>
              {row.price > 0 ? `${formatCeoMrr(row.price)}/mo` : 'Free (€0)'}
            </Text>
          </View>
          <View style={styles.planRight}>
            <Text style={styles.planUsers}>{row.count} users</Text>
            <Text style={styles.planRev}>
              {row.price > 0 ? formatCeoMrr(row.count * row.price) : '—'}
            </Text>
          </View>
        </View>
      ))}
      <View style={styles.subtotalRow}>
        <Text style={styles.subtotalLabel}>Subtotal (paid tiers)</Text>
        <Text style={styles.subtotalValue}>{formatCeoMrr(subtotal)}/mo</Text>
      </View>
    </View>
  )
}

export default function CeoRevenueScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const { ready, allowed } = useCeoAccess()
  const [loading, setLoading] = useState(true)
  const [mrr, setMrr] = useState<SubscriptionBreakdown | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(
    async (isRefresh?: boolean) => {
      if (!allowed) return
      if (isRefresh) setRefreshing(true)
      else setLoading(true)
      setHint(null)
      try {
        const { data, error } = await fetchCreaApi<SubscriptionBreakdown>('/api/app/ceo-subscription-metrics')
        if (error || !data || typeof data.payingMrrEur !== 'number') {
          throw new Error(error === 'HTTP 404' ? 'Subscription breakdown is not on the server yet.' : error || 'Could not load subscription data.')
        }
        setMrr(data)
      } catch (e) {
        setHint(e instanceof Error ? e.message : 'Could not load subscription data.')
        setMrr(null)
      }
      setLoading(false)
      setRefreshing(false)
    },
    [allowed]
  )

  useEffect(() => {
    if (ready && allowed) load()
  }, [ready, allowed, load])

  const freelancerRows = useMemo<PlanRow[]>(
    () => [
      {
        label: 'Paying',
        count: mrr?.payingFreelancerCount ?? 0,
        price: mrr?.payingFreelancerCount ? (mrr.payingFreelancerMrrEur / mrr.payingFreelancerCount) : 0,
      },
    ],
    [mrr]
  )

  const companyRows = useMemo<PlanRow[]>(
    () => [
      {
        label: 'Paying',
        count: mrr?.payingCompanyCount ?? 0,
        price: mrr?.payingCompanyCount ? mrr.payingCompanyMrrEur / mrr.payingCompanyCount : 0,
      },
    ],
    [mrr]
  )

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  if (!allowed) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <TouchableOpacity style={styles.backRow} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.center}>
          <Text style={styles.deniedTitle}>Access denied</Text>
          <Text style={styles.deniedSub}>This area is for CEO accounts only.</Text>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <TouchableOpacity style={styles.backRow} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
        <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
        <Text style={styles.backText}>Dashboard</Text>
      </TouchableOpacity>

      <Text style={styles.kicker}>Platform</Text>
      <Text style={styles.title}>Monthly revenue</Text>
      <Text style={styles.subtitle}>
        Paying MRR is money confirmed by Stripe or RevenueCat. Trials and voucher access are counted
        beside it, and they are not added into the euro amount.
      </Text>

      {hint ? (
        <View style={styles.hintBox}>
          <Text style={styles.hintText}>{hint}</Text>
        </View>
      ) : null}

      {loading && !mrr ? (
        <View style={styles.listPad}>
          <ActivityIndicator color={color.textOnGlass} />
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1, marginBottom: tabBarInset + space.group }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={color.textOnGlass} />
        }
      >
        {mrr ? (
          <>
            <View style={styles.heroGrid}>
              <View style={[styles.heroCard, styles.heroCardAccent]}>
                <Text style={styles.heroLabel}>Paying</Text>
                <Text style={styles.heroValue}>
                  {mrr.stripeConfigured ? formatCeoMrr(mrr.payingMrrEur) : '—'}
                </Text>
              </View>
              <View style={styles.heroCard}>
                <Text style={styles.heroLabel}>On Pro trial</Text>
                <Text style={styles.heroValueSm}>{mrr.onProTrial}</Text>
              </View>
              <View style={styles.heroCard}>
                <Text style={styles.heroLabel}>Voucher or partner code</Text>
                <Text style={styles.heroValueSm}>{mrr.proViaVoucher}</Text>
              </View>
              <View style={styles.heroCard}>
                <Text style={styles.heroLabel}>Before (list price)</Text>
                <Text style={styles.heroValueSm}>{formatCeoMrr(mrr.legacyCatalogMrrEur)}</Text>
              </View>
            </View>

            <PlanBreakdown
              title="Freelancer subscriptions"
              rows={freelancerRows}
              subtotal={mrr.payingFreelancerMrrEur}
            />
            <PlanBreakdown
              title="Company subscriptions"
              rows={companyRows}
              subtotal={mrr.payingCompanyMrrEur}
            />

            <View style={styles.infoCard}>
              <Text style={styles.infoText}>
                Before used {mrr.legacyFreelancerPro} freelancer Pro rows × €8.99 and {mrr.legacyCompanyPro}{' '}
                company Pro rows × €89. Paying now uses the provider amount
                {mrr.revenueCatUnpriced > 0
                  ? `. ${mrr.revenueCatUnpriced} RevenueCat subscription${mrr.revenueCatUnpriced === 1 ? '' : 's'} still have no stored euro amount.`
                  : '.'}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.linkOut}
              onPress={() => router.push('/(tabs)/invoices' as Href)}
              activeOpacity={0.75}
            >
              <Text style={styles.linkOutText}>Open job invoices (B2B) →</Text>
            </TouchableOpacity>
          </>
        ) : !loading ? (
          <Text style={styles.empty}>Could not load subscription revenue.</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.ground, paddingHorizontal: space.screenX },
  center: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch, alignSelf: 'flex-start' },
  backText: { ...typeScale.button, color: color.text },
  kicker: { ...typeScale.label, marginBottom: space.gap },
  title: { ...typeScale.screenTitle, marginBottom: space.gap },
  subtitle: { ...typeScale.caption, marginBottom: space.group },
  hintBox: { marginBottom: space.group },
  hintText: typeScale.caption,
  listPad: { paddingVertical: space.section },
  scrollContent: { paddingBottom: space.sectionBreak },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.group, marginBottom: space.section },
  heroCard: { width: '48%', flexGrow: 1, paddingVertical: space.rowY },
  heroCardAccent: {},
  heroLabel: { ...typeScale.label, marginBottom: space.gap },
  heroValue: typeScale.hero,
  heroValueSm: typeScale.metric,
  breakdownCard: { marginBottom: space.section },
  breakdownTitle: { ...typeScale.label, marginBottom: space.group },
  planRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: space.group,
    paddingVertical: space.rowY,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  planLeft: { flex: 1, minWidth: 0 },
  planLabel: typeScale.rowTitle,
  planPrice: { ...typeScale.caption, marginTop: space.gap },
  planRight: { alignItems: 'flex-end' },
  planUsers: typeScale.caption,
  planRev: { ...typeScale.rowTitle, marginTop: space.gap },
  subtotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: space.group,
    paddingTop: space.group,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  subtotalLabel: typeScale.caption,
  subtotalValue: typeScale.rowTitle,
  infoCard: { marginBottom: space.section },
  infoText: typeScale.caption,
  linkOut: { minHeight: size.touch, justifyContent: 'center', marginBottom: space.gap },
  linkOutText: { ...typeScale.button, color: color.text },
  empty: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center', marginTop: space.section },
  deniedTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  deniedSub: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center' },
})
