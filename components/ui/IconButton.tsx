import type { ReactNode } from 'react'
import { Platform, Pressable, StyleSheet } from 'react-native'
import { BlurView } from 'expo-blur'
import { blur, color, radius, size } from '@/lib/theme'

type Props = {
  icon: ReactNode
  accessibilityLabel: string
  onPress: () => void
  disabled?: boolean
}

export function IconButton({ icon, accessibilityLabel, onPress, disabled = false }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.hit, disabled ? styles.disabled : null]}
    >
      {Platform.OS === 'ios' ? (
        <BlurView intensity={blur.control} tint="dark" style={StyleSheet.absoluteFill} />
      ) : (
        <BlurView
          intensity={blur.control}
          tint="dark"
          style={StyleSheet.absoluteFill}
          experimentalBlurMethod="dimezisBlurView"
        />
      )}
      {icon}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  hit: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: color.glassFill,
  },
  disabled: {
    opacity: 0.45,
  },
})
