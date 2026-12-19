import { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { X } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { sendAvailabilityProjectInvite } from '@/lib/sendAvailabilityProjectInvite'

type InviteTarget = { id: string; title: string; kind: 'project' | 'job' }

type Props = {
  visible: boolean
  onClose: () => void
  companyUserId: string
  freelancerId: string
  freelancerName: string
  selectedIso: string | null
  onInviteSent: (conversationId: string) => void
}

export function InviteFreelancerDateModal({
  visible,
  onClose,
  companyUserId,
  freelancerId,
  freelancerName,
  selectedIso,
  onInviteSent,
}: Props) {
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [targets, setTargets] = useState<InviteTarget[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const dateLabel =
    selectedIso != null
      ? new Date(`${selectedIso}T12:00:00`).toLocaleDateString(undefined, {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
        })
      : ''

  const loadTargets = useCallback(async () => {
    setLoadError(null)
    setLoading(true)
    const [{ data: projectRows, error: projectErr }, { data: jobRows, error: jobsErr }] = await Promise.all([
      supabase
        .from('projects')
        .select('id, title')
        .eq('company_id', companyUserId)
        .eq('freelancer_id', freelancerId)
        .order('updated_at', { ascending: false }),
      supabase
        .from('jobs')
        .select('id, title')
        .eq('company_id', companyUserId)
        .order('created_at', { ascending: false }),
    ])

    if (projectErr) setLoadError(projectErr.message)
    if (jobsErr && !projectErr) setLoadError(jobsErr.message)

    const mappedProjects: InviteTarget[] = (projectRows ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title ?? '').trim() || 'Untitled project',
      kind: 'project',
    }))
    const mappedJobs: InviteTarget[] = (jobRows ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title ?? '').trim() || 'Untitled job',
      kind: 'job',
    }))
    setTargets([...mappedProjects, ...mappedJobs])
    setLoading(false)
  }, [companyUserId, freelancerId])

  useEffect(() => {
    if (!visible || !selectedIso) return
    void loadTargets()
  }, [visible, selectedIso, loadTargets])

  useEffect(() => {
    if (!visible) return
  }, [visible])

  const pickTarget = async (p: InviteTarget) => {
    if (!selectedIso || sending) return
    setSending(true)
    const openDeepLink = p.kind === 'job' ? `crea://jobs/${p.id}` : `crea://project/${p.id}`
    const r = await sendAvailabilityProjectInvite({
      freelancerId,
      projectId: p.id,
      projectTitle: p.title,
      openDeepLink,
      isoStartDate: selectedIso,
      isoEndDate: selectedIso,
    })
    setSending(false)
    if (r.ok) {
      onInviteSent(r.conversationId)
      onClose()
    } else {
      setLoadError('error' in r ? r.error : 'Could not send invite')
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.sheetFill} pointerEvents="none" />
          <View style={styles.handle} />
          <View style={styles.header}>
          <Text style={styles.title}>Invite to project</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <X size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
          </View>
          <Text style={styles.sub}>
            {freelancerName.trim() || 'Freelancer'} — {dateLabel}
          </Text>
          <Text style={styles.hint}>We’ll send a message with this date.</Text>

          {loading ? (
            <View style={styles.centerPad}>
              <ActivityIndicator color={color.textOnGlass} />
            </View>
          ) : (
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {targets.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No project found on your company account yet. Create one first, then invite this freelancer here.
                  </Text>
                </View>
              ) : (
                targets.map((p) => (
                  <TouchableOpacity
                    key={`${p.kind}:${p.id}`}
                    style={styles.row}
                    onPress={() => void pickTarget(p)}
                    disabled={sending}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.rowTitle} numberOfLines={2}>
                      {p.kind === 'job' ? 'Project (Job Pool)' : 'Project'} · {p.title}
                    </Text>
                    <Text style={styles.rowChev}>→</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          )}
          {loadError ? <Text style={styles.err}>{loadError}</Text> : null}
          {sending ? (
            <View style={styles.sendingRow}>
              <ActivityIndicator color={color.textOnGlass} size="small" />
              <Text style={styles.sendingText}>Sending…</Text>
            </View>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingHorizontal: space.screenX,
    paddingTop: space.group,
    paddingBottom: space.section,
    maxHeight: '78%',
    overflow: 'hidden',
  },
  sheetFill: { ...StyleSheet.absoluteFillObject, backgroundColor: color.fieldFill },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    marginBottom: space.section,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.gap },
  title: typeScale.subScreenTitle,
  sub: typeScale.rowTitle,
  hint: { ...typeScale.caption, marginBottom: space.rowY },
  centerPad: { paddingVertical: space.section, alignItems: 'center' },
  list: { maxHeight: 320 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.rowY,
    paddingHorizontal: space.rowY,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    marginBottom: space.gap,
    minHeight: size.touch,
  },
  rowTitle: { ...typeScale.rowTitle, flex: 1, marginRight: space.rowY },
  rowChev: { ...typeScale.rowTitle, color: color.textMuted },
  emptyBox: { paddingVertical: space.gap },
  emptyText: { ...typeScale.rowMeta, marginBottom: space.section },
  err: { ...typeScale.caption, color: color.warn, marginTop: space.gap },
  sendingRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, marginTop: space.rowY },
  sendingText: typeScale.rowMeta,
})
