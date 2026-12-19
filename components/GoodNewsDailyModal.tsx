import { Modal, View, Text, Pressable, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Button } from '@/components/ui/Button'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type Props = {
  visible: boolean
  body: string
  source?: string
  onDismiss: () => void
}

export function GoodNewsDailyModal({ visible, body, source, onDismiss }: Props) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        <Pressable
          style={[styles.sheet, { paddingBottom: space.section + insets.bottom }]}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.sheetFill} pointerEvents="none" />
          <View style={styles.handle} />
          <Text style={styles.title}>Good news of the day</Text>
          <Text style={styles.body}>{body}</Text>
          {source ? <Text style={styles.source}>{source}</Text> : null}
          <Button label="Nice" onPress={onDismiss} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingTop: space.group,
    paddingHorizontal: space.screenX,
    overflow: 'hidden',
  },
  sheetFill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: color.fieldFill,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    marginBottom: space.section,
  },
  title: { ...typeScale.subScreenTitle, marginBottom: space.group },
  body: { ...typeScale.body, marginBottom: space.section },
  source: { ...typeScale.caption, marginBottom: space.section },
})
