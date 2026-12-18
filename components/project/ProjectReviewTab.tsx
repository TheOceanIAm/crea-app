import { useEffect, useMemo, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native'
import { Button } from '@/components/ui/Button'
import { GlassCard } from '@/components/ui/GlassCard'
import { Segmented } from '@/components/ui/Segmented'
import { supabase } from '@/lib/supabase'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'
import { detectReviewLinkKind, reviewLinkOpenLabel } from '@/lib/reviewLinkKind'
import { fetchWorkspaceMilestones, type WorkspaceMilestoneUi } from '@/lib/workspaceMilestones'

type Props = {
  projectId: string
  jobId?: string | null
  frameIoUrl: string | null
  picdropUrl: string | null
  canEdit: boolean
  onSaved: (next: { frame_io_url: string | null; picdrop_url: string | null }) => void
}

function openUrl(raw: string | null | undefined, canEdit: boolean, draft: string) {
  const u = (canEdit ? draft : raw)?.trim()
  if (!u) {
    Alert.alert('No link', canEdit ? 'Paste a URL above.' : 'Ask the client or lead to add a link.')
    return
  }
  const withProto = /^https?:\/\//i.test(u) ? u : `https://${u}`
  Linking.openURL(withProto).catch(() => {})
}

export function ProjectReviewTab({ projectId, jobId, frameIoUrl, picdropUrl, canEdit, onSaved }: Props) {
  const [frameDraft, setFrameDraft] = useState(frameIoUrl ?? '')
  const [picDraft, setPicDraft] = useState(picdropUrl ?? '')
  const [savingFrame, setSavingFrame] = useState(false)
  const [savingPic, setSavingPic] = useState(false)
  const [milestones, setMilestones] = useState<WorkspaceMilestoneUi[]>([])
  const [provider, setProvider] = useState<'frame' | 'pic'>('frame')

  useEffect(() => {
    setFrameDraft(frameIoUrl ?? '')
  }, [frameIoUrl])
  useEffect(() => {
    setPicDraft(picdropUrl ?? '')
  }, [picdropUrl])

  useEffect(() => {
    if (!jobId) {
      setMilestones([])
      return
    }
    let cancelled = false
    void fetchWorkspaceMilestones(supabase, jobId).then(({ rows }) => {
      if (!cancelled) setMilestones(rows)
    })
    return () => {
      cancelled = true
    }
  }, [jobId])

  const frameioMilestones = useMemo(
    () =>
      milestones.filter((m) => {
        const url = m.frameioUrl?.trim()
        if (!url) return false
        return detectReviewLinkKind(url) !== 'picdrop'
      }),
    [milestones]
  )
  const picdropMilestones = useMemo(
    () =>
      milestones.filter((m) => {
        const url = m.frameioUrl?.trim()
        if (!url) return false
        return detectReviewLinkKind(url) === 'picdrop'
      }),
    [milestones]
  )

  const saveFrame = async () => {
    setSavingFrame(true)
    const { error } = await supabase.rpc('project_update_frame_io_url', {
      p_project_id: projectId,
      p_url: frameDraft.trim(),
    })
    setSavingFrame(false)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    onSaved({ frame_io_url: frameDraft.trim() || null, picdrop_url: picdropUrl ?? null })
    void notifyExpoEvent({
      kind: 'workspace_activity',
      projectId,
      jobId: jobId ?? undefined,
      activity: 'review_link',
      detail: 'Frame.io link updated',
    })
    Alert.alert('Saved', 'Frame.io link updated for the crew.')
  }

  const savePic = async () => {
    setSavingPic(true)
    const { error } = await supabase.rpc('project_update_picdrop_url', {
      p_project_id: projectId,
      p_url: picDraft.trim(),
    })
    setSavingPic(false)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    onSaved({ frame_io_url: frameIoUrl ?? null, picdrop_url: picDraft.trim() || null })
    void notifyExpoEvent({
      kind: 'workspace_activity',
      projectId,
      jobId: jobId ?? undefined,
      activity: 'review_link',
      detail: 'PicDrop link updated',
    })
    Alert.alert('Saved', 'PicDrop link updated for the crew.')
  }

  const frame = provider === 'frame'
  const savedUrl = frame ? frameIoUrl : picdropUrl
  const draft = frame ? frameDraft : picDraft
  const milestoneRows = frame ? frameioMilestones : picdropMilestones
  const brand = frame ? 'Frame.io' : 'PicDrop'

  return (
    <View style={styles.wrap}>
      <Segmented
        options={[
          { value: 'frame', label: 'Frame.io' },
          { value: 'pic', label: 'PicDrop' },
        ]}
        value={provider}
        onChange={(value) => setProvider(value === 'pic' ? 'pic' : 'frame')}
      />
      <Text style={styles.lead}>
        Central place for review and delivery links. Company or lead can edit; everyone on the project can open them in
        the browser.
      </Text>
      {savedUrl?.trim() ? (
        <GlassCard>
          <Text style={styles.kicker}>{brand}</Text>
          <Text style={styles.hero} numberOfLines={2}>
            {savedUrl.trim()}
          </Text>
          <Button label={`Open ${brand}`} onPress={() => openUrl(savedUrl, canEdit, draft)} />
        </GlassCard>
      ) : null}
      {milestoneRows.length > 0 ? (
        <View>
          <Text style={styles.milestoneLabel}>{brand} links</Text>
          {milestoneRows.map((m) => (
            <TouchableOpacity key={m.id} style={styles.milestoneRow} onPress={() => openUrl(m.frameioUrl, false, '')}>
              <View style={styles.milestoneCopy}>
                <Text style={styles.milestoneTitle}>{m.title}</Text>
                <Text style={styles.milestoneOpen}>{reviewLinkOpenLabel(detectReviewLinkKind(m.frameioUrl))}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      {canEdit ? (
        <>
          <Text style={styles.label}>Review link</Text>
          <TextInput
            style={styles.input}
            placeholder={frame ? 'https://app.frame.io/' : 'https://'}
            placeholderTextColor={color.textMuted}
            value={draft}
            onChangeText={frame ? setFrameDraft : setPicDraft}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Button
            label={frame ? (savingFrame ? 'Saving…' : 'Save Frame.io link') : savingPic ? 'Saving…' : 'Save PicDrop link'}
            variant="secondary"
            onPress={frame ? saveFrame : savePic}
            disabled={frame ? savingFrame : savingPic}
          />
        </>
      ) : (
        <Text style={styles.readonly}>
          {savedUrl?.trim() ? 'A link is set. Open it above.' : `No ${brand} link yet. The client or lead can add one.`}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: 24, gap: space.section },
  lead: { ...typeScale.rowMeta },
  kicker: { ...typeScale.caption, color: color.textOnGlass },
  hero: { ...typeScale.hero },
  label: { ...typeScale.label },
  input: {
    ...typeScale.body,
    minHeight: size.field,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    color: color.text,
  },
  readonly: { ...typeScale.body, color: color.textOnGlass },
  milestoneLabel: { ...typeScale.label },
  milestoneRow: {
    minHeight: size.touch,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: color.line,
    paddingVertical: space.rowY,
  },
  milestoneCopy: { gap: 3 },
  milestoneTitle: { ...typeScale.rowTitle },
  milestoneOpen: { ...typeScale.rowMeta },
})
