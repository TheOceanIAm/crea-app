import { StyleSheet, View } from 'react-native'
import { color, radius } from '@/lib/theme'

type Props = {
  progress: number
  tone?: 'accent' | 'good'
  accessibilityLabel?: string
}

const BAR = 4

export function ProgressBar({ progress, tone = 'accent', accessibilityLabel }: Props) {
  const amount = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0))
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(amount * 100) }}
      style={styles.track}
    >
      <View
        style={[
          styles.fill,
          tone === 'good' ? styles.good : styles.accent,
          { width: `${amount * 100}%` },
        ]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    height: BAR,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    overflow: 'hidden',
  },
  fill: {
    height: BAR,
    borderRadius: radius.pill,
  },
  accent: {
    backgroundColor: color.accent,
  },
  good: {
    backgroundColor: color.good,
  },
})
