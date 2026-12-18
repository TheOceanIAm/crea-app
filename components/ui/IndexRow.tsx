import { Pressable, StyleSheet, Text } from 'react-native'
import { color, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  title: string
  detail?: string
  onPress: () => void
  divider?: boolean
  disabled?: boolean
  accessibilityLabel?: string
}

export function IndexRow({
  title,
  detail,
  onPress,
  divider = true,
  disabled = false,
  accessibilityLabel,
}: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${title}, ${detail}` : title)}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.row, divider ? styles.divider : null]}
    >
      <Text style={[styles.title, disabled ? styles.titleDisabled : null]} numberOfLines={1}>
        {title}
      </Text>
      {detail ? (
        <Text style={styles.detail} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.rowY,
    paddingVertical: space.rowY,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  title: {
    ...typeScale.indexRow,
    flex: 1,
  },
  titleDisabled: {
    color: color.textDisabled,
  },
  detail: {
    ...typeScale.rowMeta,
    flexShrink: 0,
  },
})
