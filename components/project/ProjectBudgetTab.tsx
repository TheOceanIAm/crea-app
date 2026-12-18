import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  Modal,
  ActivityIndicator,
  Alert,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { ICON_STROKE } from '@/lib/iconTheme'
import { supabase } from '@/lib/supabase'
import {
  budgetVarianceTone,
  computeCrewSpendLines,
  computeCurrentCrewCost,
  crewCostForLoggedHours,
  computeCurrentHeadroom,
  computeCurrentOtherSpend,
  computeEquipmentSpend,
  computeForecastRemaining,
  computeWrapUpVariance,
  formatMoneyAmount,
  sumBudgetLineSpent,
  type CrewSpendLine,
  type CrewSpendMemberRow,
  type EquipmentSpendRow,
  type TimesheetHourEntry,
} from '@/lib/projectInternalBudget'
import { ProjectTimesheetPanel } from '@/components/project/ProjectTimesheetPanel'
import { ProjectClientPaymentStatus } from '@/components/project/ProjectClientBillingCard'
import { commonRentalPeriod, fetchProductionEquipment } from '@/lib/productionLists'
import { syncProjectListingBudget } from '@/lib/syncProjectListingBudget'
import { OfflinePackBanner } from '@/components/project/OfflinePackBanner'
import {
  equipmentSpendFromPack,
  isOfflineFetchError,
  readOfflinePack,
  resolveOfflineRead,
  subscribeOfflinePack,
  type OfflinePack,
} from '@/lib/offlinePack'
import { shareBudgetStatusPdf, type BudgetStatusProject } from '@/lib/budgetStatusPdf'
import { BudgetReceiptsPanel } from '@/components/project/BudgetReceiptsPanel'
import { applyServerSpent, receiptBlocksLine, type BudgetReceiptRow } from '@/lib/budgetReceiptLines'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { CardHero } from '@/components/ui/CardHero'
import { GlassCard } from '@/components/ui/GlassCard'
import { Segmented } from '@/components/ui/Segmented'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type BudgetSection = 'summary' | 'costs' | 'hours' | 'receipts' | 'targets'
type CostCardId = 'crew' | 'equipment' | 'other'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

function animateCostCard() {
  LayoutAnimation.configureNext(LayoutAnimation.create(200, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity))
}
type SummaryView = 'forecast' | 'current' | 'wrap'

const budgetSectionByProject = new Map<string, BudgetSection>()

type BudgetPlanRow = {
  project_id: string
  currency: string
  total_budget: number | null
  production_budget: number | null
  notes: string | null
}

type BudgetLineRow = {
  id: string
  project_id: string
  label: string
  planned_amount: number
  spent_amount: number
  sort_order: number
}

type LineDraft = {
  id: string
  label: string
  plannedStr: string
  spentStr: string
  sort_order: number
}

type Props = {
  projectId: string
  project?: BudgetStatusProject
  /** Solo / in-house workspaces have no crew tab — skip crew spend. */
  hideCrewBudgeting?: boolean
  /** Host mirrors the total onto the public listing. A budget manager does not. */
  mirrorListing?: boolean
}

function parseMoneyInput(raw: string): number | null {
  const t = raw.trim().replace(/\s+/g, '')
  if (!t) return null
  const n = Number(t.replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

function moneyToInput(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return ''
  return String(n)
}

const PRESETS = ['Food & beverage', 'Travel', 'Rental cars', 'Other']

function signedMoney(amount: number | null, currency: string): string {
  if (amount == null) return 'Set a budget'
  const sign = amount < 0 ? '−' : amount > 0 ? '+' : ''
  return `${sign}${formatMoneyAmount(Math.abs(amount), currency)}`
}

function MoneyRow({ label, value, strong, valueStyle }: { label: string; value: string; strong?: boolean; valueStyle?: object }) {
  return (
    <View style={styles.moneyRow}>
      <Text style={[styles.moneyLabel, strong ? styles.moneyLabelStrong : null]}>{label}</Text>
      <Text style={[styles.moneyValue, valueStyle]}>{value}</Text>
    </View>
  )
}

function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`
}

function formatHours(hours: number) {
  const rounded = Math.round(hours * 100) / 100
  return rounded % 1 === 0 ? String(rounded) : String(rounded)
}

function loggedForCrewLine(line: CrewSpendLine, entries: readonly TimesheetHourEntry[]) {
  const byDate = new Map<string, number>()
  for (const entry of entries) {
    if (entry.personKey !== line.profileIdKey || !(entry.hours > 0)) continue
    const date = entry.workDate.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    byDate.set(date, entry.hours)
  }
  let hours = 0
  let amount = 0
  for (const value of byDate.values()) {
    hours += value
    amount += crewCostForLoggedHours(value, line.dayRate)
  }
  return {
    logged: byDate.size > 0,
    hours: Math.round(hours * 100) / 100,
    amount: Math.round(amount * 100) / 100,
  }
}

function expenseParts(label: string): { title: string; category: string | null } {
  const trimmed = label.trim()
  if (!trimmed) return { title: 'Expense', category: null }
  const presets = [...PRESETS].sort((a, b) => b.length - a.length)
  for (const preset of presets) {
    if (trimmed === preset) return { title: preset, category: null }
    if (trimmed.startsWith(preset)) {
      const name = trimmed.slice(preset.length).trim()
      if (name) return { title: name, category: preset }
    }
  }
  return { title: trimmed, category: null }
}

function CostLine({
  title,
  meta,
  amount,
  last,
  onPress,
}: {
  title: string
  meta: string
  amount: string
  last: boolean
  onPress?: () => void
}) {
  const body = (
    <>
      <View style={styles.costLineCopy}>
        <Text style={typeScale.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={typeScale.rowMeta}>{meta}</Text>
      </View>
      <Text style={styles.costLineAmount}>{amount}</Text>
    </>
  )
  const rowStyle = [styles.costLine, last ? null : styles.costLineRule]
  if (!onPress) return <View style={rowStyle}>{body}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={rowStyle}>
      {body}
    </Pressable>
  )
}

function CostCard({
  title,
  count,
  amount,
  basis,
  expanded,
  onPress,
  children,
}: {
  title: string
  count: string
  amount: string
  basis?: string
  expanded: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <View style={styles.costCard}>
      <View pointerEvents="none" style={styles.costHighlight} />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={expanded ? `Collapse ${title}` : title}
        onPress={onPress}
        style={styles.costHead}
      >
        <View style={styles.costHeadCopy}>
          <Text style={typeScale.rowTitle} numberOfLines={1}>
            {title}
          </Text>
          <Text style={typeScale.rowMeta}>{count}</Text>
        </View>
        <Text style={styles.costSubtotal}>{amount}</Text>
        <ChevronDown
          size={20}
          color={color.textOnGlass}
          strokeWidth={ICON_STROKE}
          style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
        />
      </Pressable>
      {basis ? <Text style={styles.costBasis}>{basis}</Text> : null}
      {expanded ? <View style={styles.costBody}>{children}</View> : null}
    </View>
  )
}

export function ProjectBudgetTab({ projectId, project, hideCrewBudgeting = false, mirrorListing = true }: Props) {
  const [loading, setLoading] = useState(true)
  const [savingPlan, setSavingPlan] = useState(false)
  const [savingLines, setSavingLines] = useState(false)
  const [currency, setCurrency] = useState('EUR')
  const [totalStr, setTotalStr] = useState('')
  const [productionStr, setProductionStr] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([])
  const [members, setMembers] = useState<CrewSpendMemberRow[]>([])
  const [equipmentRows, setEquipmentRows] = useState<EquipmentSpendRow[]>([])
  const [deletedLineIds, setDeletedLineIds] = useState<string[]>([])
  const [sheetEntries, setSheetEntries] = useState<TimesheetHourEntry[]>([])
  const [usingOfflinePack, setUsingOfflinePack] = useState(false)
  const [packDownloadedAt, setPackDownloadedAt] = useState<string | null>(null)
  const [packMissingBudget, setPackMissingBudget] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [receipts, setReceipts] = useState<BudgetReceiptRow[]>([])
  const [section, setSection] = useState<BudgetSection>(() => budgetSectionByProject.get(projectId) ?? 'summary')
  const [summaryView, setSummaryView] = useState<SummaryView>('forecast')
  const [expenseEditorId, setExpenseEditorId] = useState<string | null>(null)
  const [openCost, setOpenCost] = useState<CostCardId | null>(null)

  const applyPack = useCallback(
    (pack: OfflinePack) => {
      const snap = pack.budget
      setPackMissingBudget(!snap)
      setCurrency((snap?.currency ?? 'EUR').trim() || 'EUR')
      setTotalStr(moneyToInput(snap?.total_budget ?? null))
      setProductionStr(moneyToInput(snap?.production_budget ?? null))
      setLines(
        (snap?.lines ?? []).map((r) => ({
          id: r.id,
          label: r.label ?? '',
          plannedStr: moneyToInput(r.planned_amount),
          spentStr: moneyToInput(r.spent_amount),
          sort_order: r.sort_order ?? 0,
        }))
      )
      setMembers(hideCrewBudgeting ? [] : snap?.members ?? [])
      setEquipmentRows(equipmentSpendFromPack(pack))
      setUsingOfflinePack(true)
      setPackDownloadedAt(pack.downloadedAt)
      setDeletedLineIds([])
      setLoading(false)
    },
    [hideCrewBudgeting]
  )

  const load = useCallback(async () => {
    setLoading(true)
    setDeletedLineIds([])
    const offline = await resolveOfflineRead(projectId)
    if (offline) {
      applyPack(offline.pack)
      return
    }
    const emptyMembers = {
      data: [] as CrewSpendMemberRow[],
      error: null as { message: string } | null,
    }
    const emptyManual = { data: [] as unknown[], error: null as { message: string } | null }
    const [planRes, linesRes, membersRes, manualRes, gearRes] = await Promise.all([
      supabase.from('project_budget_plans').select('*').eq('project_id', projectId).maybeSingle(),
      supabase.from('project_budget_lines').select('*').eq('project_id', projectId).order('sort_order'),
      hideCrewBudgeting
        ? Promise.resolve(emptyMembers)
        : supabase
            .from('project_members')
            .select(
              'profile_id, member_role, booked_dates, scheduling_start_date, scheduling_end_date, profiles(name, day_rate_amount, half_day_rate_amount, rates_currency)'
            )
            .eq('project_id', projectId),
      hideCrewBudgeting
        ? Promise.resolve(emptyManual)
        : supabase
            .from('project_manual_crew_readable')
            .select(
              'id, name, member_role, booked_dates, scheduling_start_date, scheduling_end_date, day_rate_amount, half_day_rate_amount, claimed_profile_id'
            )
            .eq('project_id', projectId)
            .is('claimed_profile_id', null),
      fetchProductionEquipment(projectId),
    ])

    const liveErr = planRes.error || linesRes.error || membersRes.error
    if (liveErr && isOfflineFetchError(liveErr)) {
      const pack = await readOfflinePack(projectId)
      if (pack) {
        applyPack(pack)
        return
      }
    }
    if (planRes.error) {
      Alert.alert('Budget', planRes.error.message)
      setLoading(false)
      return
    }
    if (linesRes.error) {
      Alert.alert('Budget', linesRes.error.message)
      setLoading(false)
      return
    }
    if (membersRes.error) {
      Alert.alert('Budget', membersRes.error.message)
      setLoading(false)
      return
    }
    setUsingOfflinePack(false)
    setPackDownloadedAt(null)
    setPackMissingBudget(false)

    const plan = planRes.data as BudgetPlanRow | null
    setCurrency((plan?.currency ?? 'EUR').trim() || 'EUR')
    setTotalStr(moneyToInput(plan?.total_budget ?? null))
    setProductionStr(moneyToInput(plan?.production_budget ?? null))

    const lr = (linesRes.data ?? []) as BudgetLineRow[]
    setLines(
      lr.map((r) => ({
        id: r.id,
        label: r.label ?? '',
        plannedStr: moneyToInput(r.planned_amount),
        spentStr: moneyToInput(r.spent_amount),
        sort_order: r.sort_order ?? 0,
      })),
    )

    if (hideCrewBudgeting) {
      setMembers([])
    } else {
      const registered = (membersRes.data ?? []) as CrewSpendMemberRow[]
      const manualRows = (manualRes.error ? [] : (manualRes.data ?? [])) as Array<{
        id: string
        name: string | null
        member_role: string | null
        booked_dates?: unknown
        scheduling_start_date?: string | null
        scheduling_end_date?: string | null
        day_rate_amount?: number | null
        half_day_rate_amount?: number | null
      }>
      const manualAsSpend: CrewSpendMemberRow[] = manualRows.map((m) => ({
        profile_id: `manual:${m.id}`,
        member_role: (m.member_role ?? 'crew').trim() || 'crew',
        booked_dates: m.booked_dates,
        scheduling_start_date: m.scheduling_start_date,
        scheduling_end_date: m.scheduling_end_date,
        day_rate_amount: m.day_rate_amount,
        half_day_rate_amount: m.half_day_rate_amount,
        display_name: (m.name ?? '').trim() || 'Crew',
        profiles: null,
      }))
      setMembers([...registered, ...manualAsSpend])
    }
    if (gearRes.error) {
      Alert.alert('Budget', gearRes.error)
    }
    setEquipmentRows(gearRes.rows)
    setLoading(false)
  }, [projectId, hideCrewBudgeting, applyPack])

  useEffect(() => {
    void load()
    return subscribeOfflinePack((id) => {
      if (id === projectId) void load()
    })
  }, [load, projectId])

  useEffect(() => {
    setSection(budgetSectionByProject.get(projectId) ?? 'summary')
  }, [projectId])

  const selectSection = (next: BudgetSection) => {
    budgetSectionByProject.set(projectId, next)
    setSection(next)
  }

  const crew = useMemo(() => computeCrewSpendLines(members, currency), [members, currency])
  const crewRows = useMemo(
    () =>
      crew.lines.map((line) => {
        const logged = loggedForCrewLine(line, sheetEntries)
        const booked =
          (line.dayUnits % 1 === 0 ? String(line.dayUnits) : line.dayUnits.toFixed(1)) +
          'd equiv' +
          (line.halfDayRate != null && line.halfDayRate > 0
            ? ` · day ${formatMoneyAmount(line.dayRate, currency)} / half ${formatMoneyAmount(line.halfDayRate, currency)}`
            : ` · ${formatMoneyAmount(line.dayRate, currency)} day`)
        if (!logged.logged) {
          return { key: line.profileIdKey, title: line.displayName, meta: booked, amount: line.subtotal }
        }
        return {
          key: line.profileIdKey,
          title: line.displayName,
          meta: `${formatHours(logged.hours)} h logged · ${formatMoneyAmount(line.dayRate, currency)} day`,
          amount: logged.amount,
        }
      }),
    [crew.lines, sheetEntries, currency],
  )
  const crewShownTotal = Math.round(crewRows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100
  const equipment = useMemo(() => computeEquipmentSpend(equipmentRows), [equipmentRows])
  const lineTotals = useMemo(
    () =>
      sumBudgetLineSpent(
        lines.map((l) => ({
          planned_amount: parseMoneyInput(l.plannedStr),
          spent_amount: parseMoneyInput(l.spentStr),
        })),
      ),
    [lines],
  )

  const totalBudgetNum = parseMoneyInput(totalStr)
  const productionCapNum = parseMoneyInput(productionStr)
  const otherPlanned = lineTotals.planned
  const otherSpent = lineTotals.spent

  const forecastRemaining = computeForecastRemaining(totalBudgetNum, crew.total, otherPlanned, equipment.total)
  const currentCrew = useMemo(
    () => (hideCrewBudgeting ? { logged: 0, open: 0, projected: 0, loggedHours: 0 } : computeCurrentCrewCost(members, sheetEntries)),
    [hideCrewBudgeting, members, sheetEntries]
  )
  const otherCurrent = useMemo(
    () =>
      computeCurrentOtherSpend(
        lines.map((l) => ({
          planned_amount: parseMoneyInput(l.plannedStr),
          spent_amount: parseMoneyInput(l.spentStr),
        }))
      ),
    [lines]
  )
  const currentHeadroom = computeCurrentHeadroom(totalBudgetNum, currentCrew.projected, otherCurrent, equipment.total)
  const currentTone = budgetVarianceTone(currentHeadroom)
  const currentProduction =
    productionCapNum != null ? Math.round((productionCapNum - currentCrew.projected) * 100) / 100 : null
  const wrapUpVariance = computeWrapUpVariance(totalBudgetNum, currentCrew.projected, otherSpent, equipment.total)
  const wrapUpTone = budgetVarianceTone(wrapUpVariance)
  const remainingProduction =
    productionCapNum != null ? Math.round((productionCapNum - crew.total) * 100) / 100 : null
  const equipmentPeriod = useMemo(() => commonRentalPeriod(equipmentRows), [equipmentRows])

  const varianceStyle = (v: number | null) => {
    const tone = budgetVarianceTone(v)
    if (tone === 'over') return styles.neg
    if (tone === 'under') return styles.pos
    return undefined
  }

  const exportPdf = async () => {
    setExportingPdf(true)
    try {
      await shareBudgetStatusPdf({
        project: {
          title: project?.title?.trim() || 'Project',
          location: project?.location,
          statusLabel: project?.statusLabel,
          scheduleStart: project?.scheduleStart,
          scheduleEnd: project?.scheduleEnd,
          clientLabel: project?.clientLabel,
        },
        exportedAt: new Date(),
        currency,
        hideCrew: hideCrewBudgeting,
        totalBudget: totalBudgetNum,
        productionBudget: productionCapNum,
        currentHeadroom,
        crewLogged: currentCrew.logged,
        crewLoggedHours: currentCrew.loggedHours,
        crewOpen: currentCrew.open,
        equipmentTotal: equipment.total,
        otherCurrent,
        productionRemaining: currentProduction,
        forecastRemaining,
        wrapUpVariance,
        otherPlanned,
        otherSpent,
        crewBookedTotal: crew.total,
        crewActualTotal: currentCrew.projected,
        currenciesMixed: crew.currenciesMixed,
        equipmentPeriod,
        crewLines: crew.lines.map((line) => ({
          displayName: line.displayName,
          dayUnits: line.dayUnits,
          dayRate: line.dayRate,
          halfDayRate: line.halfDayRate,
          subtotal: line.subtotal,
        })),
        equipmentLines: equipment.lines.map((line) => ({
          displayName: line.displayName,
          qty: line.qty,
          unitPrice: line.unitPrice,
          subtotal: line.subtotal,
          period: line.period,
        })),
        expenseLines: lines.map((line) => ({
          label: line.label,
          planned: parseMoneyInput(line.plannedStr) ?? 0,
          actual: parseMoneyInput(line.spentStr) ?? 0,
        })),
      })
    } catch (error) {
      Alert.alert('PDF', error instanceof Error ? error.message : 'Could not export the budget.')
    }
    setExportingPdf(false)
  }

  const savePlan = async () => {
    if (usingOfflinePack) {
      Alert.alert('Downloaded version', 'Connect to the internet to edit the budget.')
      return
    }
    setSavingPlan(true)
    const payload = {
      project_id: projectId,
      currency: currency.trim().toUpperCase() || 'EUR',
      total_budget: parseMoneyInput(totalStr),
      production_budget: parseMoneyInput(productionStr),
      notes: null as string | null,
    }
    const { error } = await supabase.from('project_budget_plans').upsert(payload, { onConflict: 'project_id' })
    setSavingPlan(false)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    if (mirrorListing) {
      const synced = await syncProjectListingBudget(supabase, projectId, {
        total_budget: payload.total_budget,
        currency: payload.currency,
      })
      if (!synced.ok) {
        Alert.alert(
          'Saved with warning',
          `Budget targets saved, but overview sync failed:\n${'error' in synced ? synced.error : 'Unknown error'}`
        )
        void load()
        return
      }
    }
    Alert.alert('Saved', 'Budget targets updated.')
    void load()
  }

  const saveLines = async () => {
    if (usingOfflinePack) {
      Alert.alert('Downloaded version', 'Connect to the internet to edit the budget.')
      return
    }
    setSavingLines(true)
    if (deletedLineIds.length > 0) {
      const { error: delErr } = await supabase.from('project_budget_lines').delete().in('id', deletedLineIds)
      if (delErr) {
        setSavingLines(false)
        Alert.alert('Save failed', delErr.message)
        return
      }
    }

    const rows = lines.map((l, i) => ({
      id: /^[0-9a-f-]{36}$/i.test(l.id) ? l.id : undefined,
      project_id: projectId,
      label: l.label.trim() || 'Expense',
      planned_amount: parseMoneyInput(l.plannedStr) ?? 0,
      spent_amount: parseMoneyInput(l.spentStr) ?? 0,
      sort_order: i,
    }))

    for (const r of rows) {
      if (r.id) {
        const { error } = await supabase
          .from('project_budget_lines')
          .update({
            label: r.label,
            planned_amount: r.planned_amount,
            spent_amount: r.spent_amount,
            sort_order: r.sort_order,
          })
          .eq('id', r.id)
        if (error) {
          setSavingLines(false)
          Alert.alert('Save failed', error.message)
          return
        }
      } else {
        const { error } = await supabase.from('project_budget_lines').insert({
          project_id: r.project_id,
          label: r.label,
          planned_amount: r.planned_amount,
          spent_amount: r.spent_amount,
          sort_order: r.sort_order,
        })
        if (error) {
          setSavingLines(false)
          Alert.alert('Save failed', error.message)
          return
        }
      }
    }

    setSavingLines(false)
    setExpenseEditorId(null)
    Alert.alert('Saved', 'Expense lines updated.')
    void load()
  }

  const toggleCost = (id: CostCardId) => {
    animateCostCard()
    setOpenCost((current) => (current === id ? null : id))
  }

  const addLine = (label?: string) => {
    if (usingOfflinePack) return null
    const id = `new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const nextSort = lines.length ? Math.max(...lines.map((l) => l.sort_order)) + 1 : 0
    setLines((prev) => [
      ...prev,
      {
        id,
        label: label ?? '',
        plannedStr: '',
        spentStr: '',
        sort_order: nextSort,
      },
    ])
    return id
  }

  const openExpense = (label?: string) => {
    if (usingOfflinePack) {
      Alert.alert('Downloaded version', 'Connect to the internet to edit the budget.')
      return
    }
    const id = addLine(label)
    if (id) setExpenseEditorId(id)
  }

  const removeLine = (id: string) => {
    if (usingOfflinePack) return
    const line = lines.find((entry) => entry.id === id)
    if (line && receiptBlocksLine(receipts, line)) {
      Alert.alert('Receipts', 'Remove the receipts on this category first. That subtracts them from Actual.')
      return
    }
    if (/^[0-9a-f-]{36}$/i.test(id)) {
      setDeletedLineIds((d) => [...d, id])
    }
    setLines((prev) => prev.filter((l) => l.id !== id))
    setExpenseEditorId((current) => (current === id ? null : current))
  }

  const editingLine = expenseEditorId ? (lines.find((line) => line.id === expenseEditorId) ?? null) : null

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.text} />
      </View>
    )
  }


  return (
    <>
      <View style={styles.screen}>
        <View style={styles.pinned}>
          {usingOfflinePack ? <OfflinePackBanner downloadedAt={packDownloadedAt} /> : null}
          {packMissingBudget ? (
            <Text style={styles.missing}>This copy has no budget. Connect and tap Update on Overview.</Text>
          ) : null}
          <View style={styles.chipBar}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chips}
              contentContainerStyle={styles.chipRow}
            >
              {(
                [
                  ['summary', 'Summary'],
                  ['costs', 'Costs'],
                  ['hours', 'Hours'],
                  ['receipts', 'Receipts'],
                  ['targets', 'Targets'],
                ] as const
              ).map(([value, label]) => (
                <Chip key={value} label={label} selected={section === value} onPress={() => selectSection(value)} />
              ))}
            </ScrollView>
          </View>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">

        <View style={section === 'summary' ? null : styles.hidden}>
          <GlassCard>
            <Segmented
              options={[
                { value: 'forecast', label: 'Forecast' },
                { value: 'current', label: 'Current' },
                { value: 'wrap', label: 'Wrap-up' },
              ]}
              value={summaryView}
              onChange={(value) => setSummaryView(value as SummaryView)}
            />
            <CardHero
              hero={
                summaryView === 'forecast'
                  ? signedMoney(forecastRemaining, currency)
                  : summaryView === 'current'
                    ? signedMoney(currentHeadroom, currency)
                    : signedMoney(wrapUpVariance, currency)
              }
              heroScale="heroLarge"
              heroLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
              style={styles.hero}
            />
            <Text style={styles.note}>
              {summaryView === 'forecast'
                ? 'Uses planned expenses.'
                : summaryView === 'current'
                  ? 'Booked days × day rate until hours are logged, then the timesheet counts.'
                  : 'Uses actual spend.'}
            </Text>
            {summaryView === 'forecast' ? (
              <>
                {!hideCrewBudgeting ? (
                  <MoneyRow label="Crew (booked)" value={formatMoneyAmount(crew.total, currency)} />
                ) : null}
                <MoneyRow label="Equipment (kit list)" value={formatMoneyAmount(equipment.total, currency)} />
                <MoneyRow label="Other expenses (planned)" value={formatMoneyAmount(otherPlanned, currency)} />
                {!hideCrewBudgeting && productionCapNum != null ? (
                  <MoneyRow
                    label="Remaining in production bucket"
                    value={formatMoneyAmount(remainingProduction ?? 0, currency)}
                    valueStyle={varianceStyle(remainingProduction)}
                  />
                ) : null}
                {totalBudgetNum != null ? (
                  <MoneyRow
                    label="Headroom (total budget)"
                    value={formatMoneyAmount(forecastRemaining ?? 0, currency)}
                    strong
                    valueStyle={varianceStyle(forecastRemaining)}
                  />
                ) : (
                  <Text style={styles.note}>Set a total budget to see what is left.</Text>
                )}
              </>
            ) : null}
            {summaryView === 'current' ? (
              <>
                {!hideCrewBudgeting ? (
                  <>
                    <MoneyRow
                      label={`Crew logged (${currentCrew.loggedHours}h)`}
                      value={formatMoneyAmount(currentCrew.logged, currency)}
                    />
                    <MoneyRow label="Crew still booked" value={formatMoneyAmount(currentCrew.open, currency)} />
                  </>
                ) : null}
                <MoneyRow label="Equipment (kit list)" value={formatMoneyAmount(equipment.total, currency)} />
                <MoneyRow label="Other expenses (actual or plan)" value={formatMoneyAmount(otherCurrent, currency)} />
                {!hideCrewBudgeting && currentProduction != null ? (
                  <MoneyRow
                    label="Remaining in production bucket"
                    value={formatMoneyAmount(currentProduction, currency)}
                    valueStyle={varianceStyle(currentProduction)}
                  />
                ) : null}
                {totalBudgetNum != null ? (
                  <MoneyRow
                    label={currentTone === 'over' ? 'Over budget' : currentTone === 'under' ? 'Under budget' : 'On budget'}
                    value={signedMoney(currentHeadroom, currency)}
                    strong
                    valueStyle={varianceStyle(currentHeadroom)}
                  />
                ) : (
                  <Text style={styles.note}>Set a total budget to see if you are over.</Text>
                )}
              </>
            ) : null}
            {summaryView === 'wrap' ? (
              <>
                {!hideCrewBudgeting ? (
                  <MoneyRow label="Crew" value={formatMoneyAmount(currentCrew.projected, currency)} />
                ) : null}
                <MoneyRow label="Equipment (kit list)" value={formatMoneyAmount(equipment.total, currency)} />
                <MoneyRow label="Other expenses (actual)" value={formatMoneyAmount(otherSpent, currency)} />
                {totalBudgetNum != null ? (
                  <>
                    <MoneyRow
                      label="Committed total"
                      value={formatMoneyAmount(currentCrew.projected + equipment.total + otherSpent, currency)}
                    />
                    <MoneyRow
                      label={wrapUpTone === 'over' ? 'Over budget' : wrapUpTone === 'under' ? 'Under budget' : 'On budget'}
                      value={signedMoney(wrapUpVariance, currency)}
                      strong
                      valueStyle={varianceStyle(wrapUpVariance)}
                    />
                  </>
                ) : (
                  <Text style={styles.note}>Set a total budget for the final balance.</Text>
                )}
              </>
            ) : null}
          </GlassCard>
          <Text style={styles.lead}>Internal planning only — freelancers never see this.</Text>
          <ProjectClientPaymentStatus projectId={projectId} />
            <Button
            label={exportingPdf ? 'Preparing PDF…' : 'Export PDF'}
            variant="secondary"
            disabled={exportingPdf}
            accessibilityLabel="Export budget PDF"
            onPress={() => void exportPdf()}
            style={styles.exportBtn}
          />
        </View>

        <View style={section === 'costs' ? styles.costList : styles.hidden}>
          {!hideCrewBudgeting ? (
            <CostCard
              title="Crew"
              count={
                currentCrew.loggedHours > 0
                  ? `${countLabel(crewRows.length, 'person', 'people')} · ${formatHours(currentCrew.loggedHours)} h logged`
                  : countLabel(crewRows.length, 'person', 'people')
              }
              basis={
                currentCrew.loggedHours > 0 ? 'From logged hours. Forecast uses booked days.' : undefined
              }
              amount={formatMoneyAmount(crewShownTotal, currency)}
              expanded={openCost === 'crew'}
              onPress={() => toggleCost('crew')}
            >
              <Text style={typeScale.caption}>
                Booked days × day rate until hours are logged, then the timesheet counts.
              </Text>
              {crew.currenciesMixed ? <Text style={styles.warn}>Mixed currencies. Totals may be off.</Text> : null}
              {crewRows.length === 0 ? (
                <Text style={typeScale.caption}>No booked days or rates yet.</Text>
              ) : (
                <View>
                  {crewRows.map((row, index) => (
                    <CostLine
                      key={row.key}
                      title={row.title}
                      meta={row.meta}
                      amount={formatMoneyAmount(row.amount, currency)}
                      last={index === crewRows.length - 1}
                    />
                  ))}
                </View>
              )}
            </CostCard>
          ) : null}
          <CostCard
            title="Equipment"
            count={countLabel(equipment.lines.length, 'item', 'items')}
            amount={formatMoneyAmount(equipment.total, currency)}
            expanded={openCost === 'equipment'}
            onPress={() => toggleCost('equipment')}
          >
            <Text style={typeScale.caption}>Kit qty × price. Edit prices on Equipment.</Text>
            {equipmentPeriod ? <Text style={typeScale.caption}>Rental: {equipmentPeriod}</Text> : null}
            {equipment.lines.length === 0 ? (
              <Text style={typeScale.caption}>No priced kit items yet.</Text>
            ) : (
              <View>
                {equipment.lines.map((ln, index) => (
                  <CostLine
                    key={ln.id}
                    title={ln.displayName}
                    meta={
                      `${ln.qty} × ${formatMoneyAmount(ln.unitPrice, currency)}` +
                      (ln.period && ln.period !== equipmentPeriod ? ` · ${ln.period}` : '')
                    }
                    amount={formatMoneyAmount(ln.subtotal, currency)}
                    last={index === equipment.lines.length - 1}
                  />
                ))}
              </View>
            )}
          </CostCard>
          <CostCard
            title="Other expenses"
            count={`${countLabel(lines.length, 'item', 'items')} · planned ${formatMoneyAmount(otherPlanned, currency)}`}
            amount={formatMoneyAmount(otherSpent, currency)}
            expanded={openCost === 'other'}
            onPress={() => toggleCost('other')}
          >
            <Text style={typeScale.caption}>Catering, travel, and the rest. Kit is already in Equipment.</Text>
            {lines.length > 0 ? (
              <View>
                {lines.map((line, index) => {
                  const parts = expenseParts(line.label)
                  const actual = formatMoneyAmount(parseMoneyInput(line.spentStr) ?? 0, currency)
                  return (
                    <CostLine
                      key={line.id}
                      title={parts.title}
                      meta={parts.category ? `${parts.category} · Actual ${actual}` : `Actual ${actual}`}
                      amount={formatMoneyAmount(parseMoneyInput(line.plannedStr) ?? 0, currency)}
                      last={index === lines.length - 1}
                      onPress={() => setExpenseEditorId(line.id)}
                    />
                  )
                })}
              </View>
            ) : null}
            <Button
              label="Add expense"
              variant="secondary"
              accessibilityLabel="Add expense"
              onPress={() => openExpense()}
            />
          </CostCard>
        </View>

        <View style={section === 'hours' ? null : styles.hidden}>
          {!hideCrewBudgeting && !usingOfflinePack ? (
            <ProjectTimesheetPanel projectId={projectId} scope="company" onEntriesChange={setSheetEntries} />
          ) : null}
        </View>

        <View style={section === 'receipts' ? null : styles.hidden}>
          <BudgetReceiptsPanel
            projectId={projectId}
            currency={currency}
            lines={lines}
            disabled={usingOfflinePack}
            onApplied={(input) => setLines((prev) => applyServerSpent(prev, input))}
            onReceipts={setReceipts}
          />
        </View>

        <View style={section === 'targets' ? null : styles.hidden}>
          <View style={styles.targetFields}>
            <Field
              label="Currency"
              value={currency}
              onChangeText={setCurrency}
              placeholder="EUR"
              autoCapitalize="characters"
              editable={!usingOfflinePack}
            />
            <Field
              label="Total project budget"
              value={totalStr}
              onChangeText={setTotalStr}
              placeholder="e.g. 20000"
              keyboardType="decimal-pad"
              editable={!usingOfflinePack}
            />
            {!hideCrewBudgeting ? (
              <Field
                label="Crew budget"
                value={productionStr}
                onChangeText={setProductionStr}
                placeholder="e.g. 10000 — optional"
                keyboardType="decimal-pad"
                editable={!usingOfflinePack}
              />
            ) : null}
            {!usingOfflinePack ? (
              <Button
                label={savingPlan ? 'Saving…' : 'Save targets'}
                disabled={savingPlan}
                onPress={() => void savePlan()}
                style={styles.targetSave}
              />
            ) : null}
          </View>
        </View>
        </ScrollView>
      </View>

      <Modal
        visible={editingLine != null}
        transparent
        animationType="fade"
        onRequestClose={() => setExpenseEditorId(null)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setExpenseEditorId(null)}
            accessibilityLabel="Close expense"
          />
          {editingLine ? (
            <View style={styles.sheetCard}>
              <View style={styles.sheetFill} pointerEvents="none" />
              <View style={styles.handle} />
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.sheetBody}
              >
                {!usingOfflinePack ? (
                  <View style={styles.presetRow}>
                    {PRESETS.map((preset) => (
                      <Pressable
                        key={preset}
                        accessibilityRole="button"
                        accessibilityLabel={preset}
                        onPress={() => openExpense(preset)}
                        style={styles.presetChip}
                      >
                        <Text style={styles.presetText}>+ {preset}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                <Field
                  label="Label"
                  value={editingLine.label}
                  onChangeText={(text) =>
                    setLines((prev) => prev.map((line) => (line.id === editingLine.id ? { ...line, label: text } : line)))
                  }
                  placeholder="Label"
                  editable={!usingOfflinePack}
                />
                <Field
                  label="Planned (forecast)"
                  value={editingLine.plannedStr}
                  onChangeText={(text) =>
                    setLines((prev) =>
                      prev.map((line) => (line.id === editingLine.id ? { ...line, plannedStr: text } : line))
                    )
                  }
                  keyboardType="decimal-pad"
                  editable={!usingOfflinePack}
                />
                <Field
                  label="Actual (wrap-up)"
                  value={editingLine.spentStr}
                  onChangeText={(text) =>
                    setLines((prev) =>
                      prev.map((line) => (line.id === editingLine.id ? { ...line, spentStr: text } : line))
                    )
                  }
                  keyboardType="decimal-pad"
                  editable={!usingOfflinePack}
                />
                {!usingOfflinePack ? (
                  <Button
                    label={savingLines ? 'Saving…' : 'Save expense lines'}
                    disabled={savingLines}
                    onPress={() => void saveLines()}
                    style={styles.targetSave}
                  />
                ) : null}
                {!usingOfflinePack ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove"
                    onPress={() => removeLine(editingLine.id)}
                    style={styles.removeHit}
                  >
                    <Text style={styles.remove}>Remove</Text>
                  </Pressable>
                ) : null}
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  pinned: { backgroundColor: color.ground },
  scroll: { flex: 1 },
  content: { paddingBottom: 40 },
  center: { flex: 1, paddingVertical: 40, alignItems: 'center' },
  hidden: { display: 'none', height: 0, overflow: 'hidden' },
  chipBar: { backgroundColor: color.ground, paddingBottom: space.group },
  chips: { flexGrow: 0, height: 34, backgroundColor: color.ground },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  missing: { ...typeScale.caption, marginBottom: space.group },
  lead: { ...typeScale.caption, marginTop: space.section, marginBottom: space.group },
  exportBtn: { marginTop: space.group },
  hero: { marginTop: space.section },
  note: { ...typeScale.caption, marginTop: space.section },
  warn: { ...typeScale.caption, color: color.warn },
  moneyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
    minHeight: size.touch,
    borderTopWidth: 1,
    borderTopColor: color.lineOnGlass,
    marginTop: space.group,
  },
  moneyLabel: { ...typeScale.rowMeta, flex: 1 },
  moneyLabelStrong: { ...typeScale.rowTitle, flex: 1 },
  moneyValue: { ...typeScale.rowTitle },
  pos: { color: color.good },
  neg: { color: color.warn },
  costList: { gap: space.group },
  costCard: {
    backgroundColor: color.glassFill,
    borderWidth: 1,
    borderColor: color.glassBorder,
    borderRadius: radius.block,
    padding: 14,
    overflow: 'hidden',
  },
  costHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: color.glassHighlight,
  },
  costHead: { flexDirection: 'row', alignItems: 'center', gap: space.group, minHeight: size.touch },
  costHeadCopy: { flex: 1, minWidth: 0 },
  costBasis: { ...typeScale.caption, marginTop: space.gap },
  costSubtotal: { ...typeScale.rowTitle, fontVariant: ['tabular-nums'] },
  costBody: {
    marginTop: space.group,
    paddingTop: space.group,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.lineOnGlass,
    gap: space.group,
  },
  costLine: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    paddingVertical: space.rowY,
  },
  costLineRule: { borderBottomWidth: 1, borderBottomColor: color.lineOnGlass },
  costLineCopy: { flex: 1, minWidth: 0, gap: 3 },
  costLineAmount: { ...typeScale.rowTitle, fontVariant: ['tabular-nums'] },
  targetFields: {},
  targetSave: { marginTop: space.section },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheetCard: {
    width: '100%',
    maxHeight: '80%',
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    overflow: 'hidden',
    paddingHorizontal: space.screenX,
    paddingBottom: space.section,
    gap: space.section,
  },
  sheetFill: { ...StyleSheet.absoluteFillObject, backgroundColor: color.fieldFill },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    marginTop: space.group,
  },
  sheetBody: {},
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  presetChip: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  presetText: { ...typeScale.rowMeta, color: color.text },
  removeHit: { minHeight: size.touch, justifyContent: 'center', marginTop: space.group },
  remove: { ...typeScale.body, color: color.warn },
})
