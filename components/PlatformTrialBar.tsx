import { useMemo } from 'react'
import { StyleSheet, Text, View, type ViewStyle } from 'react-native'
import {
  isWithinPlatformTrialPeriod,
  platformTrialDaysFreeLabel,
  platformTrialDaysLeft,
  platformTrialProgressPercent,
} from '@/lib/platformTrial'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type PlatformTrialBarProps = {
  trialEndsAt: string | null
  accountCreatedAt: string | null
  embedded?: boolean
  style?: ViewStyle
}

/** Compact trial indicator — progress bar + “N days free” (matches web TrialBanner). */
export function PlatformTrialBar({
  trialEndsAt,
  accountCreatedAt,
  embedded = false,
  style,
}: PlatformTrialBarProps) {
  const daysLeft = useMemo(
    () => platformTrialDaysLeft(trialEndsAt, accountCreatedAt),
    [trialEndsAt, accountCreatedAt]
  )
  const inTrial = isWithinPlatformTrialPeriod(trialEndsAt, accountCreatedAt)

  if (daysLeft === null) return null

  const progress = platformTrialProgressPercent(daysLeft)
  const label = platformTrialDaysFreeLabel(daysLeft)
  const active = inTrial && daysLeft > 0

  return (
    <View style={[styles.wrap, embedded && styles.wrapEmbedded, style]}>
      <View style={styles.row}>
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              { width: `${active ? progress : 100}%` },
              !active && styles.fillEnded,
            ]}
          />
        </View>
        <Text style={styles.label}>
          {active ? (
            <>
              <Text style={styles.labelStrong}>{daysLeft}</Text> days Pro left
            </>
          ) : (
            label
          )}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    backgroundColor: color.ground,
    paddingVertical: space.rowY,
  },
  wrapEmbedded: {
    borderBottomWidth: 0,
    backgroundColor: 'transparent',
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
  },
  track: {
    flex: 1,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  fillEnded: {
    backgroundColor: color.lineOnGlass,
  },
  label: { ...typeScale.caption, flexShrink: 0 },
  labelStrong: { color: color.text, fontWeight: '600' },
})
