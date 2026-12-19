import { useMemo, type ReactNode } from 'react'
import { View, Text, Pressable, StyleSheet, Image } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { ChevronDown, ChevronUp } from 'lucide-react-native'
import { ICON_STROKE } from '@/lib/iconTheme'
import { money } from '@/lib/invoiceFormatting'
import { openCreaWebPath } from '@/lib/creaWeb'
import { setScreenReturn } from '@/lib/screenReturn'
import { isCeoProfile, isCompanyProfile, isFreelancerProfile } from '@/lib/profileRole'
import { isFreelancerPro } from '@/lib/freelancerPlan'
import {
  parseCeoSnapshot,
  quickActionsForRole,
  sanitizeCeoRpcError,
  type DashboardOverviewData,
  type DashboardQuickAction,
  type DashboardStatCard,
  type IncomeTotals,
} from '@/lib/dashboardOverview'
import { DashboardSkeleton } from '@/components/ScreenSkeletons'
import { OwnProjectsSection } from '@/components/OwnProjectsSection'
import { PlatformTrialBanners } from '@/components/PlatformTrialBanners'
import { GlassCard } from '@/components/ui/GlassCard'
import { IndexRow } from '@/components/ui/IndexRow'
import type { MetricItem } from '@/components/ui/MetricRow'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

const COMPANY_MENU_ORDER = ['Projects', 'Applications', 'Talent pool', 'Finance', 'Settings']

export function DashboardOverviewSection({
  overview,
  loading,
  collapsed,
  onToggleCollapsed,
  showCollapseToggle = true,
}: {
  overview: DashboardOverviewData | null
  loading: boolean
  collapsed: boolean
  onToggleCollapsed: () => void
  /** Off in bottom-sheet dashboard (close via sheet header). */
  showCollapseToggle?: boolean
}) {
  const router = useRouter()

  const role = overview?.role ?? null
  const name = overview?.name ?? ''
  const avatarUrl = overview?.avatarUrl
  const company = isCompanyProfile(role ?? undefined)
  const stats = company ? (overview?.stats ?? []) : []
  const income = overview?.income
  const freelancerPlan = overview?.freelancerPlan ?? 'free'
  const companyPlan = overview?.companyPlan ?? 'free'

  const quickActions = useMemo(
    () => quickActionsForRole(role, { freelancerPlan, companyPlan }),
    [role, freelancerPlan, companyPlan]
  )

  const workspaceOnly = isFreelancerProfile(role ?? undefined) && !isFreelancerPro(freelancerPlan)

  if (loading && !overview) {
    return (
      <View style={styles.shell}>
        <DashboardSkeleton />
      </View>
    )
  }

  if (!overview) return null

  const firstName = name.split(' ')[0] || name || 'there'

  const collapseToggle = showCollapseToggle ? (
    <Pressable
      style={styles.collapseBtn}
      onPress={onToggleCollapsed}
      accessibilityRole="button"
      accessibilityLabel={collapsed ? 'Show overview' : 'Hide overview'}
    >
      <Text style={styles.collapseLabel}>{collapsed ? 'Show overview' : 'Hide overview'}</Text>
      {collapsed ? (
        <ChevronDown size={16} color={color.textMuted} strokeWidth={ICON_STROKE} />
      ) : (
        <ChevronUp size={16} color={color.textMuted} strokeWidth={ICON_STROKE} />
      )}
    </Pressable>
  ) : null

  const trialBanners = (
    <PlatformTrialBanners
      userId={overview.userId}
      role={role}
      trialEndsAt={overview.trialEndsAt}
      accountCreatedAt={overview.accountCreatedAt}
      hasStripeCustomer={overview.hasStripeCustomer}
    />
  )

  if (collapsed) {
    return (
      <View style={styles.shell}>
        {trialBanners}
        <View style={styles.collapsedRow}>
          <View style={styles.collapsedGreeting}>
            <Text style={styles.collapsedHey}>Hey, {firstName}</Text>
            {stats.length > 0 ? (
              <View style={styles.chipRow}>
                {stats.map((s) => (
                  <View key={s.label} style={styles.chip}>
                    <Text style={styles.chipValue}>{s.value}</Text>
                    <Text style={styles.chipLabel}>{s.label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          {collapseToggle}
        </View>
      </View>
    )
  }

  if (isCeoProfile(role ?? undefined)) {
    return (
      <CeoDashboard
        overview={overview}
        name={name}
        firstName={firstName}
        avatarUrl={avatarUrl}
        trialBanners={trialBanners}
        collapseToggle={collapseToggle}
        router={router}
      />
    )
  }

  const menu = menuActions(quickActions, company)
  const metrics = company ? companyMetrics(stats, income) : freelancerRest(income)
  const paidAmount = company && income ? money(income.paid, income.currency) : null
  const leadMetric =
    !company && income
      ? { value: money(income.paid, income.currency), label: 'Paid' }
      : null

  return (
    <View style={styles.shell}>
      {trialBanners}
      <OwnProjectsSection paidAmount={paidAmount} leadMetric={leadMetric} metrics={metrics} />
      {workspaceOnly ? (
        <View style={styles.note}>
          <Text style={typeScale.rowTitle}>Free plan</Text>
          <Text style={styles.noteBody}>
            Free includes jobs and Workspace. Pro adds applications, invoices, and production tools.
          </Text>
        </View>
      ) : null}
      <View>
        {menu.map((action, index) => (
          <IndexRow
            key={action.label}
            title={action.label}
            detail={menuDetail(action, stats, income)}
            divider={index < menu.length - 1}
            disabled={!!action.disabled}
            onPress={() => openQuickAction(router, action)}
          />
        ))}
      </View>
      {collapseToggle}
    </View>
  )
}

function CeoDashboard({
  overview,
  name,
  firstName,
  avatarUrl,
  trialBanners,
  collapseToggle,
  router,
}: {
  overview: DashboardOverviewData
  name: string
  firstName: string
  avatarUrl: string | null | undefined
  trialBanners: ReactNode
  collapseToggle: ReactNode
  router: ReturnType<typeof useRouter>
}) {
  const snap = overview.ceoSnap ?? parseCeoSnapshot(null)
  const ceoRpcError = sanitizeCeoRpcError(overview.ceoRpcError)
  const openFromDashboard = (go: () => void) => {
    setScreenReturn('/(tabs)/dashboard')
    go()
  }

  const statDefs: { label: string; value: string; sub: string; onPress: () => void }[] = [
    {
      label: 'Platform users',
      value: String(snap.all_users),
      sub: 'Freelancers + companies',
      onPress: () => openFromDashboard(() => router.push('/(tabs)/ceo-users' as Href)),
    },
    {
      label: 'New users',
      value: String(snap.new_users),
      sub: 'Last 7 days',
      onPress: () =>
        openFromDashboard(() =>
          router.push({ pathname: '/(tabs)/ceo-users', params: { view: 'recent' } } as Href)
        ),
    },
    {
      label: 'Active projects',
      value: String(snap.active_jobs),
      sub: 'Open listings',
      onPress: () => openFromDashboard(() => router.push('/(tabs)/jobs')),
    },
    {
      label: 'Completed',
      value: String(snap.completed_jobs),
      sub: 'Closed / filled',
      onPress: () => openFromDashboard(() => router.push('/(tabs)/jobs')),
    },
  ]

  const ceoQuick: { label: string; onPress: () => void }[] = [
    { label: 'Users', onPress: () => openFromDashboard(() => router.push('/(tabs)/ceo-users' as Href)) },
    { label: 'Companies', onPress: () => openFromDashboard(() => router.push('/(tabs)/ceo-companies' as Href)) },
    { label: 'Subscriptions', onPress: () => openFromDashboard(() => router.push('/(tabs)/ceo-revenue' as Href)) },
    { label: 'Job pool', onPress: () => openFromDashboard(() => router.push('/(tabs)/jobs')) },
    { label: 'Settings', onPress: () => openFromDashboard(() => router.push('/(tabs)/ceo-settings' as Href)) },
  ]

  return (
    <View style={styles.shell}>
      {trialBanners}
      <View style={styles.identity}>
        <View style={styles.identityText}>
          <Text style={styles.kicker}>Welcome back</Text>
          <Text style={typeScale.screenTitle}>{firstName}</Text>
          <Text style={typeScale.rowMeta}>Platform CEO</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile preview"
          style={styles.avatar}
          onPress={() => {
            setScreenReturn('/(tabs)/dashboard')
            router.push('/(tabs)/profile-preview' as Href)
          }}
        >
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
          ) : (
            <Text style={typeScale.rowTitle}>{name.charAt(0).toUpperCase() || 'C'}</Text>
          )}
        </Pressable>
      </View>

      {ceoRpcError ? (
        <View style={styles.warn}>
          <Text style={styles.warnTitle}>Couldn’t load CEO metrics</Text>
          <Text style={styles.warnBody}>{ceoRpcError}</Text>
        </View>
      ) : null}

      {!ceoRpcError && overview.ceoSnap != null && !overview.ceoSnap.ok ? (
        <View style={styles.warn}>
          <Text style={styles.warnTitle}>CEO access not active</Text>
          <Text style={styles.warnBody}>Your profile role must be ceo in profiles.</Text>
        </View>
      ) : null}

      <SectionLabel label="Platform overview" />
      <GlassCard>
        <View style={styles.ceoGrid}>
          {statDefs.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}, ${item.value}`}
              onPress={item.onPress}
              style={styles.ceoCell}
            >
              <Text style={typeScale.metric}>{item.value}</Text>
              <Text style={styles.ceoLabel}>{item.label}</Text>
              <Text style={styles.ceoSub}>{item.sub}</Text>
            </Pressable>
          ))}
        </View>
      </GlassCard>
      <View>
        {ceoQuick.map((action, index) => (
          <IndexRow
            key={action.label}
            title={action.label}
            divider={index < ceoQuick.length - 1}
            onPress={action.onPress}
          />
        ))}
      </View>
      {collapseToggle}
    </View>
  )
}

function menuActions(actions: DashboardQuickAction[], company: boolean): DashboardQuickAction[] {
  const hidden = new Set(['Messages'])
  if (company) hidden.add('Post project')
  const visible = actions.filter((action) => !hidden.has(action.label))
  if (!company) return visible
  return [...visible].sort((a, b) => {
    const ai = COMPANY_MENU_ORDER.indexOf(a.label)
    const bi = COMPANY_MENU_ORDER.indexOf(b.label)
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi)
  })
}

function menuDetail(
  action: DashboardQuickAction,
  stats: DashboardStatCard[],
  income: IncomeTotals | null | undefined
): string | undefined {
  if (action.disabled && action.hint) return action.hint
  if (action.label === 'Projects') {
    const active = stats.find((item) => item.label === 'Active projects')
    if (active) return `${active.value} active`
  }
  if (action.label === 'Applications') {
    const pending = stats.find((item) => item.label === 'Pending apps')
    if (pending) return `${pending.value} to review`
  }
  if (action.label === 'Finance' && income) return `${money(income.incoming, income.currency)} open`
  return action.hint
}

function companyMetrics(
  stats: DashboardStatCard[],
  income: IncomeTotals | null | undefined
): MetricItem[] {
  const pending = stats.find((item) => item.label === 'Pending apps')
  const open = stats.find((item) => item.label === 'Open invoices')
  const items: MetricItem[] = []
  if (pending) items.push({ value: pending.value, label: 'Applications' })
  if (open) items.push({ value: open.value, label: 'Open invoices' })
  if (income) items.push({ value: money(income.overdue, income.currency), label: 'Overdue' })
  return items
}

function freelancerRest(income: IncomeTotals | null | undefined): MetricItem[] {
  if (!income) return []
  return [
    { value: money(income.incoming, income.currency), label: 'Incoming' },
    { value: money(income.overdue, income.currency), label: 'Overdue' },
  ]
}

function openQuickAction(router: ReturnType<typeof useRouter>, action: DashboardQuickAction) {
  if (action.disabled) return
  if (action.href) {
    setScreenReturn('/(tabs)/dashboard')
    router.push(action.href as Href)
    return
  }
  if (action.webPath) void openCreaWebPath(action.webPath)
}

const styles = StyleSheet.create({
  shell: { gap: space.section },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.rowY,
  },
  identityText: { flex: 1, gap: space.gap / 2 },
  kicker: {
    ...typeScale.caption,
    color: color.textMuted,
  },
  avatar: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: size.touch,
    height: size.touch,
  },
  warn: {
    backgroundColor: color.warnFill,
    borderColor: color.warnBorder,
    borderWidth: 1,
    borderRadius: radius.block,
    padding: space.cardPad,
    gap: space.gap,
  },
  warnTitle: {
    ...typeScale.rowTitle,
    color: color.warn,
  },
  warnBody: {
    ...typeScale.body,
    color: color.text,
  },
  ceoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  ceoCell: {
    width: '50%',
    gap: space.gap / 2,
    paddingVertical: space.rowY,
  },
  ceoLabel: {
    ...typeScale.caption,
    color: color.textOnGlass,
  },
  ceoSub: {
    ...typeScale.caption,
    color: color.textMuted,
  },
  note: { gap: space.gap },
  noteBody: { ...typeScale.caption },
  collapseBtn: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
  },
  collapseLabel: { ...typeScale.label },
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.gap,
  },
  collapsedGreeting: { flex: 1, gap: space.gap },
  collapsedHey: { ...typeScale.rowTitle },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  chip: {
    paddingHorizontal: space.rowY,
    paddingVertical: space.gap,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    gap: space.gap / 2,
  },
  chipValue: { ...typeScale.rowTitle },
  chipLabel: { ...typeScale.caption },
})
