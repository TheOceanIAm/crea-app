import type { ReactNode } from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { BlurView } from 'expo-blur'
import { blur, color, glassCard, space } from '@/lib/theme'

type Props = {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}

export function GlassCard({ children, style }: Props) {
  return (
    <View style={[glassCard, styles.shell, style]}>
      {Platform.OS === 'ios' ? (
        <BlurView intensity={blur.card} tint="dark" style={StyleSheet.absoluteFill} />
      ) : (
        <BlurView
          intensity={blur.card}
          tint="dark"
          style={StyleSheet.absoluteFill}
          experimentalBlurMethod="dimezisBlurView"
        />
      )}
      <View pointerEvents="none" style={styles.highlight} />
      <View style={styles.content}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  shell: {
    padding: 0,
  },
  content: {
    padding: space.cardPad,
  },
  highlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: color.glassHighlight,
  },
})
