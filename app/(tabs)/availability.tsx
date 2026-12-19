import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { KeyboardAwareScrollView } from '@/components/KeyboardAwareScrollView'
import { useRouter } from 'expo-router'
import { peekScreenReturn, returnToPreviousScreen, screenReturnLabel } from '@/lib/screenReturn'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { useFocusEffect } from '@react-navigation/native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { GlassCard } from '@/components/ui/GlassCard'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE } from '@/lib/iconTheme'
import { isFreelancerProfile } from '@/lib/profileRole'
import {
  type CalendarDefaultMode,
  type CellState,
  DAY_LABELS_EN,
  effectiveDayStateMap,
  toISODateLocal,
  toJsonPayload,
} from '@/lib/availabilityCalendar'
import { addMonths, buildMonthSlotMatrix, formatMonthTitle } from '@/lib/calendarMonth'
import {
  readCachedAvailability,
  hydrateAvailabilityFromDisk,
  loadAvailabilityCache,
  cacheAvailability,
} from '@/lib/availabilityCache'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'

function readInitialAvailability(): {
  loading: boolean
  role: string | null
  days: Record<string, CellState>
  notes: string
  defaultMode: CalendarDefaultMode
} {
  const uid = peekWarmedOverview()?.userId
  if (!uid) {
    return { loading: true, role: null, days: {}, notes: '', defaultMode: 'available' }
  }
  const cached = readCachedAvailability(uid)
  if (!cached) {
    return { loading: true, role: null, days: {}, notes: '', defaultMode: 'available' }
  }
  return {
    loading: false,
    role: cached.role,
    days: cached.days,
    notes: cached.notes,
    defaultMode: cached.defaultMode,
  }
}

type MonthPageProps = {
  year: number
  monthIndex: number
  days: Record<string, CellState>
  defaultMode: CalendarDefaultMode
  todayISO: string
  selectedIsos: ReadonlySet<string>
  onTapDay: (iso: string) => void
  onShiftMonth: (delta: number) => void
}

function MonthPage({
  year,
  monthIndex,
  days,
  defaultMode,
  todayISO,
  selectedIsos,
  onTapDay,
  onShiftMonth,
}: MonthPageProps) {
  const slotMatrix = useMemo(() => buildMonthSlotMatrix(year, monthIndex), [year, monthIndex])

  const rows: ReactNode[] = []
  for (let ri = 0; ri < slotMatrix.length; ri++) {
    const rowSlots = slotMatrix[ri]
    rows.push(
      <View key={ri} style={styles.weekRow} collapsable={false}>
        {rowSlots.map((iso, ci) => {
          if (iso == null) {
            return <View key={`e-${ri}-${ci}`} style={[styles.dayCell, styles.dayCellEmpty]} />
          }
          const st = effectiveDayStateMap(days, iso, defaultMode)
          const isToday = iso === todayISO
              const isSelected = selectedIsos.has(iso)
          const dayNum = parseInt(iso.slice(8, 10), 10)
          return (
            <Pressable
              key={iso}
              accessibilityRole="button"
              accessibilityLabel={`Day ${dayNum}`}
                  onPress={() => onTapDay(iso)}
              style={({ pressed }) => [
                styles.dayCell,
                st === 'off' && styles.cellOff,
                st === 'available' && styles.cellAvailable,
                st === 'booked' && styles.cellBooked,
                isToday && styles.cellTodayRing,
                    isSelected && styles.cellSelectionRing,
                pressed && styles.dayCellPressed,
              ]}
            >
              <Text style={[styles.dayNum, st === 'off' && styles.dayNumMuted]}>{dayNum}</Text>
              {st === 'available' || st === 'booked' ? (
                <View style={[styles.stateDot, st === 'available' ? styles.dotAvailable : styles.dotBooked]} />
              ) : null}
            </Pressable>
          )
        })}
      </View>
    )
  }

  return (
    <View style={styles.monthPage}>
      <View style={styles.monthTitleRow}>
        <TouchableOpacity
          onPress={() => onShiftMonth(-1)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          style={styles.monthNavHit}
        >
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
        </TouchableOpacity>
        <Text style={styles.monthTitle}>{formatMonthTitle(year, monthIndex)}</Text>
        <TouchableOpacity
          onPress={() => onShiftMonth(1)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          style={styles.monthNavHit}
        >
          <ChevronRight size={22} color={color.text} strokeWidth={ICON_STROKE} />
        </TouchableOpacity>
      </View>
      <View style={styles.dayHeaderRow}>
        {DAY_LABELS_EN.map((d) => (
          <Text key={d} style={styles.dayHeader}>
            {d}
          </Text>
        ))}
      </View>
      <View
        style={styles.gridTouchLayer}
        collapsable={false}
      >
        {rows}
      </View>
    </View>
  )
}

export default function AvailabilityScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const [backLabel, setBackLabel] = useState(() => screenReturnLabel(peekScreenReturn()))

  useFocusEffect(
    useCallback(() => {
      setBackLabel(screenReturnLabel(peekScreenReturn()))
    }, [])
  )

  const boot = useRef(readInitialAvailability()).current
  const [loading, setLoading] = useState(boot.loading)
  const [saving, setSaving] = useState(false)
  const [role, setRole] = useState<string | null>(boot.role)
  const [days, setDays] = useState<Record<string, CellState>>(boot.days)
  const [defaultMode, setDefaultMode] = useState<CalendarDefaultMode>(boot.defaultMode)
  const [notes, setNotes] = useState(boot.notes)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cursor, setCursor] = useState(() => {
    const n = new Date()
    return new Date(n.getFullYear(), n.getMonth(), 1, 12, 0, 0, 0)
  })

  const todayISO = toISODateLocal(new Date())
  const [selectionMode, setSelectionMode] = useState<'tap' | 'range'>('tap')
  const [rangeStartIso, setRangeStartIso] = useState<string | null>(null)
  const [selectedIsos, setSelectedIsos] = useState<Set<string>>(new Set())
  const [applyState, setApplyState] = useState<CellState>('available')

  const load = useCallback(async () => {
    setLoadError(null)
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      return
    }

    let cached = readCachedAvailability(user.id)
    if (!cached) {
      await hydrateAvailabilityFromDisk(user.id)
      cached = readCachedAvailability(user.id)
    }
    if (cached) {
      setRole(cached.role)
      if (isFreelancerProfile(cached.role)) {
        setDays(cached.days)
        setNotes(cached.notes)
        setDefaultMode(cached.defaultMode)
      }
      setLoading(false)
    }

    const next = await loadAvailabilityCache(user.id)
    if (!next) {
      setLoadError('Could not load availability')
      setLoading(false)
      return
    }

    setRole(next.role)
    if (isFreelancerProfile(next.role)) {
      setDays(next.days)
      setNotes(next.notes)
      setDefaultMode(next.defaultMode)
    }
    cacheAvailability(user.id, next)
    setLoading(false)
  }, [loading])

  useEffect(() => {
    load()
  }, [load])

  const shiftMonth = useCallback((delta: number) => {
    setCursor((c) => addMonths(c, delta))
    setSelectedIsos(new Set())
    setRangeStartIso(null)
  }, [])

  const onTapDay = useCallback((iso: string) => {
    if (selectionMode === 'tap') {
      setSelectedIsos((prev) => {
        const next = new Set(prev)
        if (next.has(iso)) next.delete(iso)
        else next.add(iso)
        return next
      })
      return
    }
    if (!rangeStartIso) {
      setRangeStartIso(iso)
      setSelectedIsos(new Set([iso]))
      return
    }
    const a = new Date(`${rangeStartIso}T12:00:00`)
    const b = new Date(`${iso}T12:00:00`)
    const from = a <= b ? a : b
    const to = a <= b ? b : a
    const next = new Set<string>()
    const cur = new Date(from)
    while (cur <= to) {
      next.add(toISODateLocal(cur))
      cur.setDate(cur.getDate() + 1)
    }
    setSelectedIsos(next)
    setRangeStartIso(null)
  }, [selectionMode, rangeStartIso])

  const applySelection = useCallback(() => {
    if (selectedIsos.size === 0) return
    setDays((prev) => {
      const next = { ...prev }
      selectedIsos.forEach((iso) => {
        if (applyState === defaultMode) delete next[iso]
        else next[iso] = applyState
      })
      return next
    })
    setSelectedIsos(new Set())
    setRangeStartIso(null)
  }, [selectedIsos, applyState, defaultMode])

  const save = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    setSaving(true)
    const payload = toJsonPayload(days, notes, defaultMode)
    const { error } = await supabase
      .from('profiles')
      .update({ availability_calendar: payload })
      .eq('id', user.id)

    setSaving(false)

    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }

    Alert.alert('Saved', 'Your availability calendar was updated.', [
      { text: 'OK', onPress: () => router.replace('/(tabs)/dashboard') },
    ])
  }

  if (loading) {
    return (
      <ScreenBackground glow>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.loadingPad}>
          <ScreenListSkeleton rows={6} />
        </View>
      </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!isFreelancerProfile(role)) {
    return (
      <ScreenBackground glow>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => returnToPreviousScreen(router)}
            hitSlop={12}
          >
            <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.backLabel}>{backLabel}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.blockedWrap}>
          <Text style={styles.blockedTitle}>Get booked only</Text>
          <Text style={styles.blockedSub}>Hire crew accounts don’t set personal availability here.</Text>
        </View>
      </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.flex}>
        <View style={styles.topBar}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => returnToPreviousScreen(router)}
            hitSlop={12}
          >
            <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.backLabel}>{backLabel}</Text>
          </TouchableOpacity>
        </View>

        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          extraBottomPadding={tabBarInset + space.section}
          includeTabBarInset={false}
          keyboardShouldPersistTaps="always"
          nestedScrollEnabled
        >
          <Text style={styles.kicker}>Availability</Text>
          <Text style={styles.title}>Set it once. Everyone sees it.</Text>
          <Text style={styles.subtitle}>
            Use arrows to change month. Select with Tap or Range, then apply.
            {defaultMode === 'available'
              ? ' Open (green) is the default; mark grey where you are not free.'
              : ' Empty days are blocked until you mark them free (older calendar format).'}
          </Text>

          {loadError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorTitle}>Couldn’t load data</Text>
              <Text style={styles.errorText}>{loadError}</Text>
              <Text style={styles.errorHint}>Try again in a moment.</Text>
            </View>
          ) : null}

          <View style={styles.modeRow}>
            <TouchableOpacity
              onPress={() => {
                setSelectionMode('tap')
                setRangeStartIso(null)
              }}
              style={[styles.modeChip, selectionMode === 'tap' && styles.modeChipOn]}
            >
              <Text style={[styles.modeChipText, selectionMode === 'tap' && styles.modeChipTextOn]}>Tap</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setSelectionMode('range')
                setRangeStartIso(null)
              }}
              style={[styles.modeChip, selectionMode === 'range' && styles.modeChipOn]}
            >
              <Text style={[styles.modeChipText, selectionMode === 'range' && styles.modeChipTextOn]}>Range</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setApplyState('available')} style={[styles.modeChip, applyState === 'available' && styles.modeChipOn]}>
              <Text style={[styles.modeChipText, applyState === 'available' && styles.modeChipTextOn]}>Set Free</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setApplyState('off')} style={[styles.modeChip, applyState === 'off' && styles.modeChipOn]}>
              <Text style={[styles.modeChipText, applyState === 'off' && styles.modeChipTextOn]}>Set Off</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.applyBtn, selectedIsos.size === 0 && styles.applyBtnDim]}
              disabled={selectedIsos.size === 0}
              onPress={applySelection}
            >
              <Text style={styles.applyBtnText}>Apply</Text>
            </TouchableOpacity>
          </View>

          <GlassCard style={styles.calendarCard}>
            <MonthPage
              year={cursor.getFullYear()}
              monthIndex={cursor.getMonth()}
              days={days}
              defaultMode={defaultMode}
              todayISO={todayISO}
              selectedIsos={selectedIsos}
              onTapDay={onTapDay}
              onShiftMonth={shiftMonth}
            />
            <Text style={styles.selectionInfo}>
              {selectedIsos.size > 0
                ? `${selectedIsos.size} day${selectedIsos.size === 1 ? '' : 's'} selected`
                : rangeStartIso
                  ? `Range start: ${rangeStartIso}`
                  : 'No days selected'}
            </Text>

            <View style={styles.legend}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.legendAvailable]} />
                <Text style={styles.legendText}>Available</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.legendBooked]} />
                <Text style={styles.legendText}>Booked</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, styles.legendToday]} />
                <Text style={styles.legendText}>Today</Text>
              </View>
            </View>
          </GlassCard>

          <Text style={styles.sectionLabel}>Note (optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. remote only, prefer after 2pm …"
            placeholderTextColor={color.textMuted}
            value={notes}
            onChangeText={setNotes}
            multiline
            maxLength={400}
            textAlignVertical="top"
          />

          <TouchableOpacity
            style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
            onPress={save}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={color.onAccent} />
            ) : (
              <Text style={styles.saveBtnText}>Save</Text>
            )}
          </TouchableOpacity>
        </KeyboardAwareScrollView>
      </View>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  loadingPad: { paddingHorizontal: space.screenX, paddingTop: space.group },
  topBar: { paddingHorizontal: space.group, paddingBottom: space.gap },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    alignSelf: 'flex-start',
    minHeight: size.touch,
    paddingHorizontal: space.gap,
  },
  backLabel: typeScale.rowTitle,
  scroll: { flex: 1 },
  scrollContent: { paddingBottom: space.section },
  kicker: { ...typeScale.label, marginBottom: space.group, paddingHorizontal: space.screenX },
  title: { ...typeScale.screenTitle, marginBottom: space.group, paddingHorizontal: space.screenX },
  subtitle: { ...typeScale.caption, marginBottom: space.group, paddingHorizontal: space.screenX },
  modeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.gap,
    marginBottom: space.group,
    paddingHorizontal: space.screenX,
  },
  modeChip: {
    minHeight: size.touch,
    borderRadius: radius.pill,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  modeChipOn: { backgroundColor: color.selectedFill },
  modeChipText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  modeChipTextOn: { color: color.text },
  applyBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
    flexShrink: 0,
  },
  applyBtnDim: { opacity: 0.45 },
  applyBtnText: { ...typeScale.pillButton, color: color.onAccent },
  calendarCard: { marginBottom: space.section, marginHorizontal: space.screenX },
  monthPage: { width: '100%' },
  gridTouchLayer: { flexGrow: 0 },
  dayCellPressed: { opacity: 0.85 },
  monthTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.group,
    gap: space.gap,
  },
  monthNavHit: { minWidth: size.touch, minHeight: size.touch, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { ...typeScale.rowTitle, flex: 1, textAlign: 'center' },
  dayHeaderRow: { flexDirection: 'row', marginBottom: space.gap, gap: space.gap, width: '100%' },
  dayHeader: { ...typeScale.caption, flex: 1, minWidth: 0, textAlign: 'center' },
  weekRow: { flexDirection: 'row', gap: space.gap, marginBottom: space.gap, width: '100%' },
  dayCell: {
    flex: 1,
    minWidth: 0,
    aspectRatio: 1,
    borderRadius: radius.tile,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayCellEmpty: { backgroundColor: 'transparent' },
  dayNum: typeScale.rowMeta,
  dayNumMuted: { color: color.textMuted },
  cellOff: {},
  cellAvailable: {},
  cellBooked: {},
  cellTodayRing: { borderWidth: 2, borderColor: color.accent },
  cellSelectionRing: { borderWidth: 2, borderColor: color.text },
  stateDot: {
    position: 'absolute',
    bottom: space.gap / 2,
    width: 4,
    height: 4,
    borderRadius: radius.pill,
  },
  dotAvailable: { backgroundColor: color.good },
  dotBooked: { backgroundColor: color.warn },
  selectionInfo: { ...typeScale.caption, marginTop: space.group },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.section,
    marginTop: space.group,
    paddingTop: space.group,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.lineOnGlass,
    justifyContent: 'center',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  legendDot: { width: space.gap, height: space.gap, borderRadius: radius.pill },
  legendAvailable: { backgroundColor: color.good },
  legendBooked: { backgroundColor: color.warn },
  legendToday: { backgroundColor: color.accent },
  legendText: typeScale.caption,
  sectionLabel: { ...typeScale.label, marginBottom: space.group, paddingHorizontal: space.screenX },
  input: {
    ...typeScale.body,
    minHeight: size.field * 2,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    padding: space.rowY,
    marginBottom: space.section,
    marginHorizontal: space.screenX,
  },
  saveBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: space.screenX,
  },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnText: { ...typeScale.button, color: color.onAccent },
  errorBox: {
    marginBottom: space.section,
    marginHorizontal: space.screenX,
    paddingVertical: space.group,
    paddingHorizontal: space.rowY,
    borderLeftWidth: 4,
    borderLeftColor: color.warn,
  },
  errorTitle: { ...typeScale.rowTitle, color: color.warn, marginBottom: space.gap },
  errorText: { ...typeScale.rowMeta, marginBottom: space.gap },
  errorHint: typeScale.caption,
  blockedWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: space.screenX },
  blockedTitle: { ...typeScale.subScreenTitle, marginBottom: space.group },
  blockedSub: typeScale.caption,
})
