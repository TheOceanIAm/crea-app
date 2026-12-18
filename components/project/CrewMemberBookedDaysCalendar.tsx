import { useMemo, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, Pressable } from 'react-native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { buildMonthSlotMatrix } from '@/lib/calendarMonth'
import { toISODateLocal } from '@/lib/availabilityCalendar'
import { ICON_STROKE } from '@/lib/iconTheme'
import type { BookedDateEntry } from '@/lib/memberBookedDates'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  productionWindowStart: string
  productionWindowEnd: string
  bookedSlots: BookedDateEntry[]
  /** Cycles each cell: off → full day → half day → off */
  onCycleIso: (iso: string) => void
  disabled?: boolean
  /** Parent shows summary — omit long instructional copy above the grid */
  hideInstructions?: boolean
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const

export function CrewMemberBookedDaysCalendar({
  productionWindowStart,
  productionWindowEnd,
  bookedSlots,
  onCycleIso,
  disabled = false,
  hideInstructions = false,
}: Props) {
  const todayIso = useMemo(() => toISODateLocal(new Date()), [])

  const windowOk =
    /^\d{4}-\d{2}-\d{2}$/.test(productionWindowStart.trim()) &&
    /^\d{4}-\d{2}-\d{2}$/.test(productionWindowEnd.trim()) &&
    productionWindowEnd.trim().slice(0, 10) >= productionWindowStart.trim().slice(0, 10)

  const ws = productionWindowStart.trim().slice(0, 10)
  const we = productionWindowEnd.trim().slice(0, 10)

  const [viewDate, setViewDate] = useState(() => {
    const a = productionWindowStart.trim().slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(a)) {
      const [y, mo, d] = a.split('-').map(Number)
      return new Date(y, mo - 1, d, 12, 0, 0, 0)
    }
    return new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12, 0, 0, 0)
  })

  const slotMatrix = useMemo(
    () => buildMonthSlotMatrix(viewDate.getFullYear(), viewDate.getMonth()),
    [viewDate],
  )

  const unitsByIso = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of bookedSlots) {
      if (s.units > 0) m.set(s.date, s.units)
    }
    return m
  }, [bookedSlots])

  const monthLabel = viewDate.toLocaleString('en-US', { month: 'long', year: 'numeric' }).toUpperCase()

  const shiftMonth = (delta: number) => {
    setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + delta, 1, 12, 0, 0, 0))
  }

  const canTapCell = (iso: string | null) => {
    if (!iso || disabled || !windowOk) return false
    if (iso < todayIso) return false
    return iso >= ws && iso <= we
  }

  return (
    <View style={styles.wrap}>
      {!hideInstructions ? (
        !windowOk ? (
          <Text style={styles.warn}>
            Set the overall production window on Overview first — then tap shoot days here (within that range).
          </Text>
        ) : (
          <Text style={styles.hint}>
            Tap a day to cycle: off → full day → half day → off. Then save.
          </Text>
        )
      ) : null}
      <View style={styles.monthNav}>
        <TouchableOpacity onPress={() => shiftMonth(-1)} hitSlop={12} accessibilityLabel="Previous month">
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
        </TouchableOpacity>
        <Text style={styles.month}>{monthLabel}</Text>
        <TouchableOpacity onPress={() => shiftMonth(1)} hitSlop={12} accessibilityLabel="Next month">
          <ChevronRight size={22} color={color.text} strokeWidth={ICON_STROKE} />
        </TouchableOpacity>
      </View>
      <View style={styles.weekRow}>
        {WEEK.map((w, i) => (
          <View key={`${w}-${i}`} style={styles.weekCell}>
            <Text style={styles.weekLbl}>{w}</Text>
          </View>
        ))}
      </View>
      <View style={!windowOk || disabled ? styles.dimmed : undefined}>
        {slotMatrix.map((row, ri) => (
          <View key={ri} style={styles.weekRow}>
            {row.map((iso, ci) => {
              if (!iso) return <View key={`e-${ci}`} style={styles.weekCell} />
              const dayNum = Number(iso.slice(8, 10))
              const tap = canTapCell(iso)
              const isPast = iso < todayIso
              const u = unitsByIso.get(iso) ?? 0
              const isFull = u >= 1
              const isHalf = u > 0 && u < 1
              const isToday = iso === todayIso
              const outside = windowOk && (iso < ws || iso > we)

              return (
                <View key={iso} style={styles.weekCell}>
                  <Pressable
                    style={styles.dayWrap}
                    disabled={!tap}
                    onPress={() => {
                      if (!tap) return
                      onCycleIso(iso)
                    }}
                    accessibilityLabel={`Cycle shoot day ${iso}`}
                  >
                    {isToday ? <View style={styles.todayDot} /> : null}
                    <View
                      style={[
                        styles.dayBox,
                        tap && styles.daySelectable,
                        (!tap || isPast || outside) && styles.dayMuted,
                        isFull && styles.daySelected,
                        isHalf && styles.dayHalf,
                      ]}
                    >
                      <Text
                        style={[
                          styles.cellNum,
                          (!tap || outside) && styles.cellNumMuted,
                          (isFull || isHalf) && styles.cellNumSel,
                        ]}
                      >
                        {dayNum}
                      </Text>
                      {isHalf ? (
                        <Text style={styles.halfBadge} accessibilityLabel="Half day">
                          ½
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                </View>
              )
            })}
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  warn: { ...typeScale.caption, lineHeight: 15, marginBottom: 8 },
  hint: { ...typeScale.caption, lineHeight: 15, marginBottom: 10 },
  monthNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  month: { ...typeScale.rowMeta, fontWeight: '800', flex: 1, textAlign: 'center' },
  weekRow: { flexDirection: 'row', marginBottom: 4 },
  weekCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  weekLbl: {
    ...typeScale.caption,
    fontWeight: '700',
    color: color.textOnGlass,
  },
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
    backgroundColor: color.accent,
    zIndex: 2,
  },
  dayBox: {
    position: 'relative',
    width: '100%',
    minHeight: 32,
    maxWidth: 44,
    borderRadius: radius.tile,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: color.fieldFill,
    borderWidth: 1,
    borderColor: color.line,
  },
  daySelectable: {
    backgroundColor: color.goodFill,
    borderColor: color.good,
  },
  dayMuted: {
    opacity: 0.35,
  },
  daySelected: {
    borderColor: color.line,
    borderWidth: 2,
    backgroundColor: color.selectedFill,
  },
  dayHalf: {
    borderColor: color.line,
    borderWidth: 2,
    borderStyle: 'dashed',
    backgroundColor: color.selectedFill,
  },
  halfBadge: {
    position: 'absolute',
    bottom: 1,
    ...typeScale.body,
    fontWeight: '800',
    color: color.text,
  },
  cellNum: { ...typeScale.caption, fontWeight: '600' },
  cellNumMuted: { color: color.textOnGlass },
  cellNumSel: { color: color.text },
  dimmed: { opacity: 0.45 },
})