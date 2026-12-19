import type { ReactNode } from 'react'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { color, heroRhythm, space, type as typeScale } from '@/lib/theme'

type HeroScale = 'hero' | 'heroLarge' | 'heroTime'

type Props = {
  kicker?: ReactNode
  hero?: string
  heroScale?: HeroScale
  /** Quiet line when there is no hero value yet, such as "No call time yet". */
  heroQuiet?: boolean
  heroLines?: number
  adjustsFontSizeToFit?: boolean
  minimumFontScale?: number
  supportValue?: string
  supportLabel?: string
  progress?: number
  progressTone?: 'accent' | 'good'
  progressLabel?: string
  aside?: ReactNode
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}

export function CardHero({
  kicker,
  hero,
  heroScale = 'hero',
  heroQuiet = false,
  heroLines,
  adjustsFontSizeToFit,
  minimumFontScale,
  supportValue,
  supportLabel,
  progress,
  progressTone,
  progressLabel,
  aside,
  children,
  style,
}: Props) {
  const hasKicker = kicker != null && kicker !== ''
  const hasHero = Boolean(hero)
  const hasSupport = Boolean(supportValue || supportLabel)
  const hasBody = hasHero || hasSupport || progress != null || aside != null || children != null
  return (
    <View style={style}>
      {typeof kicker === 'string' ? <Text style={typeScale.label}>{kicker}</Text> : hasKicker ? kicker : null}
      {hasBody ? (
        <View style={[styles.row, hasKicker && styles.afterKicker]}>
          <View style={styles.main}>
            {hasHero ? (
              <Text
                style={heroQuiet ? styles.quiet : typeScale[heroScale]}
                numberOfLines={heroLines ?? (adjustsFontSizeToFit ? 1 : undefined)}
                adjustsFontSizeToFit={adjustsFontSizeToFit}
                minimumFontScale={minimumFontScale}
              >
                {hero}
              </Text>
            ) : null}
            {hasSupport ? (
              <View style={[styles.support, hasHero && styles.afterHero]}>
                {supportValue ? <Text style={typeScale.rowTitle}>{supportValue}</Text> : null}
                {supportLabel ? <Text style={styles.supportLabel}>{supportLabel}</Text> : null}
              </View>
            ) : null}
            {children != null ? (
              <View style={hasSupport ? styles.afterChildren : hasHero ? styles.afterHero : null}>{children}</View>
            ) : null}
            {progress != null ? (
              <View style={hasSupport || children != null ? styles.beforeBar : hasHero ? styles.afterHero : null}>
                <ProgressBar progress={progress} tone={progressTone} accessibilityLabel={progressLabel} />
              </View>
            ) : null}
          </View>
          {aside}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.rowY,
  },
  main: {
    flex: 1,
    minWidth: 0,
  },
  afterKicker: {
    marginTop: heroRhythm.afterKicker,
  },
  afterHero: {
    marginTop: heroRhythm.afterValue,
  },
  afterChildren: {
    marginTop: space.gap,
  },
  beforeBar: {
    marginTop: heroRhythm.beforeBar,
  },
  support: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: heroRhythm.support,
  },
  supportLabel: {
    ...typeScale.rowMeta,
    flexShrink: 1,
  },
  quiet: {
    ...typeScale.rowTitle,
    color: color.textOnGlass,
  },
})
