import type { ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { BlurView } from 'expo-blur'
import { blur, color, radius, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  label: string
  onPress: () => void
  variant?: 'accent' | 'glass'
  icon?: ReactNode
  disabled?: boolean
  accessibilityLabel?: string
}

export function PillButton({
  label,
  onPress,
  variant = 'accent',
  icon,
  disabled = false,
  accessibilityLabel,
}: Props) {
  const accent = variant === 'accent'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.hit, accent ? styles.accent : styles.glass, disabled ? styles.disabled : null]}
    >
      {accent ? null : Platform.OS === 'ios' ? (
        <BlurView intensity={blur.control} tint="dark" style={StyleSheet.absoluteFill} />
      ) : (
        <BlurView
          intensity={blur.control}
          tint="dark"
          style={StyleSheet.absoluteFill}
          experimentalBlurMethod="dimezisBlurView"
        />
      )}
      <View style={styles.content}>
        {icon}
        <Text style={accent ? styles.accentText : styles.glassText}>{label}</Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  hit: {
    minHeight: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  content: {
    height: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    paddingHorizontal: space.cardPad,
  },
  accent: {
    backgroundColor: color.accent,
  },
  glass: {
    backgroundColor: color.glassFill,
  },
  disabled: {
    opacity: 0.45,
  },
  accentText: {
    ...typeScale.pillButton,
    color: color.onAccent,
  },
  glassText: {
    ...typeScale.pillButton,
    color: color.text,
  },
})
