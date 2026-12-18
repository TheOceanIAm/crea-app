import type { ReactNode } from 'react'
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ModalProps,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, radius, space } from '@/lib/theme'

type Props = {
  visible: boolean
  onClose: () => void
  children: ReactNode
  animationType?: ModalProps['animationType']
}

/**
 * Centered form modal: backdrop tap dismisses keyboard + closes;
 * scrollable body so action buttons stay reachable with keyboard open.
 */
export function KeyboardFormModal({
  visible,
  onClose,
  children,
  animationType = 'fade',
}: Props) {
  const insets = useSafeAreaInsets()
  const dismiss = () => {
    Keyboard.dismiss()
    onClose()
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType={animationType}
      onRequestClose={dismiss}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFillObject}
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
          pointerEvents="box-none"
        >
          <View style={[styles.card, { paddingBottom: insets.bottom }]}>
            <View style={styles.sheetFill} pointerEvents="none" />
            <View style={styles.handle} />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              bounces={false}
              automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
              contentContainerStyle={styles.scrollContent}
            >
              {children}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  sheetWrap: {
    width: '100%',
    maxHeight: '88%',
  },
  card: {
    width: '100%',
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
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
    marginTop: space.group,
  },
  scrollContent: {
    paddingHorizontal: space.screenX,
    paddingBottom: space.section,
    flexGrow: 0,
  },
})
