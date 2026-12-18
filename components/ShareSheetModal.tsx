import { useMemo } from 'react'
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  ScrollView,
  Alert,
  Platform,
  ActivityIndicator,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import {
  composeShareText,
  copyShareText,
  openLinkedInShare,
  openMailShare,
  openTwitterShare,
  openWhatsAppShare,
  shareNative,
} from '@/lib/creaShare'

export type ShareSheetModalProps = {
  visible: boolean
  onClose: () => void
  sheetTitle: string
  shareMessage: string
  shareUrl: string | null
  mailSubject: string
  /** Job story graphic (1080×1350, 4:5). Opens the system share sheet so it can be saved or posted. */
  storyImage?: {
    busy: boolean
    onPress: () => void
  }
}

export function ShareSheetModal({
  visible,
  onClose,
  sheetTitle,
  shareMessage,
  shareUrl,
  mailSubject,
  storyImage,
}: ShareSheetModalProps) {
  const insets = useSafeAreaInsets()
  const fullText = useMemo(
    () => composeShareText(shareMessage, shareUrl),
    [shareMessage, shareUrl]
  )
  const hasBaseUrl = Boolean(shareUrl)

  const onCopy = async () => {
    const toCopy = shareUrl?.trim() || fullText
    const ok = await copyShareText(toCopy)
    if (ok) Alert.alert('Copied', shareUrl?.trim() ? 'Link copied to clipboard.' : 'Text copied.')
    else Alert.alert('Copy failed', 'Could not copy to the clipboard.')
  }

  const row = (label: string, onPress: () => void, disabled?: boolean, accent?: boolean) => (
    <TouchableOpacity
      style={[styles.row, accent && styles.rowAccent, disabled && styles.rowDisabled]}
      onPress={() => {
        if (disabled) return
        onPress()
      }}
      activeOpacity={0.75}
    >
      <Text style={[styles.rowLabel, accent && styles.rowLabelAccent, disabled && styles.rowLabelDisabled]}>{label}</Text>
    </TouchableOpacity>
  )

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: space.section + insets.bottom }]} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetFill} pointerEvents="none" />
          <View style={styles.handle} />
          <Text style={styles.title}>{sheetTitle}</Text>
          {!hasBaseUrl ? (
            <Text style={styles.warn}>
              Set <Text style={styles.mono}>EXPO_PUBLIC_CREA_WEB_URL</Text> or{' '}
              <Text style={styles.mono}>EXPO_PUBLIC_CREA_SHARE_BASE_URL</Text> in .env so shared links open on the web.
              You can still copy text or use the system share sheet.
            </Text>
          ) : shareUrl ? (
            <Text style={styles.urlPreview} numberOfLines={2}>
              {shareUrl}
            </Text>
          ) : null}

          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {row('Share…', () => {
              void shareNative({ title: sheetTitle, message: fullText })
            }, false, true)}
            {row('Copy link', onCopy)}
            {storyImage ? (
              <TouchableOpacity
                style={[styles.row, storyImage.busy && styles.rowDisabled]}
                onPress={() => {
                  if (storyImage.busy) return
                  storyImage.onPress()
                }}
                activeOpacity={0.75}
              >
                <View style={styles.storyRow}>
                  {storyImage.busy ? <ActivityIndicator color={color.textOnGlass} size="small" /> : null}
                  <Text style={[styles.rowLabel, storyImage.busy && styles.rowLabelDisabled]}>Story image</Text>
                </View>
              </TouchableOpacity>
            ) : null}
            {row('LinkedIn', () => openLinkedInShare(shareUrl!), !shareUrl)}
            {row('X (Twitter)', () => openTwitterShare(fullText))}
            {row('WhatsApp', () => openWhatsAppShare(fullText))}
            {row('Mail', () => openMailShare(mailSubject, fullText))}
          </ScrollView>

          <Text style={styles.hint}>
            {storyImage
              ? 'The link is a short URL. Story image is a 1080×1350 graphic — save it from the share menu or post it to Instagram.'
              : 'For Instagram or AirDrop, use Share… and pick Instagram, Messages, or AirDrop from the system menu.'}
          </Text>

          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8}>
            <Text style={styles.closeBtnText}>Close</Text>
          </TouchableOpacity>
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
    maxHeight: '78%',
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
  warn: { ...typeScale.caption, color: color.warn, marginBottom: space.group },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  urlPreview: { ...typeScale.caption, marginBottom: space.group },
  scroll: { maxHeight: 320 },
  row: {
    paddingVertical: space.rowY,
    minHeight: size.touch,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  rowAccent: {
    backgroundColor: color.accent,
    borderRadius: radius.control,
    borderBottomWidth: 0,
    alignItems: 'center',
    marginBottom: space.gap,
    paddingHorizontal: space.rowY,
  },
  rowDisabled: { opacity: 0.35 },
  rowLabel: { ...typeScale.rowTitle, color: color.text },
  rowLabelAccent: { ...typeScale.button, color: color.onAccent },
  rowLabelDisabled: { color: color.textMuted },
  storyRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  hint: { ...typeScale.caption, marginTop: space.group, marginBottom: space.gap },
  closeBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: size.touch,
  },
  closeBtnText: { ...typeScale.button, color: color.text },
})
