import { useId, useState, type ReactNode } from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, {
  Defs,
  Image as SvgImage,
  LinearGradient,
  Mask,
  Pattern,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg'
import { color } from '@/lib/theme'

const grain = require('@/assets/grain-256.png') as number

/** Glow band from the recipe on `glowScreens` in lib/theme.ts. */
const GLOW_BAND = 520
const GRAIN_TILE = 256
const GRAIN_OPACITY = 0.22

type Props = {
  glow?: boolean
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}

function svgRef(id: string): string {
  return `url(${String.fromCharCode(35)}${id})`
}

export function ScreenBackground({ glow = false, children, style }: Props) {
  return (
    <View style={[styles.root, style]}>
      {glow ? <BackgroundGlow /> : null}
      {children}
    </View>
  )
}

function BackgroundGlow() {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '')
  const glowA = `glowA${reactId}`
  const glowB = `glowB${reactId}`
  const grainId = `grain${reactId}`
  const fadeId = `fade${reactId}`
  const maskId = `mask${reactId}`
  const [width, setWidth] = useState(0)

  return (
    <View
      pointerEvents="none"
      style={styles.glow}
      onLayout={(event) => {
        const next = event.nativeEvent.layout.width
        setWidth((current) => (current === next ? current : next))
      }}
    >
      {width > 0 ? (
        <Svg width={width} height={GLOW_BAND}>
          <Defs>
            <RadialGradient
              id={glowA}
              cx={width * 0.08}
              cy={0}
              fx={width * 0.08}
              fy={0}
              rx={width * 1.2}
              ry={420}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0%" stopColor={color.accent} stopOpacity={0.3} />
              <Stop offset="64%" stopColor={color.accent} stopOpacity={0} />
            </RadialGradient>
            <RadialGradient
              id={glowB}
              cx={width}
              cy={250}
              fx={width}
              fy={250}
              rx={width * 0.8}
              ry={300}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0%" stopColor={color.accent} stopOpacity={0.14} />
              <Stop offset="70%" stopColor={color.accent} stopOpacity={0} />
            </RadialGradient>
            <Pattern
              id={grainId}
              width={GRAIN_TILE}
              height={GRAIN_TILE}
              patternUnits="userSpaceOnUse"
            >
              <SvgImage href={grain} width={GRAIN_TILE} height={GRAIN_TILE} />
            </Pattern>
            <LinearGradient
              id={fadeId}
              x1="0"
              y1="0"
              x2="0"
              y2={GLOW_BAND}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0%" stopColor={color.text} stopOpacity={1} />
              <Stop offset="50%" stopColor={color.text} stopOpacity={1} />
              <Stop offset="100%" stopColor={color.text} stopOpacity={0} />
            </LinearGradient>
            <Mask id={maskId}>
              <Rect width={width} height={GLOW_BAND} fill={svgRef(fadeId)} />
            </Mask>
          </Defs>
          <Rect width={width} height={GLOW_BAND} fill={svgRef(glowA)} />
          <Rect width={width} height={GLOW_BAND} fill={svgRef(glowB)} />
          <Rect
            width={width}
            height={GLOW_BAND}
            fill={svgRef(grainId)}
            opacity={GRAIN_OPACITY}
            mask={svgRef(maskId)}
          />
        </Svg>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: color.ground,
  },
  glow: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: GLOW_BAND,
  },
})
