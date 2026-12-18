import { StyleSheet, Text, View } from 'react-native'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type Tone = 'good' | 'accent' | 'warn' | 'pick' | 'neutral'

type Props = {
  label: string
  tone?: Tone
}

const dotColor: Record<Exclude<Tone, 'neutral'>, string> = {
  good: color.good,
  accent: color.accent,
  warn: color.warn,
  pick: color.pick,
}

export function StatusTag({ label, tone = 'neutral' }: Props) {
  return (
    <View style={styles.tag} accessibilityRole="text" accessibilityLabel={label}>
      {tone === 'neutral' ? null : <View style={[styles.dot, { backgroundColor: dotColor[tone] }]} />}
      <Text style={typeScale.tag}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    height: 26,
    paddingHorizontal: space.gap,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.lineOnGlass,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: radius.pill,
  },
})
