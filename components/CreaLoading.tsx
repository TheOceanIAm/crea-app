import { useEffect, useRef } from 'react'
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { color, radius, size, space } from '@/lib/theme'

/** Shared loading palette. Spinners and skeletons stay on the glass text colour. */
export const CREA_LOAD = {
  black: color.ground,
  yellow: color.textOnGlass,
  card: color.fieldFill,
  bone: color.fieldFill,
  boneHi: color.avatarFill,
  accent: color.textOnGlass,
  accentSoft: color.fieldFill,
} as const

const SHIMMER_MS = 1100

/** Placeholder block with a soft pulse (native driver, no extra deps). */
export function CreaShimmerBox({ style }: { style?: StyleProp<ViewStyle> }) {
  const pulse = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: SHIMMER_MS,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: SHIMMER_MS,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    )
    loop.start()
    return () => loop.stop()
  }, [pulse])

  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 1],
  })

  return (
    <View style={[styles.shimmerShell, style]}>
      <View style={styles.shimmerBase} />
      <Animated.View style={[styles.shimmerGlow, { opacity }]} />
    </View>
  )
}

/** Compact branded spinner — same footprint as a large ActivityIndicator. */
export function CreaInlineLoader({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const d0 = useRef(new Animated.Value(0.35)).current
  const d1 = useRef(new Animated.Value(0.35)).current
  const d2 = useRef(new Animated.Value(0.35)).current
  const dotSize = size === 'sm' ? 5 : 6
  const gap = size === 'sm' ? 5 : 6

  useEffect(() => {
    const dots = [d0, d1, d2]
    const loops = dots.map((dot, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 140),
          Animated.timing(dot, {
            toValue: 1,
            duration: 360,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(dot, {
            toValue: 0.35,
            duration: 360,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
        ])
      )
    )
    loops.forEach((l) => l.start())
    return () => loops.forEach((l) => l.stop())
  }, [d0, d1, d2])

  return (
    <View
      style={[styles.inlineRow, { gap }]}
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
    >
      {[d0, d1, d2].map((opacity, i) => (
        <Animated.View
          key={i}
          style={{
            width: dotSize,
            height: dotSize,
            borderRadius: dotSize / 2,
            backgroundColor: color.textOnGlass,
            opacity,
          }}
        />
      ))}
    </View>
  )
}

/** Feed tab — mirrors pinboard post cards, not generic list rows. */
export function CreaFeedPostSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View style={styles.feedShell} accessibilityLabel="Loading feed">
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.feedCard}>
          <CreaShimmerBox style={styles.feedAvatar} />
          <View style={styles.feedCol}>
            <CreaShimmerBox style={styles.lineMeta} />
            <CreaShimmerBox style={styles.lineTitle} />
            <CreaShimmerBox style={styles.lineBody} />
            <CreaShimmerBox style={styles.lineBodyShort} />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Profile tab initial load — header + menu chips, no full-screen spinner. */
export function CreaProfileTabSkeleton() {
  return (
    <View style={styles.profileShell} accessibilityLabel="Loading profile">
      <View style={styles.profileHeader}>
        <CreaShimmerBox style={styles.profileBrand} />
        <CreaShimmerBox style={styles.profileIcon} />
      </View>
      <View style={styles.profileMenu}>
        {[0, 1, 2, 3].map((i) => (
          <CreaShimmerBox key={i} style={styles.profileChip} />
        ))}
      </View>
      <View style={styles.profileCard}>
        <CreaShimmerBox style={styles.lineLg} />
        <CreaShimmerBox style={[styles.lineSm, { marginTop: space.gap }]} />
        <CreaShimmerBox style={[styles.lineMd, { marginTop: space.gap }]} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  shimmerShell: {
    borderRadius: radius.tile,
    overflow: 'hidden',
    backgroundColor: CREA_LOAD.bone,
  },
  shimmerBase: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: CREA_LOAD.bone,
  },
  shimmerGlow: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: CREA_LOAD.accentSoft,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedShell: { gap: space.group },
  feedCard: {
    flexDirection: 'row',
    gap: space.group,
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  feedAvatar: { width: size.touch, height: size.touch, borderRadius: radius.pill },
  feedCol: { flex: 1, gap: space.gap },
  lineMeta: { height: 10, width: '42%', borderRadius: radius.pill },
  lineTitle: { height: 12, width: '58%', borderRadius: radius.pill },
  lineBody: { height: 14, width: '92%', borderRadius: radius.pill },
  lineBodyShort: { height: 14, width: '70%', borderRadius: radius.pill },
  profileShell: { flex: 1, backgroundColor: CREA_LOAD.black, paddingHorizontal: space.screenX, paddingTop: space.gap },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.section,
  },
  profileBrand: { height: 22, width: 72, borderRadius: radius.pill },
  profileIcon: { width: 28, height: 28, borderRadius: radius.pill },
  profileMenu: { flexDirection: 'row', gap: space.gap, marginBottom: space.section },
  profileChip: { height: 34, width: 88, borderRadius: radius.pill },
  profileCard: { gap: space.gap, paddingVertical: space.rowY },
  lineLg: { height: 16, width: '48%', borderRadius: radius.pill },
  lineSm: { height: 12, width: '80%', borderRadius: radius.pill },
  lineMd: { height: 12, width: '55%', borderRadius: radius.pill },
})
