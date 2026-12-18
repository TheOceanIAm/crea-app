import { useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, TextInput } from 'react-native'
import { Button } from '@/components/ui/Button'
import { color, radius, space, type as typeScale } from '@/lib/theme'

type Props = {
  /** Project summary (workspace summary); driven by parent state when editing. */
  briefContext: string | null
  /** Company / owner: show pencil and optional edit UI. */
  canEdit?: boolean
  onChangeBrief?: (text: string) => void
  onSaveBrief?: () => Promise<boolean>
  saving?: boolean
}

export function ProjectOverviewAbout({
  briefContext,
  canEdit,
  onChangeBrief,
  onSaveBrief,
  saving,
}: Props) {
  const [editing, setEditing] = useState(false)
  const displayLine =
    (briefContext ?? '').trim() || 'No description yet.'
  const showEditChrome = Boolean(canEdit && onChangeBrief && onSaveBrief)

  const toggleEdit = () => setEditing((v) => !v)

  const handleSave = async () => {
    if (!onSaveBrief) return
    const ok = await onSaveBrief()
    if (ok) setEditing(false)
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>About this project</Text>
        {showEditChrome ? (
          <TouchableOpacity
            onPress={toggleEdit}
            style={styles.editHit}
            accessibilityRole="button"
            accessibilityLabel={editing ? 'Close editing' : 'Edit project summary'}
          >
            <Text style={styles.editText}>{editing ? 'Close' : 'Edit'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {showEditChrome && editing ? (
        <>
          <TextInput
            style={styles.input}
            multiline
            placeholder="Same as job description when you posted…"
            placeholderTextColor={color.textDisabled}
            value={briefContext ?? ''}
            onChangeText={onChangeBrief}
            textAlignVertical="top"
          />
          <Button
            label={saving ? 'Saving…' : 'Save'}
            onPress={() => void handleSave()}
            disabled={saving}
          />
        </>
      ) : (
        <Text style={styles.body} selectable>
          {displayLine}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: space.gap },
  headerRow: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.rowY,
  },
  label: { ...typeScale.label, flex: 1 },
  editHit: { minHeight: 44, justifyContent: 'center' },
  editText: { ...typeScale.pillButton, color: color.text },
  body: { ...typeScale.body },
  input: {
    ...typeScale.body,
    minHeight: 140,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    padding: space.rowY,
    color: color.text,
  },
})
