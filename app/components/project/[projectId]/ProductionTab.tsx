import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  Pressable,
  useWindowDimensions,
} from 'react-native'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react-native'
import { KeyboardFormModal } from '@/components/KeyboardFormModal'
import { supabase } from '@/lib/supabase'
import { formatShootDayOptionLabel, listProductionWindowYmd } from '@/lib/projectProductionWindow'
import { ICON_STROKE } from '@/lib/iconTheme'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { ProductionSunPlannerSection } from '@/components/project/ProductionSunPlannerSection'
import { ProductionEquipmentSection, ProductionTasksSection } from '@/components/project/ProductionManualLists'
import { FlexibleShotList } from '@/components/project/FlexibleShotList'
import { CallSheetImport } from '@/components/project/CallSheetImport'
import { callSheetShootLocationsEnabled } from '@/lib/callSheetLocations'
import { ShotPhotos } from '@/components/project/ShotPhotos'
import type { ProductionEquipmentItem, ProductionTask } from '@/lib/productionLists'
import { OfflinePackBanner } from '@/components/project/OfflinePackBanner'
import { OfflinePackCard } from '@/components/project/OfflinePackCard'
import { GlassCard } from '@/components/ui/GlassCard'
import { IndexRow } from '@/components/ui/IndexRow'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import {
  OFFLINE_READ_ONLY_MESSAGE,
  OFFLINE_READ_ONLY_TITLE,
  getPackedCallSheetPdfUri,
  isNetworkAvailable,
  isOfflineFetchError,
  patchShotStatusInPack,
  productionFromPack,
  readOfflinePack,
  resolveOfflineRead,
  subscribeOfflinePack,
} from '@/lib/offlinePack'
import { overlayPendingStatuses, queueShotStatus, flushShotStatusOutbox, pendingShotStatusCount } from '@/lib/offlineShotOutbox'
import { buildCallSheetHtml } from '@/lib/offlineCallSheetPdf'
import { CallSheetDayHeader } from '@/components/project/CallSheetDayHeader'
import { CallSheetScheduleCards, type CallSheetAdvanceCard } from '@/components/project/CallSheetScheduleCards'
import {
  emptyCallSheet,
  normalizeCallSheet,
  retainMissingCallSheetFields,
  callSheetDayLabel,
  formatCallSheetDate,
  personCallTime,
  personLocation,
  serializeCallSheet,
  type CallSheetBackgroundRow,
  type CallSheetContacts,
  type CallSheetDayTimes,
  type CallSheetDepartments,
  type CallSheetDocument,
  type CallSheetLocation,
  type CallSheetPersonCell,
  type CallSheetPlaces,
  type CallSheetSceneRow,
  EMPTY_CALL_SHEET_CONTACTS,
  EMPTY_CALL_SHEET_DAY,
  EMPTY_CALL_SHEET_DEPARTMENTS,
  EMPTY_CALL_SHEET_PLACES,
} from '@/lib/callSheet'

type ShotStatus = 'open' | 'rolling' | 'done' | 'pick'

type ProductionShot = {
  id: string
  project_id: string
  shoot_date: string
  scene_nr: string
  description: string
  lens: string
  /** Set / room */
  location: string
  /** Shot size / intent (WS, MCU, …) */
  framing: string
  /** Mic / sound notes */
  audio_notes: string
  brief_ai_synced: boolean
  status: ShotStatus
  created_at: string
  updated_at: string
}

type ShotDraft = {
  scene_nr: string
  location: string
  framing: string
  description: string
  lens: string
  audio_notes: string
}

const EMPTY_SHOT_DRAFT: ShotDraft = {
  scene_nr: '',
  location: '',
  framing: '',
  description: '',
  lens: '',
  audio_notes: '',
}

type CallSheetCrewRow = {
  /** Key in production_days.call_sheet (`profile_id` or `manual:<uuid>`). */
  key: string
  name: string
  roleLabel: string
  source: 'member' | 'manual'
}

function manualCallSheetKey(manualId: string) {
  return `manual:${manualId}`
}

function CrewCallCard({
  name,
  roleLabel,
  source,
  mine,
  callVal,
  locVal,
  callPlaceholder,
  locPlaceholder,
  editable,
  onCallChange,
  onLocChange,
}: {
  name: string
  roleLabel: string
  source: 'member' | 'manual'
  mine?: boolean
  callVal: string
  locVal: string
  callPlaceholder: string
  locPlaceholder: string
  editable: boolean
  onCallChange: (v: string) => void
  onLocChange: (v: string) => void
}) {
  const [open, setOpen] = useState(Boolean(mine))
  const preview = [callVal.trim() || callPlaceholder, locVal.trim()].filter((p) => p && p !== 'e.g. 07:00').join(' · ')
  return (
    <View style={[styles.csMemberCard, mine && styles.csMemberCardMine]}>
      <TouchableOpacity
        style={[styles.csMemberHead, !open && styles.csMemberHeadClosed]}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.8}
      >
        <View style={styles.csFieldGrow}>
          <View style={styles.csNameRow}>
            {mine ? (
              <View style={styles.csYouPill}>
                <Text style={styles.csYouPillText}>You</Text>
              </View>
            ) : null}
            <Text style={styles.csName}>
              {name}
              {source === 'manual' ? ' · external' : ''}
            </Text>
          </View>
          {!open ? (
            <Text style={[styles.csMemberPreview, mine && styles.csMemberPreviewMine]} numberOfLines={1}>
              {preview || 'Call time & location'}
            </Text>
          ) : null}
        </View>
        <View style={styles.csRolePill}>
          <Text style={styles.csRolePillText}>{roleLabel}</Text>
        </View>
        <ChevronDown
          size={18}
          color={color.textOnGlass}
          strokeWidth={ICON_STROKE}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </TouchableOpacity>
      {open ? (
        <>
          <View style={styles.csFieldRow}>
            <Clock size={14} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
            <View style={styles.csFieldGrow}>
              <Text style={styles.csFieldLabel}>Call time</Text>
              <TextInput
                style={styles.csInputBlock}
                placeholder={callPlaceholder}
                placeholderTextColor={color.textDisabled}
                value={callVal}
                editable={editable}
                onChangeText={onCallChange}
              />
            </View>
          </View>
          <View style={[styles.csFieldRow, { marginBottom: 0 }]}>
            <MapPin size={14} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
            <View style={styles.csFieldGrow}>
              <Text style={styles.csFieldLabel}>Location / set</Text>
              <TextInput
                style={[styles.csInputBlock, styles.csInputBlockTall]}
                placeholder={locPlaceholder}
                placeholderTextColor={color.textDisabled}
                value={locVal}
                editable={editable}
                multiline
                textAlignVertical="top"
                onChangeText={onLocChange}
              />
            </View>
          </View>
        </>
      ) : null}
    </View>
  )
}

type ProductionDayRow = {
  id: string
  project_id: string
  date: string
  wrap_time: string | null
  notes: string | null
  call_sheet: CallSheetDocument | Record<string, CallSheetPersonCell>
}

const STATUS_ORDER: ShotStatus[] = ['open', 'rolling', 'done', 'pick']

const STATUS_LABEL: Record<ShotStatus, string> = {
  open: 'Open',
  rolling: 'Rolling',
  done: 'Done',
  pick: 'Pick',
}

function shortShootDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`)
  if (Number.isNaN(d.getTime())) return ymd
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

function dayChipParts(ymd: string): { weekday: string; day: string } {
  const d = new Date(`${ymd}T12:00:00`)
  if (Number.isNaN(d.getTime())) return { weekday: '', day: ymd }
  return {
    weekday: d.toLocaleDateString(undefined, { weekday: 'short' }),
    day: String(d.getDate()),
  }
}

const HUB_ORDER: ProductionSectionId[] = ['call_sheet', 'shotlist', 'sun', 'tasks', 'equipment']

function todayLocalISODate(): string {
  const t = new Date()
  const y = t.getFullYear()
  const m = String(t.getMonth() + 1).padStart(2, '0')
  const d = String(t.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseIsoDateInput(raw: string): string | null {
  const t = raw.trim()
  if (!t) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null
  const d = new Date(`${t}T12:00:00`)
  if (Number.isNaN(d.getTime())) return null
  return t
}

function nextStatus(s: ShotStatus): ShotStatus {
  const i = STATUS_ORDER.indexOf(s)
  return STATUS_ORDER[(i + 1) % STATUS_ORDER.length]
}

function expandFramingAbbreviations(value: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bECU\b/g, 'Extreme Close-Up'],
    [/\bVCU\b/g, 'Very Close-Up'],
    [/\bCU\b/g, 'Close-Up'],
    [/\bMCU\b/g, 'Medium Close-Up'],
    [/\bMS\b/g, 'Medium Shot'],
    [/\bMLS\b/g, 'Medium Long Shot'],
    [/\bWS\b/g, 'Wide Shot'],
    [/\bEWS\b/g, 'Extreme Wide Shot'],
    [/\bOTS\b/g, 'Over-the-Shoulder'],
    [/\bPOV\b/g, 'Point of View'],
    [/\bINSERT\b/g, 'Insert Shot'],
  ]
  return replacements.reduce((acc, [pattern, full]) => acc.replace(pattern, full), value)
}

function roleLabel(r: string) {
  if (r === 'company') return 'Client'
  if (r === 'lead') return 'Lead'
  return 'Crew'
}

function normalizeShotRow(raw: Record<string, unknown>): ProductionShot {
  return {
    id: String(raw.id),
    project_id: String(raw.project_id),
    shoot_date: String(raw.shoot_date),
    scene_nr: String(raw.scene_nr ?? ''),
    description: String(raw.description ?? ''),
    lens: String(raw.lens ?? ''),
    location: String(raw.location ?? ''),
    framing: expandFramingAbbreviations(String(raw.framing ?? '')),
    audio_notes: String(raw.audio_notes ?? ''),
    brief_ai_synced: Boolean(raw.brief_ai_synced),
    status: raw.status as ShotStatus,
    created_at: String(raw.created_at ?? ''),
    updated_at: String(raw.updated_at ?? ''),
  }
}

function statusDotColor(s: ShotStatus): string | null {
  if (s === 'done') return color.good
  if (s === 'pick') return color.pick
  if (s === 'rolling') return color.textOnGlass
  return null
}

type Props = {
  projectId: string
  userId: string
  projectTitle: string
  projectLocation: string | null
  companyId: string
  canUseProductionWeather?: boolean
  canUseSunPlanner?: boolean
  /** When Sun Planner is gated (e.g. trial ended); overrides default upgrade copy. */
  sunPlannerLockedHint?: string | null
  /** Inclusive production window from workspace Overview. */
  productionWindowStart?: string | null
  productionWindowEnd?: string | null
  jobId?: string | null
  /** Deep-link / capture: open a production feature directly (hub when null). `weather` opens Sun Planner. */
  initialFeature?: 'sun' | 'weather' | 'shotlist' | 'call_sheet' | 'tasks' | 'equipment' | null
  /** Deep-link / capture: YYYY-MM-DD shoot day to load. */
  initialShootDay?: string | null
}

const PRODUCTION_SECTIONS = [
  {
    id: 'sun' as const,
    label: 'Sun Planner',
    sub: 'Map, sun path, and a 7-day forecast for your shoot location',
  },
  {
    id: 'shotlist' as const,
    label: 'Shotlist',
    sub: 'Scene-by-scene list for the calendar day you load below',
  },
  {
    id: 'call_sheet' as const,
    label: 'Call Sheet',
    sub: 'Crew call, locations, hospital, weather, PDF, and daily wrap',
  },
  {
    id: 'tasks' as const,
    label: 'Tasks',
    sub: 'Manual checklist for prep, shoot, and wrap',
  },
  {
    id: 'equipment' as const,
    label: 'Equipment',
    sub: 'Manual kit list for this production',
  },
]

type ProductionSectionId = (typeof PRODUCTION_SECTIONS)[number]['id']

function productionFeatureFromLink(feature: Props['initialFeature']): ProductionSectionId | null {
  if (feature === 'weather') return 'sun'
  return feature
}

export function ProductionTab({
  projectId,
  userId,
  projectTitle,
  projectLocation,
  companyId,
  canUseProductionWeather = false,
  canUseSunPlanner = false,
  sunPlannerLockedHint,
  productionWindowStart,
  productionWindowEnd,
  jobId = null,
  initialFeature = null,
  initialShootDay = null,
}: Props) {
  const bootDay =
    typeof initialShootDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(initialShootDay.trim())
      ? initialShootDay.trim().slice(0, 10)
      : todayLocalISODate()
  const [shootDay, setShootDay] = useState(bootDay)
  const [dayInput, setDayInput] = useState(bootDay)
  const [dayPickerOpen, setDayPickerOpen] = useState(false)
  const [dayMenuFrame, setDayMenuFrame] = useState({ x: 0, y: 0, width: 0, room: size.touch * 4 })
  const dayMenuAnchorRef = useRef<View>(null)
  const windowHeight = useWindowDimensions().height
  const tabBarInset = useFloatingTabBarBottomInset()
  const [windowStart, setWindowStart] = useState(productionWindowStart?.trim().slice(0, 10) ?? '')
  const [windowEnd, setWindowEnd] = useState(productionWindowEnd?.trim().slice(0, 10) ?? '')

  const productionDays = useMemo(
    () => listProductionWindowYmd(windowStart, windowEnd),
    [windowStart, windowEnd]
  )
  useEffect(() => {
    setDayInput(shootDay)
  }, [shootDay])
  const isCompany = userId === companyId

  useEffect(() => {
    const a = productionWindowStart?.trim().slice(0, 10) ?? ''
    const b = productionWindowEnd?.trim().slice(0, 10) ?? ''
    if (a) setWindowStart(a)
    if (b) setWindowEnd(b)
  }, [productionWindowStart, productionWindowEnd])

  useEffect(() => {
    if (!projectId) return
    if (windowStart && windowEnd) return
    void (async () => {
      const { data } = await supabase
        .from('projects')
        .select('scheduling_start_date, scheduling_end_date')
        .eq('id', projectId)
        .maybeSingle()
      if (!data) return
      const row = data as { scheduling_start_date?: string | null; scheduling_end_date?: string | null }
      const a = typeof row.scheduling_start_date === 'string' ? row.scheduling_start_date.slice(0, 10) : ''
      const b = typeof row.scheduling_end_date === 'string' ? row.scheduling_end_date.slice(0, 10) : ''
      if (/^\d{4}-\d{2}-\d{2}$/.test(a)) setWindowStart(a)
      if (/^\d{4}-\d{2}-\d{2}$/.test(b)) setWindowEnd(b)
    })()
  }, [projectId, windowStart, windowEnd])

  useEffect(() => {
    if (productionDays.length === 0) return
    if (!productionDays.includes(shootDay)) {
      setShootDay(productionDays[0])
    }
  }, [productionDays])

  const [shots, setShots] = useState<ProductionShot[]>([])
  const [crew, setCrew] = useState<CallSheetCrewRow[]>([])
  const callSheetCrew = useMemo(() => {
    const mine = crew.filter((row) => row.key === userId)
    const rest = crew.filter((row) => row.key !== userId)
    return [...mine, ...rest]
  }, [crew, userId])
  const [addManualOpen, setAddManualOpen] = useState(false)
  const [manualName, setManualName] = useState('')
  const [manualRole, setManualRole] = useState('')
  const [addingManual, setAddingManual] = useState(false)
  const [prodDay, setProdDay] = useState<ProductionDayRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyShot, setBusyShot] = useState<string | null>(null)
  const [editingShotId, setEditingShotId] = useState<string | null>(null)
  const [shotDrafts, setShotDrafts] = useState<Record<string, ShotDraft>>({})
  const [addShotOpen, setAddShotOpen] = useState(false)
  const [newShotDraft, setNewShotDraft] = useState<ShotDraft>(EMPTY_SHOT_DRAFT)
  const [savingNewShot, setSavingNewShot] = useState(false)
  const [creatingDay, setCreatingDay] = useState(false)
  const [savingCallSheet, setSavingCallSheet] = useState(false)
  const [callDraft, setCallDraft] = useState<Record<string, CallSheetPersonCell>>({})
  const [dayTimesDraft, setDayTimesDraft] = useState<CallSheetDayTimes>({ ...EMPTY_CALL_SHEET_DAY })
  const [placesDraft, setPlacesDraft] = useState<CallSheetPlaces>({ ...EMPTY_CALL_SHEET_PLACES })
  const [specialDraft, setSpecialDraft] = useState('')
  const [departmentsDraft, setDepartmentsDraft] = useState<CallSheetDepartments>({
    ...EMPTY_CALL_SHEET_DEPARTMENTS,
  })
  const [contactsDraft, setContactsDraft] = useState<CallSheetContacts>({ ...EMPTY_CALL_SHEET_CONTACTS })
  const [backgroundDraft, setBackgroundDraft] = useState<CallSheetBackgroundRow[]>([])
  const [scenesDraft, setScenesDraft] = useState<CallSheetSceneRow[]>([])
  const [locationsDraft, setLocationsDraft] = useState<CallSheetLocation[]>([])
  const [advance, setAdvance] = useState<CallSheetAdvanceCard | null>(null)
  const [wrapDraft, setWrapDraft] = useState('')
  const [notesDraft, setNotesDraft] = useState('')
  const [callSheetDirty, setCallSheetDirty] = useState(false)
  const youHighlight = useMemo(() => {
    const me = callSheetCrew.find((row) => row.key === userId)
    const cell = callDraft[userId]
    return {
      name: me?.name ?? '',
      roleLabel: me?.roleLabel ?? '',
      call: personCallTime(cell, dayTimesDraft.general_call),
      location: personLocation(cell, [placesDraft.basecamp, projectLocation]),
    }
  }, [callSheetCrew, userId, callDraft, dayTimesDraft.general_call, placesDraft.basecamp, projectLocation])
  const callSheetDirtyRef = useRef(false)
  const prevCallSheetOpenRef = useRef(false)
  const [exportingPdf, setExportingPdf] = useState(false)
  /** `null` = category hub; otherwise full-screen feature */
  const [openFeature, setOpenFeature] = useState<ProductionSectionId | null>(productionFeatureFromLink(initialFeature))
  const [usingOfflinePack, setUsingOfflinePack] = useState(false)
  const [packDownloadedAt, setPackDownloadedAt] = useState<string | null>(null)
  const [pendingStatuses, setPendingStatuses] = useState(0)
  const [packTasks, setPackTasks] = useState<ProductionTask[] | null>(null)
  const [packEquipment, setPackEquipment] = useState<ProductionEquipmentItem[] | null>(null)

  useEffect(() => {
    if (!initialFeature) return
    setOpenFeature(productionFeatureFromLink(initialFeature))
  }, [initialFeature])

  useEffect(() => {
    if (!initialShootDay) return
    const v = initialShootDay.trim().slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return
    setShootDay(v)
    setDayInput(v)
  }, [initialShootDay])

  const applyPack = useCallback(
    async (pack: Parameters<typeof productionFromPack>[0]) => {
      const sliced = productionFromPack(pack, shootDay)
      const overlaid = await overlayPendingStatuses(projectId, sliced.shots)
      setShots(overlaid.map((row) => normalizeShotRow(row as unknown as Record<string, unknown>)))
      setCrew(sliced.crew)
      setProdDay(sliced.prodDay)
      setUsingOfflinePack(true)
      setPackDownloadedAt(pack.downloadedAt)
      setPackTasks(pack.tasks ?? [])
      setPackEquipment(pack.equipment ?? [])
      setPendingStatuses(await pendingShotStatusCount(projectId))
    },
    [projectId, shootDay]
  )

  const requireOnlineEdits = useCallback(() => {
    if (!usingOfflinePack) return true
    Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
    return false
  }, [usingOfflinePack])

  const load = useCallback(async () => {
    const offline = await resolveOfflineRead(projectId)
    if (offline) {
      await applyPack(offline.pack)
      setLoading(false)
      return
    }

    await flushShotStatusOutbox(projectId)
    setPendingStatuses(await pendingShotStatusCount(projectId))

    const [shRes, crRes, dayRes, manualRes] = await Promise.all([
      supabase
        .from('production_shots')
        .select('*')
        .eq('project_id', projectId)
        .eq('shoot_date', shootDay)
        .order('created_at', { ascending: true }),
      supabase
        .from('project_members')
        .select('id, profile_id, member_role, profiles(name)')
        .eq('project_id', projectId)
        .order('member_role', { ascending: true }),
      supabase
        .from('production_days')
        .select('*')
        .eq('project_id', projectId)
        .eq('date', shootDay)
        .maybeSingle(),
      supabase
        .from('project_manual_crew_readable')
        .select('id, name, member_role, claimed_profile_id')
        .eq('project_id', projectId)
        .order('created_at', { ascending: true }),
    ])

    const networkFail =
      (shRes.error && isOfflineFetchError(shRes.error)) ||
      (crRes.error && isOfflineFetchError(crRes.error)) ||
      (dayRes.error && isOfflineFetchError(dayRes.error))
    if (networkFail) {
      const pack = await readOfflinePack(projectId)
      if (pack) {
        await applyPack(pack)
        setLoading(false)
        return
      }
    }

    if (shRes.error) Alert.alert('Shot list', shRes.error.message)
    else {
      const mapped = (shRes.data ?? []).map((row) => normalizeShotRow(row as Record<string, unknown>))
      setShots(await overlayPendingStatuses(projectId, mapped))
    }

    let members: CallSheetCrewRow[] = []
    if (crRes.error) {
      Alert.alert('Crew', crRes.error.message)
    } else {
      members = ((crRes.data ?? []) as Array<{
        id: string
        profile_id: string
        member_role: string
        profiles: { name: string | null } | { name: string | null }[] | null
      }>).map((m) => {
        const prof = Array.isArray(m.profiles) ? m.profiles[0] : m.profiles
        return {
          key: m.profile_id,
          name: (prof?.name && String(prof.name).trim()) || 'Member',
          roleLabel: roleLabel(m.member_role),
          source: 'member' as const,
        }
      })
    }

    let manualRows: CallSheetCrewRow[] = []
    let manualData = manualRes.data
    if (manualRes.error) {
      console.warn('[ProductionTab] project_manual_crew', manualRes.error.message)
      const retry = await supabase
        .from('project_manual_crew_readable')
        .select('id, name, member_role, claimed_profile_id')
        .eq('project_id', projectId)
      if (retry.error) {
        Alert.alert('External crew', retry.error.message)
      } else {
        manualData = retry.data
      }
    }
    manualRows = ((manualData ?? []) as Array<{
      id: string
      name: string
      member_role: string | null
      claimed_profile_id?: string | null
    }>)
      .filter((m) => !(typeof m.claimed_profile_id === 'string' && m.claimed_profile_id.trim()))
      .map((m) => ({
      key: manualCallSheetKey(m.id),
      name: (m.name && m.name.trim()) || 'Crew',
      roleLabel: (m.member_role && m.member_role.trim()) || 'Crew',
      source: 'manual' as const,
    }))

    let callSheet: Record<string, CallSheetPersonCell> = {}
    if (dayRes.error) {
      Alert.alert('Production day', dayRes.error.message)
      setProdDay(null)
    } else if (dayRes.data) {
      const row = dayRes.data as Record<string, unknown>
      const parsedSheet = normalizeCallSheet(row.call_sheet)
      callSheet = parsedSheet.people
      setProdDay({
        id: row.id as string,
        project_id: row.project_id as string,
        date: row.date as string,
        wrap_time: (row.wrap_time as string | null) ?? null,
        notes: (row.notes as string | null) ?? null,
        call_sheet: parsedSheet,
      })
    } else {
      setProdDay(null)
    }

    // Union directory + anyone already saved on this day's call sheet (manual:<uuid>).
    const byKey = new Map<string, CallSheetCrewRow>()
    for (const m of members) byKey.set(m.key, m)
    for (const m of manualRows) byKey.set(m.key, m)
    const missingManualIds: string[] = []
    for (const key of Object.keys(callSheet)) {
      if (!key.startsWith('manual:') || byKey.has(key)) continue
      const id = key.slice('manual:'.length).trim()
      if (id) missingManualIds.push(id)
      byKey.set(key, {
        key,
        name: 'External',
        roleLabel: 'Crew',
        source: 'manual',
      })
    }
    if (missingManualIds.length > 0) {
      const { data: byId } = await supabase
        .from('project_manual_crew_readable')
        .select('id, name, member_role')
        .in('id', missingManualIds)
      for (const m of byId ?? []) {
        const row = m as { id: string; name: string; member_role: string | null }
        const key = manualCallSheetKey(row.id)
        byKey.set(key, {
          key,
          name: (row.name && row.name.trim()) || 'Crew',
          roleLabel: (row.member_role && row.member_role.trim()) || 'Crew',
          source: 'manual',
        })
      }
    }
    setCrew([...byKey.values()])

    setUsingOfflinePack(false)
    setPackDownloadedAt(null)
    setPackTasks(null)
    setPackEquipment(null)
    setLoading(false)
  }, [projectId, shootDay, applyPack])

  const applyCallSheetDocToDrafts = useCallback((doc: CallSheetDocument) => {
    setCallDraft(doc.people)
    setDayTimesDraft(doc.day)
    setPlacesDraft(doc.places)
    setSpecialDraft(doc.special)
    setDepartmentsDraft(doc.departments)
    setContactsDraft(doc.contacts)
    setBackgroundDraft(doc.background)
    setScenesDraft(doc.scenes)
    setLocationsDraft(doc.locations)
  }, [])

  const currentCallSheetDoc = useCallback((): CallSheetDocument => {
    return serializeCallSheet({
      v: 2,
      people: callDraft,
      day: dayTimesDraft,
      places: placesDraft,
      special: specialDraft,
      departments: departmentsDraft,
      background: backgroundDraft,
      contacts: contactsDraft,
      scenes: scenesDraft,
      locations: locationsDraft,
    })
  }, [
    callDraft,
    dayTimesDraft,
    placesDraft,
    specialDraft,
    departmentsDraft,
    backgroundDraft,
    contactsDraft,
    scenesDraft,
    locationsDraft,
  ])

  const markCallSheetDirty = useCallback(() => {
    setCallSheetDirty(true)
    callSheetDirtyRef.current = true
  }, [])

  const applyProdDayToDrafts = useCallback(
    (row: ProductionDayRow) => {
      setProdDay(row)
      if (callSheetDirtyRef.current) return
      applyCallSheetDocToDrafts(normalizeCallSheet(row.call_sheet))
      setWrapDraft(row.wrap_time ?? '')
      setNotesDraft(row.notes ?? '')
    },
    [applyCallSheetDocToDrafts]
  )

  const parseProdDayRow = (raw: Record<string, unknown>): ProductionDayRow | null => {
    const id = raw.id
    const project_id = raw.project_id
    if (id == null || project_id == null) return null
    return {
      id: String(id),
      project_id: String(project_id),
      date: String(raw.date ?? '').slice(0, 10),
      wrap_time: (raw.wrap_time as string | null) ?? null,
      notes: (raw.notes as string | null) ?? null,
      call_sheet: normalizeCallSheet(raw.call_sheet),
    }
  }

  useEffect(() => {
    callSheetDirtyRef.current = callSheetDirty
  }, [callSheetDirty])

  const appliedCallDayRef = useRef<string | null>(null)

  useEffect(() => {
    if (!prodDay || prodDay.date.slice(0, 10) !== shootDay) {
      if (!prodDay) {
        applyCallSheetDocToDrafts(emptyCallSheet())
        setWrapDraft('')
        setNotesDraft('')
        setCallSheetDirty(false)
        callSheetDirtyRef.current = false
        appliedCallDayRef.current = null
      }
      return
    }
    const sameDay = appliedCallDayRef.current === shootDay
    if (callSheetDirty && sameDay) return
    appliedCallDayRef.current = shootDay
    applyCallSheetDocToDrafts(normalizeCallSheet(prodDay.call_sheet))
    setWrapDraft(prodDay.wrap_time ?? '')
    setNotesDraft(prodDay.notes ?? '')
    if (!sameDay) {
      setCallSheetDirty(false)
      callSheetDirtyRef.current = false
    }
  }, [prodDay, shootDay, callSheetDirty, applyCallSheetDocToDrafts])

  const nextShootDay = useMemo(() => {
    const index = productionDays.indexOf(shootDay)
    if (index < 0 || index >= productionDays.length - 1) return null
    return productionDays[index + 1]
  }, [productionDays, shootDay])

  useEffect(() => {
    if (!nextShootDay) {
      setAdvance(null)
      return
    }
    const dayLabel = callSheetDayLabel(productionDays.indexOf(nextShootDay) + 1, productionDays.length || null)
    if (usingOfflinePack) {
      setAdvance({
        dateLabel: formatCallSheetDate(nextShootDay),
        dayLabel,
        generalCall: '',
        notes: '',
        sceneCount: 0,
        filled: false,
      })
      return
    }
    let cancelled = false
    void (async () => {
      const { data } = await supabase
        .from('production_days')
        .select('notes, call_sheet')
        .eq('project_id', projectId)
        .eq('date', nextShootDay)
        .maybeSingle()
      if (cancelled) return
      const doc = normalizeCallSheet(data?.call_sheet)
      const notesLine = String(data?.notes ?? '')
        .trim()
        .split('\n')[0]
        .trim()
      setAdvance({
        dateLabel: formatCallSheetDate(nextShootDay),
        dayLabel,
        generalCall: doc.day.general_call.trim(),
        notes: notesLine,
        sceneCount: doc.scenes.length,
        filled: Boolean(doc.day.general_call.trim() || doc.scenes.length || notesLine || Object.keys(doc.people).length),
      })
    })()
    return () => {
      cancelled = true
    }
  }, [nextShootDay, productionDays, projectId, usingOfflinePack])

  const fetchProdDayOnly = useCallback(async () => {
    if (!projectId || !shootDay) return
    if (usingOfflinePack) return
    const { data, error } = await supabase
      .from('production_days')
      .select('*')
      .eq('project_id', projectId)
      .eq('date', shootDay)
      .maybeSingle()
    if (error) {
      Alert.alert('Call sheet', error.message)
      return
    }
    if (!data) {
      if (!callSheetDirtyRef.current) setProdDay(null)
      return
    }
    const row = parseProdDayRow(data as Record<string, unknown>)
    if (row) applyProdDayToDrafts(row)
  }, [projectId, shootDay, applyProdDayToDrafts, usingOfflinePack])

  useEffect(() => {
    const open = openFeature === 'call_sheet'
    const entered = open && !prevCallSheetOpenRef.current
    prevCallSheetOpenRef.current = open
    if (!entered || !projectId || !shootDay) return
    void fetchProdDayOnly()
  }, [openFeature, projectId, shootDay, fetchProdDayOnly])

  useEffect(() => {
    if (openFeature !== 'call_sheet') return
    // Re-fetch when opening Call Sheet so web-added external crew appears immediately.
    void load()
  }, [openFeature, load])

  useEffect(() => {
    if (openFeature !== 'call_sheet' || !projectId || !shootDay || usingOfflinePack) return

    const channel = supabase
      .channel(`production-day-${projectId}-${shootDay}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'production_days',
          filter: `project_id=eq.${projectId}`,
        },
        (payload) => {
          const row = payload.new as Record<string, unknown> | undefined
          if (!row?.id) return
          const parsed = parseProdDayRow(row)
          if (!parsed || parsed.date !== shootDay) return
          if (callSheetDirtyRef.current) return
          applyProdDayToDrafts(parsed)
        }
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [openFeature, projectId, shootDay, applyProdDayToDrafts, usingOfflinePack])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useEffect(() => {
    return subscribeOfflinePack((id) => {
      if (id !== projectId) return
      setLoading(true)
      void load()
    })
  }, [projectId, load])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      void (async () => {
        await flushShotStatusOutbox(projectId)
        setPendingStatuses(await pendingShotStatusCount(projectId))
      })()
    })
    return () => sub.remove()
  }, [projectId])

  const doneToday = useMemo(
    () => shots.filter((s) => s.status === 'done' || s.status === 'pick').length,
    [shots]
  )
  const totalToday = shots.length
  const progressPct = totalToday ? Math.round((doneToday / totalToday) * 100) : 0

  const upsertShotField = async (id: string, patch: Partial<ProductionShot>) => {
    if (!requireOnlineEdits()) return false
    setBusyShot(id)
    const { error } = await supabase
      .from('production_shots')
      .update(patch)
      .eq('id', id)
      .eq('project_id', projectId)
    setBusyShot(null)
    if (error) {
      Alert.alert('Save failed', error.message)
      return false
    }
    setShots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))
    return true
  }

  const beginEditShot = (s: ProductionShot) => {
    if (!requireOnlineEdits()) return
    setShotDrafts((prev) => ({
      ...prev,
      [s.id]: {
        scene_nr: s.scene_nr ?? '',
        location: s.location ?? '',
        framing: expandFramingAbbreviations(s.framing ?? ''),
        description: s.description ?? '',
        lens: s.lens ?? '',
        audio_notes: s.audio_notes ?? '',
      },
    }))
    setEditingShotId(s.id)
  }

  const saveEditingShot = async (s: ProductionShot) => {
    const draft = shotDrafts[s.id]
    if (!draft) {
      setEditingShotId(null)
      return
    }
    const normalized: ShotDraft = {
      ...draft,
      framing: expandFramingAbbreviations(draft.framing),
    }
    const ok = await upsertShotField(s.id, normalized)
    if (!ok) return
    setEditingShotId(null)
    await load()
  }

  const openAddShotModal = () => {
    if (!requireOnlineEdits()) return
    setNewShotDraft(EMPTY_SHOT_DRAFT)
    setAddShotOpen(true)
  }

  const closeAddShotModal = () => {
    if (savingNewShot) return
    setAddShotOpen(false)
    setNewShotDraft(EMPTY_SHOT_DRAFT)
  }

  const saveNewShot = async () => {
    if (!requireOnlineEdits()) return
    setSavingNewShot(true)
    const framing = expandFramingAbbreviations(newShotDraft.framing)
    const { data, error } = await supabase
      .from('production_shots')
      .insert({
        project_id: projectId,
        shoot_date: shootDay,
        scene_nr: newShotDraft.scene_nr.trim(),
        description: newShotDraft.description.trim(),
        lens: newShotDraft.lens.trim(),
        location: newShotDraft.location.trim(),
        framing,
        audio_notes: newShotDraft.audio_notes.trim(),
        brief_ai_synced: false,
        status: 'open',
      })
      .select('*')
      .single()
    setSavingNewShot(false)
    if (error) {
      Alert.alert('Shot', error.message)
      return
    }
    if (data) {
      setShots((prev) => [...prev, normalizeShotRow(data as Record<string, unknown>)])
      setAddShotOpen(false)
      setNewShotDraft(EMPTY_SHOT_DRAFT)
    }
  }

  const deleteShot = (s: ProductionShot) => {
    if (!requireOnlineEdits()) return
    const label = s.scene_nr?.trim() ? ` “${s.scene_nr.trim()}”` : ''
    Alert.alert('Delete shot', `Remove this shot${label}? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void confirmDeleteShot(s),
      },
    ])
  }

  const confirmDeleteShot = async (s: ProductionShot) => {
    setBusyShot(s.id)
    const { error } = await supabase
      .from('production_shots')
      .delete()
      .eq('id', s.id)
      .eq('project_id', projectId)
    setBusyShot(null)
    if (error) {
      Alert.alert('Shot', error.message)
      return
    }
    setShots((prev) => prev.filter((row) => row.id !== s.id))
    if (editingShotId === s.id) setEditingShotId(null)
  }

  const cycleStatus = (s: ProductionShot) => {
    const next = nextStatus(s.status)
    if (usingOfflinePack) {
      void (async () => {
        setBusyShot(s.id)
        setShots((prev) => prev.map((row) => (row.id === s.id ? { ...row, status: next } : row)))
        await queueShotStatus({ projectId, shotId: s.id, status: next })
        await patchShotStatusInPack(projectId, s.id, next)
        if (await isNetworkAvailable()) {
          await flushShotStatusOutbox(projectId)
        }
        setPendingStatuses(await pendingShotStatusCount(projectId))
        setBusyShot(null)
      })()
      return
    }
    void upsertShotField(s.id, { status: next })
  }

  const createToday = async () => {
    if (!requireOnlineEdits()) return
    setCreatingDay(true)
    const { data, error } = await supabase
      .from('production_days')
      .insert({
        project_id: projectId,
        date: shootDay,
        wrap_time: null,
        notes: '',
        call_sheet: {},
      })
      .select('*')
      .single()
    setCreatingDay(false)
    if (error) {
      Alert.alert('Production day', error.message)
      return
    }
    const row = data as Record<string, unknown>
    setProdDay({
      id: row.id as string,
      project_id: row.project_id as string,
      date: row.date as string,
      wrap_time: null,
      notes: '',
      call_sheet: {},
    })
  }

  const saveCallSheet = async () => {
    if (!prodDay) return
    if (!isCompany) {
      Alert.alert('Call sheet', 'Only the project host can edit the call sheet.')
      return
    }
    if (!requireOnlineEdits()) return
    setSavingCallSheet(true)
    const wrap_time = wrapDraft.trim() || null
    const call_sheet = serializeCallSheet(
      normalizeCallSheet(retainMissingCallSheetFields(prodDay.call_sheet, currentCallSheetDoc()))
    )
    const { error } = await supabase
      .from('production_days')
      .update({
        call_sheet,
        notes: notesDraft,
        wrap_time,
      })
      .eq('id', prodDay.id)
    setSavingCallSheet(false)
    if (error) {
      Alert.alert('Call sheet', error.message)
      return
    }
    const saved: ProductionDayRow = { ...prodDay, call_sheet, notes: notesDraft, wrap_time }
    setProdDay(saved)
    setCallSheetDirty(false)
    callSheetDirtyRef.current = false
    Alert.alert('Saved', 'Call sheet saved — web workspace updates automatically.')
  }

  const addManualToCallSheet = async () => {
    if (!isCompany || addingManual) return
    if (!requireOnlineEdits()) return
    const name = manualName.trim()
    if (name.length < 2) {
      Alert.alert('Add person', 'Please enter at least 2 characters for the name.')
      return
    }
    setAddingManual(true)
    const { error } = await supabase.from('project_manual_crew').insert({
      project_id: projectId,
      name,
      member_role: manualRole.trim() || 'crew',
      email: null,
      phone: null,
      created_by: userId,
    })
    setAddingManual(false)
    if (error) {
      Alert.alert('Could not add', error.message)
      return
    }
    setManualName('')
    setManualRole('')
    setAddManualOpen(false)
    void load()
  }

  const exportCallSheetPdf = async () => {
    setExportingPdf(true)
    try {
      if (usingOfflinePack) {
        const packed = await getPackedCallSheetPdfUri(projectId, shootDay)
        if (packed && (await Sharing.isAvailableAsync())) {
          await Sharing.shareAsync(packed, { mimeType: 'application/pdf', dialogTitle: 'Call Sheet' })
          setExportingPdf(false)
          return
        }
      }

      const html = buildCallSheetHtml({
        projectTitle,
        shootDay,
        notes: prodDay?.notes ?? notesDraft,
        wrapTime: wrapDraft || prodDay?.wrap_time,
        locationFallback: projectLocation,
        crew,
        callSheet: currentCallSheetDoc(),
        dayNumber: productionDays.indexOf(shootDay) >= 0 ? productionDays.indexOf(shootDay) + 1 : null,
        dayCount: productionDays.length || null,
        advanceLabel: advance ? `${advance.dateLabel}${advance.dayLabel ? ` · ${advance.dayLabel}` : ''}` : null,
      })

      const { uri } = await Print.printToFileAsync({ html })
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Call Sheet' })
      } else {
        Alert.alert('Share', 'Sharing is not available on this device.')
      }
    } catch (e) {
      Alert.alert('PDF', String(e))
    }
    setExportingPdf(false)
  }

  const showDataLoading = openFeature !== null && openFeature !== 'sun' && loading
  const activeMeta = openFeature ? PRODUCTION_SECTIONS.find((s) => s.id === openFeature) : null

  if (openFeature === null) {
    const dayIndex = productionDays.indexOf(shootDay)
    const dayNumber = dayIndex >= 0 ? dayIndex + 1 : null
    const dayCount = productionDays.length || null
    const dayLabel = callSheetDayLabel(dayNumber, dayCount)
    const hubKicker = [dayLabel ? `Shoot day ${dayLabel.replace(/^Day /, '')}` : null, shortShootDay(shootDay)]
      .filter(Boolean)
      .join(' · ')
    const generalCall = dayTimesDraft.general_call.trim()
    const hubLocation = [locationsDraft[0]?.name, placesDraft.basecamp, projectLocation]
      .map((value) => value?.trim())
      .find(Boolean)
    const hubSections = HUB_ORDER.map((id) => PRODUCTION_SECTIONS.find((section) => section.id === id)).filter(
      (section): section is (typeof PRODUCTION_SECTIONS)[number] => Boolean(section)
    )
    const hubDetail = (id: ProductionSectionId): string | undefined => {
      if (id === 'call_sheet' && scenesDraft.length > 0) {
        return scenesDraft.length === 1 ? '1 scene' : `${scenesDraft.length} scenes`
      }
      if (id === 'shotlist' && shots.length > 0) {
        const done = shots.filter((shot) => shot.status === 'done').length
        return `${done} of ${shots.length} done`
      }
      if (id === 'tasks' && packTasks) {
        const open = packTasks.filter((task) => !task.done).length
        return `${open} open`
      }
      if (id === 'equipment' && packEquipment) {
        const count = packEquipment.length
        return count === 1 ? '1 item' : `${count} items`
      }
      return undefined
    }
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={styles.hubContent} showsVerticalScrollIndicator={false}>
        {usingOfflinePack ? (
          <OfflinePackBanner downloadedAt={packDownloadedAt} pendingStatuses={pendingStatuses} />
        ) : null}
        {productionDays.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.dayStripScroll}
            contentContainerStyle={styles.dayStrip}
          >
            {productionDays.map((day) => {
              const active = day === shootDay
              const parts = dayChipParts(day)
              return (
                <TouchableOpacity
                  key={day}
                  style={[styles.dayChip, active && styles.dayChipOn]}
                  onPress={() => setShootDay(day)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={shortShootDay(day)}
                >
                  <Text style={styles.dayChipWeek}>{parts.weekday}</Text>
                  <Text style={styles.dayChipNum}>{parts.day}</Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        ) : null}
        <GlassCard>
          <Text style={styles.hubKicker}>{hubKicker}</Text>
          <Text style={styles.hubCall}>{generalCall ? `Call ${generalCall}` : 'Call —'}</Text>
          {hubLocation ? <Text style={styles.hubLocation}>{hubLocation}</Text> : null}
        </GlassCard>
        <View>
          {hubSections.map((section, index) => (
            <IndexRow
              key={section.id}
              title={section.id === 'call_sheet' ? 'Call sheet' : section.label}
              detail={hubDetail(section.id)}
              divider={index < hubSections.length - 1}
              onPress={() => setOpenFeature(section.id)}
            />
          ))}
        </View>
        <OfflinePackCard
          projectId={projectId}
          projectTitle={projectTitle}
          jobId={jobId}
          shootDates={productionDays}
          projectLocation={projectLocation}
        />
      </ScrollView>
    )
  }

  return (
    <View style={styles.detailRoot}>
      <View style={styles.detailHeader}>
        <TouchableOpacity style={styles.detailBack} onPress={() => setOpenFeature(null)} hitSlop={10}>
          <ChevronLeft size={22} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
          <Text style={styles.detailBackText}>Production</Text>
        </TouchableOpacity>
        <Text style={styles.detailTitle} numberOfLines={1}>
          {activeMeta?.label ?? 'Production'}
        </Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {usingOfflinePack && (openFeature === 'shotlist' || openFeature === 'call_sheet') ? (
        <OfflinePackBanner downloadedAt={packDownloadedAt} pendingStatuses={pendingStatuses} />
      ) : null}
      {openFeature === 'shotlist' || openFeature === 'call_sheet' ? (
        <View style={styles.shootDayRow}>
          <Text style={styles.shootDayLabel}>Shoot day</Text>
          {productionDays.length > 0 ? (
            <>
            <View ref={dayMenuAnchorRef} style={styles.dayMenuAnchor} collapsable={false}>
              <TouchableOpacity
                style={styles.shootDaySelect}
                onPress={() => {
                  if (dayPickerOpen) {
                    setDayPickerOpen(false)
                    return
                  }
                  dayMenuAnchorRef.current?.measureInWindow((x, y, width, height) => {
                    const room = Math.max(
                      size.touch,
                      Math.floor(windowHeight - (y + height + space.gap) - tabBarInset - space.gap)
                    )
                    setDayMenuFrame({ x, y: y + height + space.gap, width, room })
                    setDayPickerOpen(true)
                  })
                }}
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityState={{ expanded: dayPickerOpen }}
              >
                <Text style={styles.shootDaySelectText} numberOfLines={1}>
                  {formatShootDayOptionLabel(shootDay)}
                </Text>
                <ChevronDown
                  size={18}
                  color={color.text}
                  strokeWidth={ICON_STROKE}
                  style={{ transform: [{ rotate: dayPickerOpen ? '180deg' : '0deg' }] }}
                />
              </TouchableOpacity>
            </View>
            <Modal
              visible={dayPickerOpen}
              transparent
              animationType="none"
              onRequestClose={() => setDayPickerOpen(false)}
            >
              <View style={styles.dayMenuOverlay}>
                <Pressable style={StyleSheet.absoluteFill} onPress={() => setDayPickerOpen(false)} />
                <View
                  style={[
                    styles.dayMenu,
                    {
                      top: dayMenuFrame.y,
                      left: dayMenuFrame.x,
                      width: dayMenuFrame.width,
                      height: Math.min(productionDays.length * size.touch, dayMenuFrame.room),
                    },
                  ]}
                >
                  <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled>
                    {productionDays.map((item) => {
                      const active = item === shootDay
                      return (
                        <TouchableOpacity
                          key={item}
                          style={[styles.dayMenuRow, active && styles.dayMenuRowOn]}
                          onPress={() => {
                            setDayPickerOpen(false)
                            setDayInput(item)
                            setShootDay(item)
                          }}
                        >
                          <Text style={styles.dayMenuText}>{formatShootDayOptionLabel(item)}</Text>
                        </TouchableOpacity>
                      )
                    })}
                  </ScrollView>
                </View>
              </View>
            </Modal>
            </>
          ) : (
            <View style={styles.shootDayControls}>
              <TextInput
                style={styles.shootDayInput}
                value={dayInput}
                onChangeText={setDayInput}
                placeholder={todayLocalISODate()}
                placeholderTextColor={color.textDisabled}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const v = parseIsoDateInput(dayInput)
                  if (!v) {
                    Alert.alert('Date', 'Use a valid date: YYYY-MM-DD')
                    return
                  }
                  setShootDay(v)
                }}
              />
            </View>
          )}
          {productionDays.length === 0 ? (
            <Text style={styles.shootDayHint}>
              Set the production window on Overview for a day list, or enter YYYY-MM-DD.
            </Text>
          ) : null}
        </View>
      ) : null}
      {openFeature === 'sun' ? (
        canUseSunPlanner ? (
          <ProductionSunPlannerSection initialLocation={projectLocation} />
        ) : (
          <View style={styles.aiDocCard}>
            <Text style={styles.aiDocTitle}>Sun Planner</Text>
            <Text style={styles.muted}>
              {sunPlannerLockedHint?.trim()
                ? sunPlannerLockedHint.trim()
                : 'Available on Freelancer Starter+ and Company Studio+ plans. Upgrade to unlock this feature.'}
            </Text>
          </View>
        )
      ) : null}
      {openFeature === 'tasks' ? (
        <ProductionTasksSection
          projectId={projectId}
          readOnly={usingOfflinePack}
          offlineTasks={usingOfflinePack ? packTasks : null}
        />
      ) : null}
      {openFeature === 'equipment' ? (
        <ProductionEquipmentSection
          projectId={projectId}
          readOnly={usingOfflinePack}
          offlineEquipment={usingOfflinePack ? packEquipment : null}
        />
      ) : null}

      {showDataLoading ? (
        <View style={styles.loadingBlock}>
          <ActivityIndicator color={color.text} />
          <Text style={styles.loadingHint}>Loading shots, crew, and day data…</Text>
        </View>
      ) : null}

      {openFeature === 'shotlist' && !loading ? (
        <FlexibleShotList projectId={projectId} shootDay={shootDay} readOnly={usingOfflinePack}>
        <>
      {/* —— Shot list —— */}
      <Text style={styles.featureTitle}>Shotlist</Text>
      <Text style={styles.shotListSub}>
        Scene, location, framing, action, lens, and audio — tap status to cycle (Open → Rolling → Done → Pick).
      </Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
      </View>
      <Text style={styles.progressLabel}>
        {doneToday} / {totalToday} shots marked done for {shootDay}
      </Text>

      {shots.map((s, idx) => (
        <View key={s.id} style={styles.shotCard}>
          <View style={styles.shotCardTop}>
            <View style={styles.shotCardTopLeft}>
              <Text style={styles.shotCardIndex}>Shot {idx + 1}</Text>
            </View>
            <View style={styles.shotCardTopActions}>
              <TouchableOpacity
                style={styles.editBtn}
                onPress={() => {
                  if (editingShotId === s.id) {
                    void saveEditingShot(s)
                  } else {
                    beginEditShot(s)
                  }
                }}
                disabled={busyShot === s.id}
              >
                {editingShotId === s.id ? (
                  <Check size={16} color={color.text} strokeWidth={ICON_STROKE} />
                ) : (
                  <Pencil size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => deleteShot(s)}
                disabled={busyShot === s.id}
              >
                <Trash2 size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.statusBtn}
                onPress={() => cycleStatus(s)}
                disabled={busyShot === s.id}
              >
                {statusDotColor(s.status) ? (
                  <View style={[styles.statusDot, { backgroundColor: statusDotColor(s.status) ?? color.textOnGlass }]} />
                ) : null}
                <Text style={styles.statusBtnText}>{STATUS_LABEL[s.status]}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {editingShotId === s.id ? (
            <>
              <Text style={styles.shotFieldLabel}>Scene / slate</Text>
              <TextInput
                style={styles.shotInput}
                placeholder="e.g. 3A"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.scene_nr ?? ''}
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], scene_nr: v } }))
                }
              />

              <Text style={styles.shotFieldLabel}>Location</Text>
              <TextInput
                style={styles.shotInput}
                placeholder="Set, room, stage…"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.location ?? ''}
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], location: v } }))
                }
              />

              <Text style={styles.shotFieldLabel}>Framing</Text>
              <TextInput
                style={styles.shotInput}
                placeholder="e.g. Wide est., MCU, product insert"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.framing ?? ''}
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], framing: v } }))
                }
              />

              <Text style={styles.shotFieldLabel}>Action / description</Text>
              <TextInput
                style={[styles.shotInput, styles.shotInputTall]}
                placeholder="What happens in the shot, blocking, talent…"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.description ?? ''}
                multiline
                textAlignVertical="top"
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], description: v } }))
                }
              />

              <Text style={styles.shotFieldLabel}>Camera / lens</Text>
              <TextInput
                style={styles.shotInput}
                placeholder="e.g. 35mm, 85mm / FX6"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.lens ?? ''}
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], lens: v } }))
                }
              />

              <Text style={styles.shotFieldLabel}>Audio</Text>
              <TextInput
                style={[styles.shotInput, styles.shotInputTall]}
                placeholder="Boom, lavs, ambient, music playback…"
                placeholderTextColor={color.textDisabled}
                value={shotDrafts[s.id]?.audio_notes ?? ''}
                multiline
                textAlignVertical="top"
                editable={busyShot !== s.id}
                onChangeText={(v) =>
                  setShotDrafts((prev) => ({ ...prev, [s.id]: { ...prev[s.id], audio_notes: v } }))
                }
              />
            </>
          ) : (
            <View style={styles.shotSummary}>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Scene:</Text> {s.scene_nr || '—'}
              </Text>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Location:</Text> {s.location || '—'}
              </Text>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Framing:</Text> {s.framing || '—'}
              </Text>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Action:</Text> {s.description || '—'}
              </Text>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Camera/Lens:</Text> {s.lens || '—'}
              </Text>
              <Text style={styles.shotSummaryLine}>
                <Text style={styles.shotSummaryLabel}>Audio:</Text> {s.audio_notes || '—'}
              </Text>
            </View>
          )}
          <ShotPhotos projectId={projectId} shootDay={shootDay} shotId={s.id} readOnly={usingOfflinePack} />
        </View>
      ))}

      <TouchableOpacity
        style={[styles.addRowBtn, busyShot && styles.dim]}
        onPress={openAddShotModal}
        disabled={!!busyShot}
      >
        <Plus size={20} color={color.onAccent} strokeWidth={ICON_STROKE} />
        <Text style={styles.addRowBtnText}>Add shot</Text>
      </TouchableOpacity>
        </>
        </FlexibleShotList>
      ) : null}

      {openFeature === 'call_sheet' && !loading ? (
        <>
      {/* —— Call sheet —— */}
      <Text style={styles.featureTitle}>Call sheet</Text>
      {!prodDay && (
        <Text style={styles.banner}>
          Saved once a production day exists for this date.
        </Text>
      )}
      {isCompany && !prodDay ? (
        <TouchableOpacity style={[styles.accentBtn, creatingDay && styles.dim]} onPress={createToday} disabled={creatingDay}>
          <Text style={styles.accentBtnText}>{creatingDay ? '…' : `Create production day for ${shootDay}`}</Text>
        </TouchableOpacity>
      ) : null}

      <CallSheetDayHeader
          projectTitle={projectTitle}
          shootDay={shootDay}
          projectLocation={projectLocation}
          dayNumber={productionDays.indexOf(shootDay) >= 0 ? productionDays.indexOf(shootDay) + 1 : null}
          dayCount={productionDays.length || null}
          wrapTime={wrapDraft}
          notes={notesDraft}
          day={dayTimesDraft}
          places={placesDraft}
          special={specialDraft}
          departments={departmentsDraft}
          contacts={contactsDraft}
          locations={locationsDraft}
          scenes={scenesDraft}
          editable={isCompany && !!prodDay && !usingOfflinePack}
          weatherEnabled={canUseProductionWeather}
          onChangeDay={(patch) => {
            if (!isCompany) return
            markCallSheetDirty()
            setDayTimesDraft((prev) => ({ ...prev, ...patch }))
          }}
          onChangePlaces={(patch) => {
            if (!isCompany) return
            markCallSheetDirty()
            setPlacesDraft((prev) => ({ ...prev, ...patch }))
          }}
          onChangeSpecial={(value) => {
            if (!isCompany) return
            markCallSheetDirty()
            setSpecialDraft(value)
          }}
          onChangeDepartments={(patch) => {
            if (!isCompany) return
            markCallSheetDirty()
            setDepartmentsDraft((prev) => ({ ...prev, ...patch }))
          }}
          onChangeContacts={(patch) => {
            if (!isCompany) return
            markCallSheetDirty()
            setContactsDraft((prev) => ({ ...prev, ...patch }))
          }}
          onChangeWrap={(value) => {
            if (!isCompany) return
            markCallSheetDirty()
            setWrapDraft(value)
          }}
          onChangeNotes={(value) => {
            if (!isCompany) return
            markCallSheetDirty()
            setNotesDraft(value)
          }}
          onChangeLocations={(rows) => {
            if (!isCompany) return
            markCallSheetDirty()
            setLocationsDraft(rows)
          }}
          onChangeScenes={(rows) => {
            if (!isCompany) return
            markCallSheetDirty()
            setScenesDraft(rows)
          }}
          you={youHighlight}
        >
      {(crew.length > 0 || (prodDay && isCompany)) ? (
        <View style={styles.csCrewSection}>
          <View style={styles.csCrewSectionHead}>
            <Users size={18} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
            <Text style={styles.csCrewSectionTitle}>Crew calls</Text>
            {prodDay && isCompany ? (
              <TouchableOpacity
                style={styles.csCrewAddBtn}
                onPress={() => setAddManualOpen((o) => !o)}
                disabled={addingManual}
              >
                <Text style={styles.csCrewAddBtnText}>
                  {addManualOpen ? 'Cancel' : '+ Person'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {addManualOpen && prodDay && isCompany ? (
            <View style={[styles.csMemberCard, { marginBottom: space.group }]}>
              <Text style={styles.csFieldLabel}>Name</Text>
              <TextInput
                style={styles.csInputBlock}
                placeholder="Name"
                placeholderTextColor={color.textDisabled}
                value={manualName}
                onChangeText={setManualName}
              />
              <Text style={[styles.csFieldLabel, { marginTop: 8 }]}>Role</Text>
              <TextInput
                style={styles.csInputBlock}
                placeholder="e.g. Gaffer"
                placeholderTextColor={color.textDisabled}
                value={manualRole}
                onChangeText={setManualRole}
              />
              <TouchableOpacity
                style={[styles.accentBtn, { marginTop: space.group, marginBottom: 0 }, addingManual && styles.dim]}
                onPress={() => void addManualToCallSheet()}
                disabled={addingManual}
              >
                <Text style={styles.accentBtnText}>{addingManual ? '…' : 'Add to call sheet'}</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {crew.length === 0 ? (
            <Text style={styles.subtle}>No crew on this project yet. Add someone without a Crea account above.</Text>
          ) : null}
          {callSheetCrew.map((m) => {
            const ov = callDraft[m.key]
            return (
              <CrewCallCard
                key={`${m.key}-${prodDay?.id ?? 'none'}`}
                name={m.name}
                roleLabel={m.roleLabel}
                source={m.source}
                mine={m.key === userId}
                callVal={ov?.call_time ?? ''}
                locVal={ov?.location ?? ''}
                callPlaceholder={dayTimesDraft.general_call.trim() || 'e.g. 07:00'}
                locPlaceholder={
                  placesDraft.basecamp.trim() || projectLocation || 'Address, stage, parking note…'
                }
                editable={isCompany && !!prodDay && !usingOfflinePack}
                onCallChange={(v) => {
                  if (!isCompany) return
                  markCallSheetDirty()
                  setCallDraft((prev) => ({
                    ...prev,
                    [m.key]: { ...(prev[m.key] ?? {}), call_time: v },
                  }))
                }}
                onLocChange={(v) => {
                  if (!isCompany) return
                  markCallSheetDirty()
                  setCallDraft((prev) => ({
                    ...prev,
                    [m.key]: { ...(prev[m.key] ?? {}), location: v },
                  }))
                }}
              />
            )
          })}
        </View>
      ) : null}
      <CallSheetScheduleCards
        editable={isCompany && !!prodDay && !usingOfflinePack}
        people={callSheetCrew.map((m) => ({ key: m.key, name: m.name, roleLabel: m.roleLabel }))}
        cells={callDraft}
        onChangePerson={(key, patch) => {
          if (!isCompany) return
          markCallSheetDirty()
          setCallDraft((prev) => ({
            ...prev,
            [key]: { ...(prev[key] ?? {}), ...patch },
          }))
        }}
        scenes={scenesDraft}
        locations={locationsDraft}
        onChangeScenes={(rows) => {
          if (!isCompany) return
          markCallSheetDirty()
          setScenesDraft(rows)
        }}
        background={backgroundDraft}
        onChangeBackground={(rows) => {
          if (!isCompany) return
          markCallSheetDirty()
          setBackgroundDraft(rows)
        }}
        advance={advance}
        onOpenAdvance={
          nextShootDay
            ? () => {
                setShootDay(nextShootDay)
              }
            : undefined
        }
      />
        </CallSheetDayHeader>

      {!isCompany ? (
        <Text style={styles.banner}>Only the project host can edit this call sheet. You can still read and export it.</Text>
      ) : null}

      <TouchableOpacity
        style={[styles.outlineBtn, exportingPdf && styles.dim]}
        onPress={exportCallSheetPdf}
        disabled={exportingPdf || crew.length === 0}
      >
        <Text style={styles.outlineBtnText}>{exportingPdf ? 'PDF…' : 'Export call sheet as PDF'}</Text>
      </TouchableOpacity>

      {prodDay && isCompany && !usingOfflinePack && callSheetShootLocationsEnabled() ? (
        <CallSheetImport
          projectId={projectId}
          userId={userId}
          shootDay={shootDay}
          dayId={prodDay.id}
          getCurrent={() => ({ document: currentCallSheetDoc(), wrapTime: wrapDraft, notes: notesDraft })}
          onSaved={(callSheet, wrap, notes) => {
            const doc = normalizeCallSheet(callSheet)
            applyCallSheetDocToDrafts(doc)
            setWrapDraft(wrap)
            setNotesDraft(notes)
            setCallSheetDirty(false)
            void load()
          }}
        />
      ) : null}

      {prodDay && isCompany ? (
        <>
          <TouchableOpacity
            style={[
              styles.saveCallSheetBtn,
              (savingCallSheet || !callSheetDirty) && styles.dim,
            ]}
            onPress={() => void saveCallSheet()}
            disabled={savingCallSheet || !callSheetDirty}
          >
            <Text style={styles.saveCallSheetBtnText}>
              {savingCallSheet ? 'Saving…' : 'Save call sheet'}
            </Text>
          </TouchableOpacity>
          {!callSheetDirty && !savingCallSheet ? (
            <Text style={styles.subtle}>Saved — syncs to web automatically.</Text>
          ) : null}
        </>
      ) : null}
        </>
      ) : null}
      </ScrollView>

      <KeyboardFormModal visible={addShotOpen} onClose={closeAddShotModal}>
        <Text style={styles.modalTitle}>New shot</Text>
        <Text style={styles.modalSub}>Shoot day {formatShootDayOptionLabel(shootDay)}</Text>

        <Text style={styles.shotFieldLabel}>Scene / slate</Text>
        <TextInput
          style={styles.shotInput}
          placeholder="e.g. 3A"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.scene_nr}
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, scene_nr: v }))}
        />

        <Text style={styles.shotFieldLabel}>Location</Text>
        <TextInput
          style={styles.shotInput}
          placeholder="Set, room, stage…"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.location}
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, location: v }))}
        />

        <Text style={styles.shotFieldLabel}>Framing</Text>
        <TextInput
          style={styles.shotInput}
          placeholder="e.g. Wide est., MCU, product insert"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.framing}
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, framing: v }))}
        />

        <Text style={styles.shotFieldLabel}>Action / description</Text>
        <TextInput
          style={[styles.shotInput, styles.shotInputTall]}
          placeholder="What happens in the shot, blocking, talent…"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.description}
          multiline
          textAlignVertical="top"
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, description: v }))}
        />

        <Text style={styles.shotFieldLabel}>Camera / lens</Text>
        <TextInput
          style={styles.shotInput}
          placeholder="e.g. 35mm, 85mm / FX6"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.lens}
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, lens: v }))}
        />

        <Text style={styles.shotFieldLabel}>Audio</Text>
        <TextInput
          style={[styles.shotInput, styles.shotInputTall]}
          placeholder="Boom, lavs, ambient, music playback…"
          placeholderTextColor="rgba(255,255,255,0.25)"
          value={newShotDraft.audio_notes}
          multiline
          textAlignVertical="top"
          onChangeText={(v) => setNewShotDraft((prev) => ({ ...prev, audio_notes: v }))}
        />

        <View style={styles.modalActions}>
          <TouchableOpacity
            style={[styles.modalBtn, styles.modalBtnGhost]}
            onPress={closeAddShotModal}
            disabled={savingNewShot}
          >
            <Text style={styles.modalBtnGhostText}>Cancel</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modalBtn, styles.modalBtnAccent, savingNewShot && styles.dim]}
            onPress={() => void saveNewShot()}
            disabled={savingNewShot}
          >
            <Text style={styles.modalBtnAccentText}>{savingNewShot ? 'Saving…' : 'Add shot'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardFormModal>
    </View>
  )
}

export default ProductionTab

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingBottom: 40 },
  hubContent: { paddingBottom: 40, gap: space.section },
  dayStripScroll: { flexGrow: 0, height: 60 },
  dayStrip: { gap: space.group },
  dayChip: {
    width: 64,
    height: 60,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayChipOn: { backgroundColor: color.selectedFill },
  dayChipWeek: { ...typeScale.caption, color: color.textOnGlass },
  dayChipNum: { ...typeScale.rowTitle, fontWeight: '600' },
  hubKicker: { ...typeScale.caption, color: color.textOnGlass },
  hubCall: { ...typeScale.hero, marginTop: 6 },
  hubLocation: { ...typeScale.rowMeta, color: color.textOnGlass, marginTop: 6 },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingVertical: 16,
    paddingHorizontal: 16,
    marginBottom: space.group,
    gap: space.group,
  },
  categoryCardText: { flex: 1 },
  categoryTitle: { fontSize: 17, fontWeight: '800', color: '#fff', marginBottom: 4 },
  categorySub: { fontSize: 13, color: 'rgba(255,255,255,0.42)', lineHeight: 18 },
  detailRoot: { flex: 1 },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 10,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  detailBack: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 6, paddingRight: 8 },
  detailBackText: { ...typeScale.rowTitle, color: color.textOnGlass, fontWeight: '600' },
  detailTitle: { ...typeScale.rowTitle, flex: 1, fontWeight: '600', textAlign: 'right' },
  featureTitle: { ...typeScale.subScreenTitle, marginTop: space.section, marginBottom: space.rowY },
  shootDayRow: {
    marginBottom: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
    zIndex: 20,
    overflow: 'visible',
  },
  shootDayLabel: {
    fontSize: 10,
    color: 'rgba(255,255,255,0.38)',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  dayMenuAnchor: { position: 'relative', zIndex: 20 },
  shootDaySelect: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: size.touch,
    backgroundColor: '#111',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.35)',
    paddingHorizontal: 14,
  },
  dayMenuOverlay: { flex: 1 },
  dayMenu: {
    position: 'absolute',
    overflow: 'hidden',
    borderRadius: radius.field,
    backgroundColor: color.ground,
    borderWidth: 1,
    borderColor: color.line,
  },
  dayMenuRow: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.cardPad,
  },
  dayMenuRowOn: { backgroundColor: color.selectedFill },
  dayMenuText: { ...typeScale.rowTitle },
  shootDaySelectText: {
    flex: 1,
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  shootDayControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  shootDayInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
    backgroundColor: '#111',
  },
  shootDayHint: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.32)',
    marginTop: 8,
    lineHeight: 16,
  },
  sectionHead: {
    fontSize: 20,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 2,
    marginBottom: space.group,
  },
  sectionSp: { marginTop: space.sectionBreak },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#1a1a1a',
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    backgroundColor: color.accent,
    borderRadius: radius.pill,
  },
  progressLabel: { fontSize: 13, color: 'rgba(255,255,255,0.55)', marginBottom: 16 },
  shotListSub: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.38)',
    lineHeight: 17,
    marginBottom: 14,
  },
  shotCard: {
    backgroundColor: '#111',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    padding: 14,
    marginBottom: space.group,
  },
  shotCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.group,
    gap: space.group,
  },
  shotCardTopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  shotCardTopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shotCardIndex: { ...typeScale.rowTitle, fontWeight: '600' },
  syncedBadge: {
    ...typeScale.caption,
    color: color.textOnGlass,
    backgroundColor: color.fieldFill,
    borderRadius: radius.pill,
    paddingHorizontal: space.gap,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  editBtn: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 30, fontWeight: '900', color: '#ffd45c', textTransform: 'uppercase', marginBottom: 6 },
  modalSub: { fontSize: 13, color: 'rgba(255,255,255,0.4)', marginBottom: 16, lineHeight: 18 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: space.section },
  modalBtn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnGhost: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  modalBtnGhostText: { color: 'rgba(255,255,255,0.8)', fontWeight: '700', fontSize: 14, textAlign: 'center' },
  modalBtnAccent: { backgroundColor: '#ffd45c' },
  modalBtnAccentText: { color: '#0a0a0a', fontWeight: '800', fontSize: 14, textAlign: 'center' },
  shotFieldLabel: {
    fontSize: 10,
    color: 'rgba(255,255,255,0.38)',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 6,
    marginTop: 4,
  },
  shotInput: {
    backgroundColor: '#0d0d0d',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
    marginBottom: 4,
  },
  shotInputTall: { minHeight: 72, paddingTop: 10, marginBottom: 8 },
  shotSummary: { gap: 6 },
  shotSummaryLine: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.86)',
    lineHeight: 19,
  },
  shotSummaryLabel: {
    color: 'rgba(255,212,92,0.9)',
    fontWeight: '700',
  },
  statusDot: { width: 7, height: 7, borderRadius: radius.pill, backgroundColor: color.textOnGlass },
  statusBtn: {
    alignSelf: 'center',
    height: 26,
    paddingHorizontal: space.gap,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.lineOnGlass,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  statusBtnText: { ...typeScale.tag, color: color.text },
  st_open: { backgroundColor: 'rgba(255,255,255,0.15)', borderColor: 'rgba(255,255,255,0.2)' },
  st_rolling: { backgroundColor: '#378ADD', borderColor: '#378ADD' },
  st_done: { borderColor: color.good },
  st_pick: { borderColor: color.pick },
  statusTxtDark: { color: '#0a0a0a' },
  statusTxtLight: { color: 'rgba(255,255,255,0.95)' },
  addRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: color.accent,
    borderRadius: radius.control,
    paddingVertical: 12,
    marginTop: space.group,
    marginBottom: 8,
  },
  addRowBtnText: { ...typeScale.button, color: color.onAccent },
  dim: { opacity: 0.55 },
  banner: {
    ...typeScale.caption,
    marginBottom: space.group,
  },
  accentBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.control,
    minHeight: size.button,
    paddingHorizontal: space.cardPad,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.section,
  },
  accentBtnText: { ...typeScale.button, color: color.onAccent },
  outlineBtn: {
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.glassFill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.gap,
    marginBottom: space.gap,
  },
  outlineBtnText: { ...typeScale.button, color: color.text },
  csLogisticsCard: {
    marginBottom: 20,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.22)',
    backgroundColor: '#121212',
  },
  csLogisticsHeader: { flexDirection: 'row', gap: 14, marginBottom: 14 },
  csLogisticsIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,212,92,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.25)',
  },
  csLogisticsHeaderText: { flex: 1, minWidth: 0 },
  csLogisticsKicker: {
    fontSize: 10,
    fontWeight: '800',
    color: 'rgba(255,212,92,0.85)',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  csLogisticsTitle: { fontSize: 18, fontWeight: '800', color: '#fff', marginBottom: 6 },
  csLogisticsHint: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.42)',
    lineHeight: 17,
  },
  csCrewSection: { marginTop: space.sectionBreak, marginBottom: 8 },
  csCrewSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    marginBottom: space.group,
  },
  csCrewSectionTitle: { ...typeScale.label, flex: 1 },
  csCrewAddBtn: {
    minHeight: 34,
    paddingHorizontal: space.group,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  csCrewAddBtnText: {
    ...typeScale.tag,
    fontWeight: '700',
    color: color.onAccent,
  },
  csMemberCard: {
    marginBottom: space.group,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: '#111',
  },
  csMemberCardMine: {
    borderLeftWidth: 4,
    borderLeftColor: color.text,
  },
  csMemberHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  csMemberHeadClosed: { marginBottom: 0, paddingBottom: 0, borderBottomWidth: 0 },
  csNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  csYouPill: {
    paddingHorizontal: space.gap,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  csYouPillText: { ...typeScale.caption, color: color.text },
  csName: { fontSize: 16, fontWeight: '800', color: '#fff', flex: 1, minWidth: 0 },
  csMemberPreview: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.55)',
  },
  csMemberPreviewMine: { color: color.text },
  csRolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 100,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  csRolePillText: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.55)' },
  csFieldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: space.group },
  csFieldGrow: { flex: 1, minWidth: 0 },
  csFieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.35)',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  csInputBlock: {
    backgroundColor: '#0a0a0a',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  csInputBlockTall: { minHeight: 72, paddingTop: 11 },
  subtle: { ...typeScale.caption, marginBottom: 16 },
  fieldLabel: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.4)',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 8,
    marginTop: 8,
  },
  wrapInput: {
    backgroundColor: '#111',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#fff',
    fontSize: 15,
    marginBottom: 8,
  },
  notesInput: {
    minHeight: 120,
    backgroundColor: '#111',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#fff',
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
    marginBottom: 4,
  },
  saveCallSheetBtn: {
    marginTop: 20,
    backgroundColor: '#ffd45c',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: space.group,
  },
  saveCallSheetBtnText: { color: '#0a0a0a', fontWeight: '800', fontSize: 15 },
  muted: { fontSize: 13, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic' },
  aiDocCard: {
    marginTop: space.section,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#111',
  },
  aiDocTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#fff',
    marginBottom: space.group,
  },
  loadingBlock: { paddingVertical: 24, alignItems: 'center', gap: space.group },
  loadingHint: { fontSize: 13, color: 'rgba(255,255,255,0.45)' },
})
