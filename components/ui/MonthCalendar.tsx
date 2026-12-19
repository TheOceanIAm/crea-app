import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export type CalendarDayState = 'free' | 'booked' | 'off'

export type CalendarDay = {
  key: string
  label: string
  state: CalendarDayState
  selected?: boolean
  onPress?: () => void
  accessibilityLabel?: string
}

type Props = {
  monthLabel: string
  days: readonly CalendarDay[]
  onPrevious?: () => void
  onNext?: () => void
  weekdays?: readonly string[]
}

const DAY = 36
const RING = 1.5
const DEFAULT_WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const

export function MonthCalendar({
  monthLabel,
  days,
  onPrevious,
  onNext,
  weekdays = DEFAULT_WEEKDAYS,
}: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.month}>{monthLabel}</Text>
        <View style={styles.nav}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            onPress={onPrevious}
            disabled={!onPrevious}
            style={styles.navHit}
          >
            <ChevronLeft size={18} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next month"
            onPress={onNext}
            disabled={!onNext}
            style={styles.navHit}
          >
            <ChevronRight size={18} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          </Pressable>
        </View>
      </View>
      <View style={styles.grid}>
        {weekdays.map((day, index) => (
          <View key={`${day}-${index}`} style={styles.cell}>
            <Text style={typeScale.caption}>{day}</Text>
          </View>
        ))}
        {days.map((day) => {
          const booked = day.state === 'booked'
          return (
            <View key={day.key} style={styles.cell}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={day.accessibilityLabel ?? day.label}
                accessibilityState={{ selected: Boolean(day.selected), disabled: !day.onPress }}
                disabled={!day.onPress}
                onPress={day.onPress}
                style={[
                  styles.day,
                  day.state === 'free' ? styles.free : null,
                  booked ? styles.booked : null,
                  day.selected ? styles.selected : null,
                ]}
              >
                <Text
                  style={[
                    styles.dayText,
                    day.state === 'off' ? styles.offText : null,
                    booked ? styles.bookedText : null,
                    day.state === 'free' || day.selected ? styles.strongText : null,
                  ]}
                >
                  {day.label}
                </Text>
              </Pressable>
            </View>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: space.gap,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  month: {
    ...typeScale.button,
    color: color.text,
  },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  navHit: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '14.2857%',
    height: size.avatar,
    alignItems: 'center',
    justifyContent: 'center',
  },
  day: {
    width: DAY,
    height: DAY,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  free: {
    backgroundColor: color.goodFill,
  },
  booked: {
    backgroundColor: color.glassFill,
  },
  selected: {
    borderWidth: RING,
    borderColor: color.accent,
  },
  dayText: {
    ...typeScale.pillButton,
    fontWeight: '500',
    color: color.textDisabled,
  },
  offText: {
    color: color.textDisabled,
  },
  bookedText: {
    color: color.textMuted,
    textDecorationLine: 'line-through',
  },
  strongText: {
    fontWeight: '600',
    color: color.text,
  },
})
