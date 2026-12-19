import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { color, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  label: string
  actionLabel?: string
  onAction?: () => void
  trailing?: ReactNode
}

export function SectionLabel({ label, actionLabel, onAction, trailing }: Props) {
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.label}>
        {label}
      </Text>
      {trailing ? (
        trailing
      ) : actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          hitSlop={space.gap}
          onPress={onAction}
          style={styles.actionHit}
        >
          <Text style={styles.action}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: size.touch / 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.sectionBreak,
    marginBottom: space.group,
    gap: space.group,
  },
  label: {
    ...typeScale.label,
    flex: 1,
  },
  actionHit: {
    minHeight: size.touch,
    justifyContent: 'center',
  },
  action: {
    ...typeScale.pillButton,
    color: color.accent,
  },
})
