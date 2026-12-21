import { Pressable, StyleSheet, Text } from 'react-native'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type Props = {
  label: string
  selected?: boolean
  solid?: boolean
  onPress?: () => void
  accessibilityLabel?: string
}

export function Chip({ label, selected = false, solid = false, onPress, accessibilityLabel }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      hitSlop={space.gap}
      style={[styles.chip, solid ? styles.solid : selected ? styles.selected : styles.idle]}
    >
      <Text style={solid ? styles.solidText : selected ? styles.selectedText : styles.idleText}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    minHeight: 34,
    height: 34,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  idle: {
    backgroundColor: color.fieldFill,
  },
  selected: {
    backgroundColor: color.selectedFill,
  },
  idleText: {
    ...typeScale.pillButton,
    fontWeight: '500',
    color: color.textOnGlass,
  },
  selectedText: {
    ...typeScale.pillButton,
    fontWeight: '500',
    color: color.text,
  },
  solid: {
    backgroundColor: color.text,
  },
  solidText: {
    ...typeScale.pillButton,
    fontWeight: '500',
    color: color.ground,
  },
})
