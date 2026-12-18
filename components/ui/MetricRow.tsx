import { StyleSheet, Text, View } from 'react-native'
import { color, space, type as typeScale } from '@/lib/theme'

export type MetricItem = {
  value: string
  label: string
  flex?: number
}

type Props = {
  items: readonly MetricItem[]
  topline?: boolean
}

export function MetricRow({ items, topline = true }: Props) {
  return (
    <View style={[styles.row, topline ? styles.topline : null]}>
      {items.map((item, index) => {
        const last = index === items.length - 1
        return (
          <View
            key={`${item.label}-${index}`}
            style={[styles.cell, { flex: item.flex ?? 1 }, !last ? styles.divider : null, index > 0 ? styles.inset : null]}
          >
            <Text style={typeScale.metric} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {item.value}
            </Text>
            <Text style={styles.label} numberOfLines={1}>
              {item.label}
            </Text>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  topline: {
    borderTopWidth: 1,
    borderTopColor: color.lineOnGlass,
    paddingTop: space.section,
  },
  cell: {
    gap: space.gap / 2,
    paddingVertical: 2,
  },
  inset: {
    paddingLeft: space.rowY,
  },
  divider: {
    borderRightWidth: 1,
    borderRightColor: color.lineOnGlass,
  },
  label: {
    ...typeScale.caption,
    color: color.textOnGlass,
  },
})
