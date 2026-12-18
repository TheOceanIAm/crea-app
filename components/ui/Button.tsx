import { Platform, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native'
import { BlurView } from 'expo-blur'
import { blur, color, radius, size, space, type as typeScale } from '@/lib/theme'

type Variant = 'primary' | 'secondary' | 'destructive'

type Props = {
  label: string
  onPress: () => void
  variant?: Variant
  disabled?: boolean
  accessibilityLabel?: string
  style?: StyleProp<ViewStyle>
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  accessibilityLabel,
  style,
}: Props) {
  const textStyle =
    variant === 'primary' ? styles.primaryText : variant === 'destructive' ? styles.destructiveText : styles.secondaryText

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.hit, variant === 'primary' ? styles.primary : variant === 'secondary' ? styles.secondary : styles.destructive, disabled ? styles.disabled : null, style]}
    >
      {variant === 'secondary' ? (
        Platform.OS === 'ios' ? (
          <BlurView intensity={blur.control} tint="dark" style={StyleSheet.absoluteFill} />
        ) : (
          <BlurView
            intensity={blur.control}
            tint="dark"
            style={StyleSheet.absoluteFill}
            experimentalBlurMethod="dimezisBlurView"
          />
        )
      ) : null}
      <Text style={[textStyle, styles.label]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  hit: {
    minHeight: size.button,
    height: size.button,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  label: {
    paddingHorizontal: space.cardPad,
  },
  primary: {
    backgroundColor: color.accent,
  },
  secondary: {
    backgroundColor: color.glassFill,
  },
  destructive: {
    backgroundColor: 'transparent',
  },
  disabled: {
    opacity: 0.45,
  },
  primaryText: {
    ...typeScale.button,
    color: color.onAccent,
  },
  secondaryText: {
    ...typeScale.button,
    color: color.text,
  },
  destructiveText: {
    ...typeScale.button,
    color: color.warn,
  },
})
