import { useRef, useState, type ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export type DropdownOption = {
  value: string
  label: string
  dotColor?: string
}

type Props = {
  value: string
  options: readonly DropdownOption[]
  onChange: (value: string) => void
  disabled?: boolean
  accessibilityLabel: string
  /** Narrow triggers still open a menu wide enough to read the labels. */
  menuMinWidth?: number
  align?: 'start' | 'stretch'
  trigger: (state: { open: boolean }) => ReactNode
}

export function Dropdown({
  value,
  options,
  onChange,
  disabled = false,
  accessibilityLabel,
  menuMinWidth = 180,
  align = 'stretch',
  trigger,
}: Props) {
  const windowHeight = useWindowDimensions().height
  const tabBarInset = useFloatingTabBarBottomInset()
  const anchorRef = useRef<View>(null)
  const [open, setOpen] = useState(false)
  const [frame, setFrame] = useState({ x: 0, y: 0, width: 0, room: size.touch * 4 })

  const close = () => setOpen(false)

  return (
    <>
      <View
        ref={anchorRef}
        collapsable={false}
        style={align === 'start' ? styles.triggerStart : styles.triggerStretch}
      >
        <Pressable
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityState={{ expanded: open, disabled }}
          onPress={() => {
            if (disabled) return
            if (open) {
              close()
              return
            }
            anchorRef.current?.measureInWindow((x, y, width, height) => {
              const room = Math.max(
                size.touch,
                Math.floor(windowHeight - (y + height + space.gap) - tabBarInset - space.gap)
              )
              setFrame({
                x,
                y: y + height + space.gap,
                width: Math.max(width, menuMinWidth),
                room,
              })
              setOpen(true)
            })
          }}
        >
          {trigger({ open })}
        </Pressable>
      </View>
      <Modal visible={open} transparent animationType="none" onRequestClose={close}>
        <View style={styles.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close menu" />
          <View
            style={[
              styles.menu,
              {
                top: frame.y,
                left: frame.x,
                width: frame.width,
                height: Math.min(options.length * size.touch, frame.room),
              },
            ]}
          >
            <View style={styles.menuFill} pointerEvents="none" />
            <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled bounces={false}>
              {options.map((option) => {
                const selected = option.value === value
                return (
                  <Pressable
                    key={option.value}
                    style={[styles.row, selected && styles.rowOn]}
                    onPress={() => {
                      close()
                      onChange(option.value)
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    {option.dotColor ? <View style={[styles.dot, { backgroundColor: option.dotColor }]} /> : null}
                    <Text style={styles.rowText} numberOfLines={1}>
                      {option.label}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  triggerStart: { alignSelf: 'flex-start' },
  triggerStretch: { alignSelf: 'stretch' },
  overlay: { flex: 1 },
  menu: {
    position: 'absolute',
    backgroundColor: color.ground,
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.glassBorder,
    overflow: 'hidden',
    shadowColor: 'black',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: radius.control,
    elevation: 8,
  },
  menuFill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: color.segmentFill,
  },
  row: {
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  rowOn: { backgroundColor: color.selectedFill },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  rowText: { ...typeScale.rowTitle, flex: 1 },
})
