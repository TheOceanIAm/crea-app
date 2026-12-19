import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type Props = {
  title?: string
  children: ReactNode
}

const DOT = 8

export function SafetyBlock({ title = 'Safety', children }: Props) {
  return (
    <View style={styles.block}>
      <View style={styles.titleRow}>
        <View style={styles.dot} />
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      </View>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  block: {
    borderRadius: radius.block,
    backgroundColor: color.warnFill,
    borderWidth: 1,
    borderColor: color.warnBorder,
    paddingTop: space.rowY,
    paddingHorizontal: space.section,
    paddingBottom: space.gap,
    overflow: 'hidden',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    marginBottom: 2,
  },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: radius.pill,
    backgroundColor: color.warn,
  },
  title: {
    ...typeScale.label,
    fontWeight: '600',
    color: color.warn,
  },
})
