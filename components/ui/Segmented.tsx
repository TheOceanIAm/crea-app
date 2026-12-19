import { Pressable, StyleSheet, Text, View } from 'react-native'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export type SegmentOption = {
  value: string
  label: string
}

type Props = {
  options: readonly SegmentOption[]
  value: string
  onChange: (value: string) => void
}

export function Segmented({ options, value, onChange }: Props) {
  return (
    <View style={styles.track}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            hitSlop={space.gap / 2}
            onPress={() => onChange(option.value)}
            style={[styles.item, selected ? styles.selected : null]}
          >
            <Text style={selected ? styles.selectedText : styles.idleText}>{option.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    padding: 3,
    borderRadius: radius.field,
    backgroundColor: color.segmentFill,
  },
  item: {
    flex: 1,
    minHeight: size.touch,
    borderRadius: radius.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selected: {
    backgroundColor: color.selectedFill,
  },
  selectedText: {
    ...typeScale.pillButton,
    color: color.text,
  },
  idleText: {
    ...typeScale.pillButton,
    fontWeight: '500',
    color: color.textOnGlass,
  },
})
