import { Pressable, StyleSheet, View } from 'react-native'
import { color, radius, size } from '@/lib/theme'

type Props = {
  value: boolean
  onValueChange: (value: boolean) => void
  accessibilityLabel?: string
  disabled?: boolean
}

const TRACK_W = 46
const TRACK_H = 28
const THUMB = 22
const TRACK_PAD = 3

export function Switch({ value, onValueChange, accessibilityLabel, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={[styles.hit, disabled ? styles.disabled : null]}
    >
      <View style={[styles.track, value ? styles.on : styles.off]}>
        <View style={styles.thumb} />
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  hit: {
    minWidth: size.touch,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: radius.field,
    padding: TRACK_PAD,
    flexDirection: 'row',
    alignItems: 'center',
  },
  on: {
    backgroundColor: color.good,
    justifyContent: 'flex-end',
  },
  off: {
    backgroundColor: color.lineOnGlass,
    justifyContent: 'flex-start',
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.pill,
    backgroundColor: color.text,
  },
})
