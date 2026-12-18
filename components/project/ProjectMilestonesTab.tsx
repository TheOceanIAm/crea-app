import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  Alert,
  Platform,
  Linking,
  Modal,
  KeyboardAvoidingView,
} from 'react-native'
import { useFocusEffect } from 'expo-router'
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker'
import { Check, Plus, Trash2, CalendarClock, ChevronDown, Pencil, ListFilter } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'
import { ICON_STROKE } from '@/lib/iconTheme'
import { GlassCard } from '@/components/ui/GlassCard'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { StatusTag } from '@/components/ui/StatusTag'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { formatMilestoneSchedule, isoFromDateAndTime, splitIsoToDateAndTime } from '@/lib/milestoneSchedule'
import {
  deleteWorkspaceMilestone,
  fetchWorkspaceMilestones,
  insertWorkspaceMilestone,
  MILESTONE_PRIORITY_CONFIG,
  MILESTONE_STATUS_CONFIG,
  setWorkspaceMilestoneCompleted,
  setWorkspaceMilestoneDeliverableDone,
  setWorkspaceMilestonePriority,
  setWorkspaceMilestoneStatus,
  updateWorkspaceMilestone,
  mergeWorkspaceMilestoneDeliverableDone,
  type WorkspaceMilestonePriority,
  type WorkspaceMilestoneStatus,
  type WorkspaceMilestoneUi,
} from '@/lib/workspaceMilestones'
import { OfflinePackBanner } from '@/components/project/OfflinePackBanner'
import {
  detectReviewLinkKind,
  reviewLinkOpenLabel,
  type ReviewLinkKind,
} from '@/lib/reviewLinkKind'
import {
  OFFLINE_READ_ONLY_MESSAGE,
  OFFLINE_READ_ONLY_TITLE,
  isOfflineFetchError,
  readOfflinePack,
  resolveOfflineRead,
  subscribeOfflinePack,
} from '@/lib/offlinePack'

type Props = {
  projectId: string
  jobId: string | null
  onCountsChanged?: () => void
  /** Company account (owner or active team seat): add, edit, reorder, and remove. */
  canManage: boolean
}

const PRIORITIES: WorkspaceMilestonePriority[] = ['p1', 'p2', 'p3']

function priorityColor(priority: WorkspaceMilestonePriority) {
  if (priority === 'p1') return color.warn
  if (priority === 'p2') return color.priorityMid
  return color.good
}

const STATUSES: WorkspaceMilestoneStatus[] = ['pending', 'in_progress', 'completed']

function defaultScheduleDate(): Date {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  d.setHours(d.getHours() + 1)
  return d
}

function openReviewUrl(raw: string) {
  const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  Linking.openURL(withProto).catch(() => {
    Alert.alert('Could not open link', withProto)
  })
}

const REVIEW_CHIP_COLORS: Record<ReviewLinkKind, { border: string; background: string; text: string }> = {
  frameio: { border: color.pick, background: color.glassFill, text: color.pick },
  picdrop: { border: color.lineOnGlass, background: color.glassFill, text: color.text },
  other: { border: color.line, background: color.fieldFill, text: color.textOnGlass },
}

function reviewKindHint(kind: ReviewLinkKind): string {
  switch (kind) {
    case 'picdrop':
      return 'PicDrop — shown in white/gray'
    case 'frameio':
      return 'Frame.io — shown in purple'
    default:
      return 'Other link — shown as Review'
  }
}

export function ProjectMilestonesTab({ projectId, jobId, onCountsChanged, canManage }: Props) {
  const [rows, setRows] = useState<WorkspaceMilestoneUi[]>([])
  const [loading, setLoading] = useState(true)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newPriority, setNewPriority] = useState<WorkspaceMilestonePriority>('p3')
  const [newDeliverable, setNewDeliverable] = useState('')
  const [newDeliverables, setNewDeliverables] = useState<string[]>([])
  const [newFrameioUrl, setNewFrameioUrl] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [priorityFilter, setPriorityFilter] = useState<'all' | WorkspaceMilestonePriority>('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [scheduleEnabled, setScheduleEnabled] = useState(false)
  const [scheduleDate, setScheduleDate] = useState(() => defaultScheduleDate())
  const [scheduleTime, setScheduleTime] = useState(() => defaultScheduleDate())
  const [pickerMode, setPickerMode] = useState<'date' | 'time' | null>(null)
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editPriority, setEditPriority] = useState<WorkspaceMilestonePriority>('p3')
  const [editDeliverable, setEditDeliverable] = useState('')
  const [editDeliverables, setEditDeliverables] = useState<string[]>([])
  const [editFrameioUrl, setEditFrameioUrl] = useState('')
  const [editScheduleEnabled, setEditScheduleEnabled] = useState(false)
  const [editScheduleDate, setEditScheduleDate] = useState(() => defaultScheduleDate())
  const [editScheduleTime, setEditScheduleTime] = useState(() => defaultScheduleDate())
  const [editPickerMode, setEditPickerMode] = useState<'date' | 'time' | null>(null)
  const [usingOfflinePack, setUsingOfflinePack] = useState(false)
  const [packDownloadedAt, setPackDownloadedAt] = useState<string | null>(null)

  const load = useCallback(async () => {
    const offline = await resolveOfflineRead(projectId)
    if (offline) {
      setRows(offline.pack.milestones)
      setUsingOfflinePack(true)
      setPackDownloadedAt(offline.pack.downloadedAt)
      setLoading(false)
      return
    }
    if (!jobId) {
      setRows([])
      setUsingOfflinePack(false)
      setPackDownloadedAt(null)
      setLoading(false)
      return
    }
    const { rows: next, error } = await fetchWorkspaceMilestones(supabase, jobId)
    if (error) {
      if (isOfflineFetchError({ message: error })) {
        const pack = await readOfflinePack(projectId)
        if (pack) {
          setRows(pack.milestones)
          setUsingOfflinePack(true)
          setPackDownloadedAt(pack.downloadedAt)
          setLoading(false)
          return
        }
      }
      Alert.alert('Milestones', error)
      setRows([])
    } else {
      setRows(next)
      setUsingOfflinePack(false)
      setPackDownloadedAt(null)
    }
    setLoading(false)
  }, [jobId, projectId])

  useEffect(() => {
    setLoading(true)
    void load()
  }, [load])

  useEffect(() => {
    return subscribeOfflinePack((id) => {
      if (id !== projectId) return
      setLoading(true)
      void load()
    })
  }, [projectId, load])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load])
  )

  useEffect(() => {
    if (!jobId || usingOfflinePack) return
    const channel = supabase
      .channel(`workspace-milestones-${jobId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'milestones', filter: `job_id=eq.${jobId}` },
        () => {
          void load()
          onCountsChanged?.()
        }
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [jobId, load, onCountsChanged, usingOfflinePack])

  const onPickerChange = (event: DateTimePickerEvent, value?: Date) => {
    if (event.type === 'dismissed') {
      setPickerMode(null)
      return
    }
    if (!value) return
    if (pickerMode === 'date') setScheduleDate(value)
    if (pickerMode === 'time') setScheduleTime(value)
    if (Platform.OS === 'android') setPickerMode(null)
  }

  const onEditPickerChange = (event: DateTimePickerEvent, value?: Date) => {
    if (event.type === 'dismissed') {
      setEditPickerMode(null)
      return
    }
    if (!value) return
    if (editPickerMode === 'date') setEditScheduleDate(value)
    if (editPickerMode === 'time') setEditScheduleTime(value)
    if (Platform.OS === 'android') setEditPickerMode(null)
  }

  const scheduledIso = scheduleEnabled ? isoFromDateAndTime(scheduleDate, scheduleTime) : null

  const addDeliverable = () => {
    const next = newDeliverable.trim()
    if (!next) return
    setNewDeliverables((prev) => [...prev, next])
    setNewDeliverable('')
  }

  const add = async () => {
    const t = newTitle.trim()
    if (!t || busy || !jobId) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    setBusy(true)
    const nextOrder = rows.length ? Math.max(...rows.map((r) => r.sortOrder)) + 1 : 0
    const { row, error } = await insertWorkspaceMilestone(supabase, {
      jobId,
      title: t,
      position: nextOrder,
      scheduledAt: scheduledIso,
      priority: newPriority,
      description: newDescription,
      deliverables: newDeliverables,
      frameioUrl: newFrameioUrl,
    })
    setBusy(false)
    if (error || !row) {
      Alert.alert('Could not add', error ?? 'Unknown error')
      return
    }
    setNewTitle('')
    setNewDescription('')
    setNewPriority('p3')
    setNewDeliverable('')
    setNewDeliverables([])
    setNewFrameioUrl('')
    setAddOpen(false)
    setPickerMode(null)
    setScheduleEnabled(false)
    setScheduleDate(defaultScheduleDate())
    setScheduleTime(defaultScheduleDate())
    setRows((prev) => [...prev, row])
    setExpandedId(row.id)
    onCountsChanged?.()
    void notifyExpoEvent({
      kind: 'workspace_activity',
      jobId,
      projectId,
      activity: 'milestone',
      detail: t,
    })
  }

  const startEdit = (m: WorkspaceMilestoneUi) => {
    setEditingId(m.id)
    setExpandedId(m.id)
    setEditTitle(m.title)
    setEditDescription(m.description)
    setEditPriority(m.priority)
    setEditDeliverable('')
    setEditDeliverables([...m.deliverables])
    setEditFrameioUrl(m.frameioUrl ?? '')
    const split = splitIsoToDateAndTime(m.scheduledAt)
    setEditScheduleEnabled(Boolean(split))
    if (split) {
      setEditScheduleDate(split.date)
      setEditScheduleTime(split.time)
    } else {
      setEditScheduleDate(defaultScheduleDate())
      setEditScheduleTime(defaultScheduleDate())
    }
  }

  const saveEdit = async (m: WorkspaceMilestoneUi) => {
    const t = editTitle.trim()
    if (!t || busy) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    setBusy(true)
    const scheduledAt = editScheduleEnabled ? isoFromDateAndTime(editScheduleDate, editScheduleTime) : null
    const { row, error } = await updateWorkspaceMilestone(supabase, m.id, {
      title: t,
      description: editDescription,
      scheduledAt,
      priority: editPriority,
      deliverables: editDeliverables,
      deliverablesDone: mergeWorkspaceMilestoneDeliverableDone(
        m.deliverables,
        m.deliverablesDone,
        editDeliverables
      ),
      frameioUrl: editFrameioUrl,
    })
    setBusy(false)
    if (error || !row) {
      Alert.alert('Could not save', error ?? 'Unknown error')
      return
    }
    setRows((prev) => prev.map((r) => (r.id === m.id ? row : r)))
    setEditingId(null)
    onCountsChanged?.()
    if (jobId) {
      void notifyExpoEvent({
        kind: 'workspace_activity',
        jobId,
        projectId,
        activity: 'milestone',
        detail: t,
      })
    }
  }

  const canCheck = !usingOfflinePack

  const toggle = async (m: WorkspaceMilestoneUi) => {
    if (!canCheck) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    const nextCompleted = !m.completed
    const { error } = await setWorkspaceMilestoneCompleted(supabase, m.id, nextCompleted, {
      deliverablesDone: m.deliverablesDone,
    })
    if (error) {
      Alert.alert('Update failed', error)
      return
    }
    setRows((prev) =>
      prev.map((r) =>
        r.id === m.id
          ? {
              ...r,
              completed: nextCompleted,
              status: nextCompleted ? 'completed' : 'pending',
              deliverablesDone: nextCompleted ? r.deliverables.map(() => true) : r.deliverablesDone,
            }
          : r
      )
    )
    onCountsChanged?.()
  }

  const toggleDeliverable = async (m: WorkspaceMilestoneUi, index: number) => {
    if (!canCheck) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    if (index < 0 || index >= m.deliverables.length) return
    const deliverablesDone = m.deliverables.map((_, i) =>
      i === index ? !m.deliverablesDone[i] : m.deliverablesDone[i] === true
    )
    const { error } = await setWorkspaceMilestoneDeliverableDone(supabase, m.id, deliverablesDone)
    if (error) {
      Alert.alert('Update failed', error)
      return
    }
    setRows((prev) => prev.map((r) => (r.id === m.id ? { ...r, deliverablesDone } : r)))
  }

  const setPriority = async (m: WorkspaceMilestoneUi, priority: WorkspaceMilestonePriority) => {
    if (!canManage || m.priority === priority) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    const { error } = await setWorkspaceMilestonePriority(supabase, m.id, priority)
    if (error) {
      Alert.alert('Update failed', error)
      return
    }
    setRows((prev) => prev.map((r) => (r.id === m.id ? { ...r, priority } : r)))
  }

  const setStatus = async (m: WorkspaceMilestoneUi, status: WorkspaceMilestoneStatus) => {
    if ((!canManage && !canCheck) || m.status === status) return
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    const { error } = await setWorkspaceMilestoneStatus(
      supabase,
      m.id,
      status,
      status === 'completed' ? { deliverablesDone: m.deliverablesDone } : undefined
    )
    if (error) {
      Alert.alert('Update failed', error)
      return
    }
    setRows((prev) =>
      prev.map((r) =>
        r.id === m.id
          ? {
              ...r,
              status,
              completed: status === 'completed',
              deliverablesDone: status === 'completed' ? r.deliverables.map(() => true) : r.deliverablesDone,
            }
          : r
      )
    )
    onCountsChanged?.()
  }

  const remove = (m: WorkspaceMilestoneUi) => {
    if (usingOfflinePack) {
      Alert.alert(OFFLINE_READ_ONLY_TITLE, OFFLINE_READ_ONLY_MESSAGE)
      return
    }
    Alert.alert('Remove milestone', m.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const { error } = await deleteWorkspaceMilestone(supabase, m.id)
          if (error) {
            Alert.alert('Delete failed', error)
            return
          }
          setRows((prev) => prev.filter((r) => r.id !== m.id))
          setExpandedId((id) => (id === m.id ? null : id))
          onCountsChanged?.()
        },
      },
    ])
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.text} />
      </View>
    )
  }

  if (!jobId && !usingOfflinePack) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>This project is not linked to a job workspace yet.</Text>
      </View>
    )
  }

  const visibleRows =
    priorityFilter === 'all' ? rows : rows.filter((row) => row.priority === priorityFilter)

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {usingOfflinePack ? <OfflinePackBanner downloadedAt={packDownloadedAt} /> : null}
      {rows.length > 0 ? (
        <GlassCard>
          <Text style={styles.heroKicker}>
            {rows.find((row) => !row.completed)
              ? `Next up · ${rows.find((row) => !row.completed)?.title}`
              : 'Milestones'}
          </Text>
          <Text style={styles.heroWhen}>
            {formatMilestoneSchedule(rows.find((row) => !row.completed)?.scheduledAt ?? null) ||
              `${rows.filter((row) => row.completed).length} of ${rows.length}`}
          </Text>
          <Text style={styles.heroMeta}>
            <Text style={styles.title}>{rows.filter((row) => row.completed).length} of {rows.length}</Text>
            {' done'}
          </Text>
          <ProgressBar
            progress={rows.filter((row) => row.completed).length / rows.length}
            accessibilityLabel={`${rows.filter((row) => row.completed).length} of ${rows.length} milestones done`}
          />
        </GlassCard>
      ) : null}
      <Text style={styles.hint}>
        {canManage
          ? 'Crew can check items off; only the company can add or change milestones.'
          : 'Only the company can add or edit milestones.'}
      </Text>

      <View style={styles.toolbar}>
        <View>
          <TouchableOpacity
            style={styles.filterBtn}
            onPress={() => setFilterOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityLabel="Filter by priority"
          >
            <ListFilter
              size={20}
              color={priorityFilter === 'all' ? color.text : priorityColor(priorityFilter)}
              strokeWidth={ICON_STROKE}
            />
          </TouchableOpacity>
        </View>
        {canManage && !usingOfflinePack ? (
          <TouchableOpacity
            style={[styles.addBtnWide, styles.addBtnFlex]}
            onPress={() => {
              setFilterOpen(false)
              setAddOpen(true)
            }}
          >
            <Plus size={18} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.addBtnWideText}>Add milestone</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {filterOpen ? (
        <View style={styles.filterMenu}>
          {(['all', ...PRIORITIES] as const).map((p) => {
            const active = priorityFilter === p
            return (
              <TouchableOpacity
                key={p}
                style={[styles.filterItem, active && styles.filterItemOn]}
                onPress={() => {
                  setPriorityFilter(p)
                  setFilterOpen(false)
                }}
              >
                {p === 'all' ? null : (
                  <View style={[styles.priorityDot, { backgroundColor: priorityColor(p) }]} />
                )}
                <Text style={[styles.filterItemText, active && styles.filterItemTextOn]}>
                  {p === 'all' ? 'All' : MILESTONE_PRIORITY_CONFIG[p].short}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      ) : null}

      <Modal
        visible={addOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPickerMode(null)
          setAddOpen(false)
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              setPickerMode(null)
              setAddOpen(false)
            }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
          <View style={styles.modalCard}>
            <View style={styles.sheetFill} pointerEvents="none" />
            <View style={styles.handle} />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalContent}
            >
              <Text style={styles.modalTitle}>Add milestone</Text>
              <TextInput
                style={styles.input}
                placeholder="Milestone title (e.g. Rough cut delivery)"
                placeholderTextColor={color.textDisabled}
                value={newTitle}
                onChangeText={setNewTitle}
              />
              <Text style={styles.priorityLabel}>What needs to happen</Text>
              <TextInput
                style={[styles.input, styles.inputMultiline]}
                placeholder="What needs to happen..."
                placeholderTextColor={color.textDisabled}
                value={newDescription}
                onChangeText={setNewDescription}
                multiline
              />
              <Text style={styles.priorityLabel}>Priority</Text>
              <View style={styles.priorityRow}>
                {PRIORITIES.map((p) => {
                  const cfg = MILESTONE_PRIORITY_CONFIG[p]
                  const active = newPriority === p
                  return (
                    <TouchableOpacity
                      key={p}
                      style={[styles.priorityChip, active && styles.priorityChipOn]}
                      onPress={() => setNewPriority(p)}
                      activeOpacity={0.8}
                    >
                      <View style={[styles.priorityDot, { backgroundColor: priorityColor(p) }]} />
                      <Text style={[styles.priorityChipText, active && styles.priorityChipTextOn]}>
                        {cfg.short}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
              <TouchableOpacity
                style={styles.scheduleToggle}
                onPress={() => setScheduleEnabled((v) => !v)}
                activeOpacity={0.8}
              >
                <View style={[styles.scheduleCheck, scheduleEnabled && styles.scheduleCheckOn]}>
                  {scheduleEnabled ? <Check size={14} color={color.onAccent} strokeWidth={ICON_STROKE} /> : null}
                </View>
                <Text style={styles.scheduleToggleText}>Delivery date & time</Text>
              </TouchableOpacity>
              {scheduleEnabled ? (
                <View style={styles.scheduleRow}>
                  <TouchableOpacity style={styles.scheduleBtn} onPress={() => setPickerMode('date')}>
                    <CalendarClock size={16} color={color.text} strokeWidth={ICON_STROKE} />
                    <Text style={styles.scheduleBtnText}>
                      {scheduleDate.toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.scheduleBtn} onPress={() => setPickerMode('time')}>
                    <Text style={styles.scheduleBtnText}>
                      {scheduleTime.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
              {pickerMode ? (
                <DateTimePicker
                  value={pickerMode === 'date' ? scheduleDate : scheduleTime}
                  mode={pickerMode}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={onPickerChange}
                />
              ) : null}
              <Text style={styles.priorityLabel}>Deliverables</Text>
              <View style={styles.deliverableAddRow}>
                <TextInput
                  style={[styles.input, styles.deliverableInput]}
                  placeholder="Add a deliverable..."
                  placeholderTextColor={color.textDisabled}
                  value={newDeliverable}
                  onChangeText={setNewDeliverable}
                  onSubmitEditing={addDeliverable}
                  returnKeyType="done"
                />
                <TouchableOpacity style={styles.deliverableAddBtn} onPress={addDeliverable} activeOpacity={0.8}>
                  <Plus size={18} color={color.text} strokeWidth={ICON_STROKE} />
                </TouchableOpacity>
              </View>
              {newDeliverables.length > 0 ? (
                <View style={styles.deliverableChips}>
                  {newDeliverables.map((d, i) => (
                    <TouchableOpacity
                      key={`${d}-${i}`}
                      style={styles.deliverableChip}
                      onPress={() => setNewDeliverables((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <Text style={styles.deliverableChipText}>{d}</Text>
                      <Text style={styles.deliverableChipRemove}>✕</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <Text style={styles.priorityLabel}>Review link</Text>
              <TextInput
                style={styles.input}
                placeholder="https://app.frame.io/… or picdrop.com/…"
                placeholderTextColor={color.textDisabled}
                value={newFrameioUrl}
                onChangeText={setNewFrameioUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              {newFrameioUrl.trim() ? (
                <Text
                  style={[
                    styles.reviewHint,
                    { color: REVIEW_CHIP_COLORS[detectReviewLinkKind(newFrameioUrl)].text },
                  ]}
                >
                  {reviewKindHint(detectReviewLinkKind(newFrameioUrl))}
                </Text>
              ) : null}
              <TouchableOpacity style={[styles.modalSave, busy && styles.dim]} onPress={add} disabled={busy}>
                <Text style={styles.modalSaveText}>{busy ? 'Adding…' : 'Add milestone'}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {rows.length === 0 ? (
        <Text style={styles.empty}>
          {canManage ? 'No milestones yet — add the first one above.' : 'No milestones yet.'}
        </Text>
      ) : visibleRows.length === 0 ? (
        <Text style={styles.empty}>No milestones at this priority.</Text>
      ) : (
        <View style={styles.list}>
        {visibleRows.map((m) => {
          const when = formatMilestoneSchedule(m.scheduledAt)
          const cfg = MILESTONE_PRIORITY_CONFIG[m.priority]
          const statusCfg = MILESTONE_STATUS_CONFIG[m.status]
          const isExpanded = expandedId === m.id
          const reviewKind = m.frameioUrl ? detectReviewLinkKind(m.frameioUrl) : null
          const reviewColors = reviewKind ? REVIEW_CHIP_COLORS[reviewKind] : null
          return (
            <Pressable
              key={m.id}
              onPress={() => setExpandedId(isExpanded ? null : m.id)}
              style={styles.card}
            >
              <View pointerEvents="none" style={[styles.priorityBar, { backgroundColor: priorityColor(m.priority) }]} />
              <View style={styles.row}>
                <TouchableOpacity
                  style={styles.checkWrap}
                  onPress={() => toggle(m)}
                  hitSlop={8}
                  disabled={!canCheck}
                >
                  {m.completed ? (
                    <View style={styles.checkOn}>
                      <Check size={16} color={color.onAccent} strokeWidth={ICON_STROKE} />
                    </View>
                  ) : (
                    <View style={styles.checkOff} />
                  )}
                </TouchableOpacity>
                <Text style={styles.title} numberOfLines={1}>
                  {m.title}
                </Text>
                <View style={styles.tagSlot}>
                  <StatusTag label={cfg.short} dotColor={priorityColor(m.priority)} />
                </View>
                <ChevronDown
                  size={18}
                  color={color.textOnGlass}
                  strokeWidth={ICON_STROKE}
                  style={{ transform: [{ rotate: isExpanded ? '180deg' : '0deg' }] }}
                />
              </View>
              {isExpanded ? (
                <View style={styles.detail}>
                  <Text style={styles.badgeText}>{statusCfg.label}</Text>
                  {m.description ? (
                    <Text style={styles.descriptionPreview}>{m.description}</Text>
                  ) : (
                    <Text style={styles.expandedEmpty}>No description</Text>
                  )}
                  {when ? <Text style={styles.when}>Delivery: {when}</Text> : null}
                  {m.frameioUrl && reviewColors && reviewKind ? (
                    <TouchableOpacity
                      style={[
                        styles.frameioChip,
                        {
                          borderColor: reviewColors.border,
                          backgroundColor: reviewColors.background,
                        },
                      ]}
                      onPress={() => openReviewUrl(m.frameioUrl!)}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.frameioChipText, { color: reviewColors.text }]}>
                        {reviewLinkOpenLabel(reviewKind)}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                  {m.deliverables.length > 0 ? (
                    <View style={styles.expandedBlock}>
                      <Text style={styles.expandedLabel}>Deliverables</Text>
                      {canCheck ? (
                        <Text style={styles.checkHint}>Check off each item as you finish it.</Text>
                      ) : null}
                      {m.deliverables.map((d, i) => {
                        const done = m.deliverablesDone[i] === true
                        const rowInner = (
                          <>
                            <View style={[styles.deliverableCheck, done && styles.deliverableCheckOn]}>
                              {done ? <Check size={10} color={color.good} strokeWidth={ICON_STROKE} /> : null}
                            </View>
                            <Text style={styles.deliverableText}>{d}</Text>
                          </>
                        )
                        return canCheck ? (
                          <TouchableOpacity
                            key={`${m.id}-d-${i}`}
                            style={styles.deliverableRow}
                            onPress={() => void toggleDeliverable(m, i)}
                            activeOpacity={0.7}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: done }}
                          >
                            {rowInner}
                          </TouchableOpacity>
                        ) : (
                          <View key={`${m.id}-d-${i}`} style={styles.deliverableRow}>
                            {rowInner}
                          </View>
                        )
                      })}
                    </View>
                  ) : (
                    <Text style={styles.expandedEmpty}>No deliverables listed</Text>
                  )}
                  {canManage ? (
                    <View style={styles.cardActions}>
                      <TouchableOpacity
                        style={styles.iconBtn}
                        onPress={() => (editingId === m.id ? setEditingId(null) : startEdit(m))}
                        hitSlop={8}
                        accessibilityLabel="Edit milestone"
                      >
                        <Pencil size={18} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.iconBtn}
                        onPress={() => remove(m)}
                        hitSlop={8}
                        accessibilityLabel="Delete milestone"
                      >
                        <Trash2 size={18} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {isExpanded && (canManage || canCheck) ? (
                <View style={styles.expanded}>
                  {canManage && editingId === m.id ? (
                    <View style={styles.editBlock}>
                      <Text style={styles.expandedLabel}>Edit milestone</Text>
                      <TextInput
                        style={styles.input}
                        value={editTitle}
                        onChangeText={setEditTitle}
                        placeholder="Title"
                        placeholderTextColor={color.textDisabled}
                      />
                      <TextInput
                        style={[styles.input, styles.inputMultiline]}
                        value={editDescription}
                        onChangeText={setEditDescription}
                        placeholder="What needs to happen..."
                        placeholderTextColor={color.textDisabled}
                        multiline
                      />
                      <Text style={styles.priorityLabel}>Priority</Text>
                      <View style={styles.priorityRow}>
                        {PRIORITIES.map((p) => {
                          const cfg = MILESTONE_PRIORITY_CONFIG[p]
                          const active = editPriority === p
                          return (
                            <TouchableOpacity
                              key={p}
                              style={[
                                styles.priorityChip,
                                {
                                  backgroundColor: active ? color.selectedFill : color.fieldFill,
                                },
                              ]}
                              onPress={() => setEditPriority(p)}
                              activeOpacity={0.8}
                            >
                              <View style={[styles.priorityDot, { backgroundColor: priorityColor(p) }]} />
                              <Text style={[styles.priorityChipText, active ? styles.priorityChipTextOn : null]}>
                                {cfg.short}
                              </Text>
                            </TouchableOpacity>
                          )
                        })}
                      </View>
                      <TouchableOpacity
                        style={styles.scheduleToggle}
                        onPress={() => setEditScheduleEnabled((v) => !v)}
                        activeOpacity={0.8}
                      >
                        <View style={[styles.scheduleCheck, editScheduleEnabled && styles.scheduleCheckOn]}>
                          {editScheduleEnabled ? <Check size={14} color={color.onAccent} strokeWidth={ICON_STROKE} /> : null}
                        </View>
                        <Text style={styles.scheduleToggleText}>Set delivery date & time</Text>
                      </TouchableOpacity>
                      {editScheduleEnabled ? (
                        <View style={styles.scheduleRow}>
                          <TouchableOpacity style={styles.scheduleBtn} onPress={() => setEditPickerMode('date')}>
                            <CalendarClock size={16} color={color.text} strokeWidth={ICON_STROKE} />
                            <Text style={styles.scheduleBtnText}>
                              {editScheduleDate.toLocaleDateString(undefined, {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.scheduleBtn} onPress={() => setEditPickerMode('time')}>
                            <Text style={styles.scheduleBtnText}>
                              {editScheduleTime.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                      {editPickerMode ? (
                        <DateTimePicker
                          value={editPickerMode === 'date' ? editScheduleDate : editScheduleTime}
                          mode={editPickerMode}
                          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                          onChange={onEditPickerChange}
                        />
                      ) : null}
                      <View style={styles.deliverableAddRow}>
                        <TextInput
                          style={[styles.input, styles.deliverableInput]}
                          placeholder="Add a deliverable..."
                          placeholderTextColor={color.textDisabled}
                          value={editDeliverable}
                          onChangeText={setEditDeliverable}
                          onSubmitEditing={() => {
                            const next = editDeliverable.trim()
                            if (!next) return
                            setEditDeliverables((prev) => [...prev, next])
                            setEditDeliverable('')
                          }}
                          returnKeyType="done"
                        />
                        <TouchableOpacity
                          style={styles.deliverableAddBtn}
                          onPress={() => {
                            const next = editDeliverable.trim()
                            if (!next) return
                            setEditDeliverables((prev) => [...prev, next])
                            setEditDeliverable('')
                          }}
                          activeOpacity={0.8}
                        >
                          <Plus size={18} color={color.text} strokeWidth={ICON_STROKE} />
                        </TouchableOpacity>
                      </View>
                      {editDeliverables.length > 0 ? (
                        <View style={styles.deliverableChips}>
                          {editDeliverables.map((d, i) => (
                            <TouchableOpacity
                              key={`${d}-${i}`}
                              style={styles.deliverableChip}
                              onPress={() => setEditDeliverables((prev) => prev.filter((_, j) => j !== i))}
                            >
                              <Text style={styles.deliverableChipText}>{d}</Text>
                              <Text style={styles.deliverableChipRemove}>✕</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : null}
                      <TextInput
                        style={styles.input}
                        placeholder="https://app.frame.io/… or picdrop.com/…"
                        placeholderTextColor={color.textDisabled}
                        value={editFrameioUrl}
                        onChangeText={setEditFrameioUrl}
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="url"
                      />
                      <View style={styles.editActions}>
                        <TouchableOpacity style={styles.editCancel} onPress={() => setEditingId(null)} activeOpacity={0.8}>
                          <Text style={styles.editCancelText}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.editSave, busy && styles.dim]}
                          onPress={() => void saveEdit(m)}
                          disabled={busy}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.editSaveText}>{busy ? 'Saving…' : 'Save changes'}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : null}
                  {canManage ? (
                  <View style={styles.expandedBlock}>
                    <Text style={styles.expandedLabel}>Priority</Text>
                    <View style={styles.priorityRowCompact}>
                      {PRIORITIES.map((p) => {
                        const pCfg = MILESTONE_PRIORITY_CONFIG[p]
                        const active = m.priority === p
                        return (
                          <TouchableOpacity
                            key={p}
                            style={[
                              styles.priorityChipCompact,
                              {
                                backgroundColor: active ? color.selectedFill : color.fieldFill,
                              },
                            ]}
                            onPress={() => void setPriority(m, p)}
                            activeOpacity={0.8}
                          >
                            <View style={[styles.priorityDot, { backgroundColor: priorityColor(p) }]} />
                            <Text
                              style={[
                                styles.priorityChipCompactText,
                                active ? styles.priorityChipTextOn : null,
                              ]}
                            >
                              {pCfg.short}
                            </Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                  </View>
                  ) : null}
                  <View style={styles.expandedBlock}>
                    <Text style={styles.expandedLabel}>Update status</Text>
                    <View style={styles.statusColumn}>
                      {STATUSES.map((s) => {
                        const sCfg = MILESTONE_STATUS_CONFIG[s]
                        const active = m.status === s
                        return (
                          <TouchableOpacity
                            key={s}
                            style={[
                              styles.statusChip,
                              {
                                backgroundColor: active ? color.selectedFill : color.fieldFill,
                              },
                            ]}
                            onPress={() => void setStatus(m, s)}
                            activeOpacity={0.8}
                          >
                            <Text style={[styles.statusChipText, active ? styles.priorityChipTextOn : null]}>
                              {sCfg.label}
                            </Text>
                          </TouchableOpacity>
                        )
                      })}
                    </View>
                  </View>
                </View>
              ) : null}
            </Pressable>
          )
        })}
        </View>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingBottom: 32, gap: space.section },
  center: { paddingVertical: 40, alignItems: 'center', paddingHorizontal: space.screenX },
  heroKicker: { ...typeScale.caption, color: color.textOnGlass },
  heroWhen: { ...typeScale.screenTitle },
  heroMeta: { ...typeScale.rowMeta, color: color.textOnGlass },
  hint: { ...typeScale.caption },
  addCard: { gap: space.rowY, marginBottom: space.section },
  input: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    paddingVertical: space.rowY,
    color: color.text,
  },
  inputMultiline: { minHeight: 72, textAlignVertical: 'top' },
  priorityLabel: { ...typeScale.label },
  priorityRow: { flexDirection: 'row', gap: space.gap },
  priorityChip: {
    flex: 1,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  priorityChipOn: { backgroundColor: color.selectedFill },
  priorityChipText: { ...typeScale.tag, color: color.textOnGlass },
  priorityChipTextOn: { color: color.text },
  priorityDot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.textOnGlass },
  scheduleToggle: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch },
  scheduleCheck: {
    width: 22,
    height: 22,
    borderRadius: radius.tile / 2,
    borderWidth: 1.5,
    borderColor: color.textDisabled,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleCheckOn: { backgroundColor: color.good, borderColor: color.good },
  scheduleToggleText: { ...typeScale.rowTitle },
  scheduleRow: { flexDirection: 'row', gap: space.gap },
  scheduleBtn: {
    flex: 1,
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
  },
  scheduleBtnText: { ...typeScale.rowTitle, color: color.text },
  detailsToggle: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailsToggleText: { ...typeScale.rowMeta, color: color.text },
  addDetails: { gap: space.gap },
  deliverableAddRow: { flexDirection: 'row', gap: space.gap, alignItems: 'center' },
  deliverableInput: { flex: 1 },
  deliverableAddBtn: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  deliverableChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  deliverableChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    minHeight: 34,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  deliverableChipText: { ...typeScale.tag, color: color.text },
  deliverableChipRemove: { ...typeScale.caption, color: color.textDisabled },
  toolbar: { flexDirection: 'row', alignItems: 'flex-start', gap: space.gap },
  filterBtn: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.glassFill,
  },
  filterMenu: {
    alignSelf: 'flex-start',
    width: 148,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
    overflow: 'hidden',
  },
  filterItem: {
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  filterItemOn: { backgroundColor: color.selectedFill },
  filterItemText: { ...typeScale.rowTitle, color: color.textOnGlass },
  filterItemTextOn: { color: color.text },
  addBtnFlex: { flex: 1 },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)' },
  modalCard: {
    maxHeight: '86%',
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    overflow: 'hidden',
    paddingHorizontal: space.screenX,
    paddingBottom: space.section,
  },
  sheetFill: { ...StyleSheet.absoluteFillObject, backgroundColor: color.fieldFill },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    marginTop: space.group,
  },
  modalContent: { gap: space.rowY },
  modalTitle: { ...typeScale.subScreenTitle, marginBottom: space.section },
  modalSave: {
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.section,
  },
  modalSaveText: { ...typeScale.button, color: color.onAccent },
  addBtnWide: {
    minHeight: size.button,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    backgroundColor: color.glassFill,
    borderRadius: radius.control,
  },
  addBtnWideText: { ...typeScale.button, color: color.text },
  dim: { opacity: 0.5 },
  empty: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center' },
  list: { gap: space.rowY },
  card: {
    overflow: 'hidden',
    borderRadius: radius.block,
    backgroundColor: color.fieldFill,
    paddingHorizontal: space.rowY,
  },
  priorityBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingVertical: space.rowY },
  tagSlot: { justifyContent: 'center' },
  checkWrap: { minWidth: size.touch, minHeight: size.touch, alignItems: 'center', justifyContent: 'center' },
  checkOff: { width: 24, height: 24, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.textDisabled },
  checkOn: { width: 24, height: 24, borderRadius: radius.pill, backgroundColor: color.good, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1, gap: space.gap },
  summary: { gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.gap },
  title: { ...typeScale.rowTitle, flex: 1, color: color.text },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: space.gap, paddingVertical: 3, borderRadius: radius.pill },
  badgeText: { ...typeScale.caption, color: color.textOnGlass },
  descriptionPreview: { ...typeScale.rowMeta, color: color.textOnGlass },
  when: { ...typeScale.caption, color: color.textOnGlass },
  trashSpacer: { width: 18 },
  detail: { gap: space.gap, paddingBottom: space.rowY },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  iconBtn: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  editBlock: { gap: space.gap },
  editActions: { flexDirection: 'row', gap: space.gap, marginTop: space.gap / 2 },
  editCancel: { flex: 1, minHeight: size.touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: color.fieldFill },
  editCancelText: { ...typeScale.button, color: color.text },
  editSave: { flex: 1, minHeight: size.touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: color.accent },
  editSaveText: { ...typeScale.button, color: color.onAccent },
  expanded: { paddingBottom: space.rowY, gap: space.rowY },
  expandedBlock: { gap: space.gap },
  expandedLabel: { ...typeScale.label, color: color.textOnGlass },
  expandedEmpty: { ...typeScale.caption, color: color.textOnGlass },
  checkHint: { ...typeScale.caption, color: color.textOnGlass },
  expandHint: { ...typeScale.caption, marginTop: 2 },
  reviewHint: { ...typeScale.caption, marginTop: 2 },
  frameioChip: { alignSelf: 'flex-start', minHeight: 34, paddingHorizontal: space.rowY, borderRadius: radius.pill, backgroundColor: color.glassFill, justifyContent: 'center' },
  frameioChipText: { ...typeScale.tag, color: color.pick },
  deliverableRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch },
  deliverableCheck: { width: 18, height: 18, borderRadius: 6, borderWidth: 1.5, borderColor: color.textDisabled },
  deliverableCheckOn: { borderColor: color.good, backgroundColor: color.good },
  deliverableText: { ...typeScale.body, flex: 1, color: color.text },
  priorityRowCompact: { flexDirection: 'row', gap: space.gap },
  priorityChipCompact: { minHeight: 34, paddingHorizontal: space.rowY, borderRadius: radius.pill, backgroundColor: color.fieldFill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.gap },
  priorityChipCompactText: { ...typeScale.caption, color: color.textOnGlass },
  statusColumn: { gap: space.gap },
  statusChip: { minHeight: 34, paddingHorizontal: space.rowY, borderRadius: radius.pill, backgroundColor: color.fieldFill, justifyContent: 'center' },
  statusChipText: { ...typeScale.tag, color: color.textOnGlass },
})
