import { useCallback, useEffect, useMemo, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Pressable } from 'react-native'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react-native'
import { formatProductionWindowSummary, inclusiveProductionDays, parseLocalYmd } from '@/lib/projectProductionWindow'
import { buildMonthSlotMatrix } from '@/lib/calendarMonth'
import { toISODateLocal } from '@/lib/availabilityCalendar'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  scheduleStart: string
  scheduleEnd: string
  onChangeStart: (v: string) => void
  onChangeEnd: (v: string) => void
  onSave: () => void | Promise<void>
  onClear: () => void | Promise<void>
  saving: boolean
  /** Starter freelancer plan — calendar blocking disabled */
  lockedByPlan: boolean
  /** Client company only — crew sees read-only summary */
  readOnly: boolean
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1, 12, 0, 0, 0)
}

function inclusiveRangeKeys(a: string, b: string): Set<string> {
  const da = new Date(`${a}T12:00:00`)
  const db = new Date(`${b}T12:00:00`)
  const [from, to] = da <= db ? [da, db] : [db, da]
  const out = new Set<string>()
  const cur = new Date(from)
  while (cur <= to) {
    out.add(toISODateLocal(cur))
    cur.setDate(cur.getDate() + 1)
  }
  return out
}

function pushRangeToParent(
  onChangeStart: (v: string) => void,
  onChangeEnd: (v: string) => void,
  keys: Set<string>
) {
  if (keys.size === 0) {
    onChangeStart('')
    onChangeEnd('')
    return
  }
  const sorted = [...keys].sort()
  onChangeStart(sorted[0]!)
  onChangeEnd(sorted[sorted.length - 1]!)
}

export function ProjectOverviewProductionWindow({
  scheduleStart,
  scheduleEnd,
  onChangeStart,
  onChangeEnd,
  onSave,
  onClear,
  saving,
  lockedByPlan,
  readOnly,
}: Props) {
  const summary = formatProductionWindowSummary(scheduleStart, scheduleEnd)
  const windowCopy = productionWindowCopy(scheduleStart, scheduleEnd, summary)
  const canEdit = !readOnly && !lockedByPlan
  const hasBothSaved =
    /^\d{4}-\d{2}-\d{2}$/.test(scheduleStart.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(scheduleEnd.trim())

  const todayIso = useMemo(() => toISODateLocal(new Date()), [])

  const [calendarExpanded, setCalendarExpanded] = useState(false)
  const [viewDate, setViewDate] = useState(() => startOfMonth(new Date()))
  const [selectionMode, setSelectionMode] = useState<'tap' | 'range'>('range')
  const [rangeAnchorIso, setRangeAnchorIso] = useState<string | null>(null)
  const [tapSelected, setTapSelected] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    const a = scheduleStart.trim().slice(0, 10)
    const b = scheduleEnd.trim().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b)) {
      setTapSelected(inclusiveRangeKeys(a, b))
    } else {
      setTapSelected(new Set())
    }
  }, [scheduleStart, scheduleEnd])

  useEffect(() => {
    const a = scheduleStart.trim().slice(0, 10)
    const p = /^\d{4}-\d{2}-\d{2}$/.test(a) ? parseYmdToDate(a) : null
    if (p) setViewDate(startOfMonth(p))
  }, [scheduleStart])

  const slotMatrix = useMemo(
    () => buildMonthSlotMatrix(viewDate.getFullYear(), viewDate.getMonth()),
    [viewDate]
  )

  const committedHighlight = useMemo(() => {
    const a = scheduleStart.trim().slice(0, 10)
    const b = scheduleEnd.trim().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(a) && /^\d{4}-\d{2}-\d{2}$/.test(b)) return inclusiveRangeKeys(a, b)
    return new Set<string>()
  }, [scheduleStart, scheduleEnd])

  const highlightMerged = useMemo(() => {
    const out = new Set<string>()
    committedHighlight.forEach((x) => out.add(x))
    tapSelected.forEach((x) => out.add(x))
    return out
  }, [committedHighlight, tapSelected])

  const canSelect = useCallback((iso: string | null) => Boolean(iso && iso >= todayIso), [todayIso])

  const onToggleTapDay = useCallback(
    (iso: string) => {
      if (!canSelect(iso)) return
      setTapSelected((prev) => {
        const next = new Set(prev)
        if (next.has(iso)) next.delete(iso)
        else next.add(iso)
        pushRangeToParent(onChangeStart, onChangeEnd, next)
        return next
      })
      setRangeAnchorIso(null)
    },
    [canSelect, onChangeEnd, onChangeStart]
  )

  const onRangeDay = useCallback(
    (iso: string) => {
      if (!canSelect(iso)) return
      if (!rangeAnchorIso) {
        setRangeAnchorIso(iso)
        setTapSelected(new Set([iso]))
        onChangeStart(iso)
        onChangeEnd(iso)
        return
      }
      const keys = inclusiveRangeKeys(rangeAnchorIso, iso)
      const filtered = new Set<string>()
      keys.forEach((k) => {
        if (canSelect(k)) filtered.add(k)
      })
      setTapSelected(filtered)
      pushRangeToParent(onChangeStart, onChangeEnd, filtered)
      setRangeAnchorIso(null)
    },
    [canSelect, onChangeEnd, onChangeStart, rangeAnchorIso]
  )

  const shiftMonth = (delta: number) => {
    setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + delta, 1, 12, 0, 0, 0))
    setRangeAnchorIso(null)
  }

  const monthLabel = viewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })

  const summaryBlock = (
    <View style={styles.summaryCopy}>
      <Text style={styles.summaryLabel}>Production window</Text>
      <View style={styles.summaryLines}>
        <View style={styles.summaryTextCol}>
          <Text
            style={windowCopy.muted ? styles.summaryTextMuted : styles.summaryText}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {windowCopy.dates}
          </Text>
          {windowCopy.days ? (
            <Text style={styles.summaryDays} numberOfLines={1}>
              {windowCopy.days}
            </Text>
          ) : null}
        </View>
        {canEdit ? (
          <ChevronDown
            size={18}
            color={color.text}
            strokeWidth={ICON_STROKE_LARGE}
            style={{ transform: [{ rotate: calendarExpanded ? '180deg' : '0deg' }] }}
          />
        ) : null}
      </View>
    </View>
  )

  return (
    <View style={styles.wrap}>
      {lockedByPlan ? (
        <Text style={styles.lockedHint}>Upgrade to Pro to sync busy dates to the freelancer&apos;s public profile.</Text>
      ) : null}
      {canEdit ? (
        <Pressable
          onPress={() => setCalendarExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={calendarExpanded ? 'Close production calendar' : 'Open production calendar'}
          accessibilityState={{ expanded: calendarExpanded }}
          style={({ pressed }) => [styles.dropdownTrigger, pressed && styles.dropdownTriggerPressed]}
        >
          {summaryBlock}
        </Pressable>
      ) : (
        summaryBlock
      )}
      {canEdit && calendarExpanded ? (
        <>
          <Text style={styles.calHint}>
            Same idea as the freelancer public calendar: use Range for a contiguous block (tap start, then end) or Tap to add /
            remove individual days. Saving stores the span from earliest to latest selected day (gaps are included).
          </Text>
          <View style={styles.monthNav}>
            <TouchableOpacity onPress={() => shiftMonth(-1)} hitSlop={12} accessibilityLabel="Previous month">
              <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
            <Text style={styles.month}>{monthLabel}</Text>
            <TouchableOpacity onPress={() => shiftMonth(1)} hitSlop={12} accessibilityLabel="Next month">
              <ChevronRight size={22} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
          </View>
          <View style={styles.selectModeRow}>
            <TouchableOpacity
              style={[styles.selectModeChip, selectionMode === 'range' && styles.selectModeChipOn]}
              onPress={() => {
                setSelectionMode('range')
                setRangeAnchorIso(null)
              }}
            >
              <Text style={[styles.selectModeText, selectionMode === 'range' && styles.selectModeTextOn]}>Range</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.selectModeChip, selectionMode === 'tap' && styles.selectModeChipOn]}
              onPress={() => {
                setSelectionMode('tap')
                setRangeAnchorIso(null)
              }}
            >
              <Text style={[styles.selectModeText, selectionMode === 'tap' && styles.selectModeTextOn]}>Tap</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.weekRow}>
            {WEEK.map((w, i) => (
              <View key={`${w}-${i}`} style={styles.weekCell}>
                <Text style={styles.weekLbl}>{w}</Text>
              </View>
            ))}
          </View>
          {slotMatrix.map((row, ri) => (
            <View key={ri} style={styles.weekRow}>
              {row.map((iso, ci) => {
                if (!iso) {
                  return <View key={`e-${ci}`} style={styles.weekCell} />
                }
                const dayNum = Number(iso.slice(8, 10))
                const isPast = iso < todayIso
                const isSel = highlightMerged.has(iso)
                const isToday = iso === todayIso
                return (
                  <View key={iso} style={styles.weekCell}>
                    <Pressable
                      style={styles.dayWrap}
                      disabled={isPast}
                      onPress={() => {
                        if (selectionMode === 'range') onRangeDay(iso)
                        else onToggleTapDay(iso)
                      }}
                      accessibilityLabel={`Select production day ${iso}`}
                    >
                      {isToday ? <View style={styles.todayDot} /> : null}
                      <View
                        style={[
                          styles.dayBox,
                          !isPast && styles.daySelectable,
                          isPast && styles.dayPast,
                          isSel && styles.daySelected,
                        ]}
                      >
                        <Text style={[styles.cellNum, isPast && styles.cellNumPast, isSel && styles.cellNumSel]}>
                          {dayNum}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                )
              })}
            </View>
          ))}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.btnDim]}
              onPress={() => void onSave()}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel="Save production dates"
            >
              <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save'}</Text>
            </TouchableOpacity>
            {hasBothSaved ? (
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => void onClear()}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Clear production dates"
              >
                <Text style={styles.clearBtnText}>Clear dates</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
      {canEdit ? null : readOnly ? (
        <Text style={styles.readOnlyHint}>Only the hiring company can edit these dates.</Text>
      ) : null}
    </View>
  )
}

function productionWindowCopy(
  start: string,
  end: string,
  summary: string | null
): { dates: string; days: string | null; muted: boolean } {
  if (!summary) return { dates: 'No dates set yet', days: null, muted: true }
  if (summary.startsWith('Set both') || summary.startsWith('End must')) {
    return { dates: summary, days: null, muted: true }
  }
  const a = start.trim().slice(0, 10)
  const b = end.trim().slice(0, 10)
  const da = parseLocalYmd(a)
  const db = parseLocalYmd(b)
  if (!da || !db) return { dates: summary, days: null, muted: true }
  const sameYear = da.getFullYear() === db.getFullYear()
  const left = da.toLocaleDateString('en-GB', sameYear
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' })
  const right = db.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  const days = inclusiveProductionDays(a, b)
  return {
    dates: `${left} → ${right}`,
    days: `${days} production ${days === 1 ? 'day' : 'days'}`,
    muted: false,
  }
}

function parseYmdToDate(ymd: string): Date | null {
  const t = ymd.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null
  const [y, mo, d] = t.split('-').map(Number)
  return new Date(y, mo - 1, d, 12, 0, 0, 0)
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: space.rowY,
    borderTopWidth: 1,
    borderTopColor: color.lineOnGlass,
    gap: space.gap,
  },
  lockedHint: { ...typeScale.caption, color: color.textOnGlass },
  summaryCopy: { gap: space.gap },
  summaryLabel: typeScale.label,
  summaryLines: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  summaryTextCol: { flex: 1, minWidth: 0, gap: 2 },
  dropdownTrigger: { minHeight: size.touch },
  dropdownTriggerPressed: { opacity: 0.88 },
  summaryText: { ...typeScale.rowTitle, fontWeight: '600' },
  summaryTextMuted: { ...typeScale.rowTitle, color: color.textOnGlass },
  summaryDays: typeScale.rowMeta,
  calHint: { ...typeScale.caption, marginBottom: space.gap },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.gap,
  },
  month: { ...typeScale.rowTitle, flex: 1, textAlign: 'center' },
  selectModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    marginBottom: space.gap,
  },
  selectModeChip: {
    minHeight: 34,
    borderRadius: radius.pill,
    paddingHorizontal: space.rowY,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
  },
  selectModeChipOn: { backgroundColor: color.selectedFill },
  selectModeText: { ...typeScale.tag, color: color.textOnGlass },
  selectModeTextOn: { color: color.text },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  weekLbl: { ...typeScale.caption, color: color.textDisabled },
  dayWrap: {
    width: '100%',
    maxWidth: 44,
    minHeight: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  todayDot: {
    position: 'absolute',
    top: 0,
    right: 4,
    width: 6,
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: color.text,
    zIndex: 2,
  },
  dayBox: {
    width: '100%',
    minHeight: 32,
    maxWidth: 44,
    borderRadius: radius.tile,
    justifyContent: 'center',
    alignItems: 'center',
  },
  daySelectable: { backgroundColor: color.goodFill },
  dayPast: { opacity: 0.35 },
  daySelected: { borderColor: color.accent, borderWidth: 1.5 },
  cellNum: { ...typeScale.caption, color: color.text, fontWeight: '600' },
  cellNumPast: { color: color.textDisabled },
  cellNumSel: { color: color.text },
  actions: { gap: space.gap, marginTop: space.rowY },
  saveBtn: {
    minHeight: size.touch,
    backgroundColor: color.accent,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDim: { opacity: 0.55 },
  saveBtnText: { ...typeScale.button, color: color.onAccent },
  clearBtn: { alignSelf: 'center', minHeight: size.touch, justifyContent: 'center', paddingHorizontal: space.gap },
  clearBtnText: { ...typeScale.label, color: color.textOnGlass },
  readOnlyHint: { ...typeScale.caption },
})
