import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  title: string
  meta?: string
  leading?: ReactNode
  trailing?: ReactNode
  value?: string
  chevron?: boolean
  onPress?: () => void
  divider?: boolean
  accessibilityLabel?: string
  titleLines?: number
  metaLines?: number
  titleStyle?: StyleProp<TextStyle>
  leadingSize?: number
  onValuePress?: () => void
}

export function ListRow({
  title,
  meta,
  leading,
  trailing,
  value,
  chevron = false,
  onPress,
  divider = true,
  accessibilityLabel,
  titleLines = 1,
  metaLines = 2,
  titleStyle,
  leadingSize = size.avatar,
  onValuePress,
}: Props) {
  const content = (
    <>
      {leading ? (
        <View style={[styles.leading, { width: leadingSize, height: leadingSize }]}>{leading}</View>
      ) : null}
      <View style={styles.copy}>
        <Text style={[typeScale.rowTitle, titleStyle]} numberOfLines={titleLines || undefined}>
          {title}
        </Text>
        {meta ? (
          <Text style={typeScale.rowMeta} numberOfLines={metaLines || undefined}>
            {meta}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {value ? (
        onValuePress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={value}
            onPress={onValuePress}
            style={styles.valueHit}
          >
            <Text style={styles.value} numberOfLines={1}>
              {value}
            </Text>
          </Pressable>
        ) : (
          <Text style={styles.value} numberOfLines={1}>
            {value}
          </Text>
        )
      ) : null}
      {chevron ? (
        <ChevronRight size={16} color={color.textDisabled} strokeWidth={ICON_STROKE_LARGE} />
      ) : null}
    </>
  )

  if (!onPress) {
    return <View style={[styles.row, divider ? styles.divider : null]}>{content}</View>
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={[styles.row, divider ? styles.divider : null]}
    >
      {content}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.rowY,
    paddingVertical: space.rowY,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  leading: {
    width: size.avatar,
    height: size.avatar,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 3,
  },
  trailing: {
    flexShrink: 0,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  value: {
    ...typeScale.button,
    color: color.text,
    flexShrink: 0,
  },
  valueHit: {
    minHeight: size.touch,
    justifyContent: 'center',
    flexShrink: 0,
  },
})
