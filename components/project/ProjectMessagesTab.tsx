import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Image,
} from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Send, Trash2 } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { supabase } from '@/lib/supabase'
import { resolveProfileDisplayName } from '@/lib/resolveProfileDisplayName'
import { ICON_STROKE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'
import { loadProfileAvatarsByIds, normalizeProfileAvatarUrl } from '@/lib/profileAvatar'
import { mirrorProjectMessageToJob } from '@/lib/syncWorkspaceMessage'
import { deleteOwnWorkspaceMessage, filterRowsAfterDelete } from '@/lib/deleteWorkspaceMessage'
import { fetchMergedWorkspaceMessages, workspaceMessagesNearDuplicate } from '@/lib/workspaceMessages'
import {
  activeMentionQuery,
  fetchTaggableWorkspacePeople,
  insertMentionToken,
  insertWorkspaceMessageMentions,
  mentionsStillInBody,
  splitBodyByMentions,
  type MentionDraft,
  type TaggablePerson,
} from '@/lib/workspaceMessageMentions'

type Row = {
  id: string
  project_id: string
  sender_id: string
  body: string
  created_at: string
  avatar_url: string | null
  profiles?: { name: string | null; avatar_url?: string | null } | null
  mentionLabels: string[]
}

type Props = { projectId: string; userId: string }

function appendMessageRow(prev: Row[], next: Row): Row[] {
  if (prev.some((m) => m.id === next.id)) return prev
  if (
    prev.some((m) =>
      workspaceMessagesNearDuplicate(
        { senderId: m.sender_id, body: m.body, createdAt: m.created_at },
        { senderId: next.sender_id, body: next.body, createdAt: next.created_at }
      )
    )
  ) {
    return prev
  }
  return [...prev, next]
}

function mapMergedToRows(
  projectId: string,
  merged: Awaited<ReturnType<typeof fetchMergedWorkspaceMessages>>['rows'],
  avatarLookup: Map<string, string>
): Row[] {
  return merged.map((r) => {
    const prof = r.profiles as { name?: string | null; avatar_url?: string | null } | null | undefined
    const p = Array.isArray(prof) ? prof[0] : prof
    const avatar_url =
      normalizeProfileAvatarUrl(p?.avatar_url) ?? avatarLookup.get(r.sender_id) ?? null
    return {
      id: r.id,
      project_id: projectId,
      sender_id: r.sender_id,
      body: r.content,
      created_at: r.created_at,
      avatar_url,
      profiles: p ? { name: p.name ?? null, avatar_url } : null,
      mentionLabels: r.mention_labels ?? [],
    }
  })
}

export function ProjectMessagesTab({ projectId, userId }: Props) {
  const insets = useSafeAreaInsets()
  const composerPadBottom = Math.max(insets.bottom, 8) + 10
  const [rows, setRows] = useState<Row[]>([])
  const [jobId, setJobId] = useState<string | null>(null)
  const [companyId, setCompanyId] = useState<string | null>(null)
  const [jobContextReady, setJobContextReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [taggable, setTaggable] = useState<TaggablePerson[]>([])
  const [mentionDrafts, setMentionDrafts] = useState<MentionDraft[]>([])
  const [cursor, setCursor] = useState(0)
  const listRef = useRef<FlatList>(null)
  const inputRef = useRef<TextInput>(null)
  const sendingLockRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    void fetchTaggableWorkspacePeople(supabase, { projectId, viewerId: userId }).then((people) => {
      if (!cancelled) setTaggable(people)
    })
    return () => {
      cancelled = true
    }
  }, [projectId, userId])

  useEffect(() => {
    let cancelled = false
    setJobContextReady(false)
    void (async () => {
      const { data: proj } = await supabase
        .from('projects')
        .select('job_id, company_id')
        .eq('id', projectId)
        .maybeSingle()
      if (!cancelled) {
        setJobId(proj?.job_id != null ? String(proj.job_id) : null)
        setCompanyId(proj?.company_id != null ? String(proj.company_id) : null)
        setJobContextReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectId])

  const load = useCallback(async () => {
    const { rows: merged, error } = await fetchMergedWorkspaceMessages(supabase, {
      projectId,
      jobId,
    })

    if (error) {
      Alert.alert('Messages', error)
      setRows([])
    } else {
      const senderIds = [...new Set(merged.map((r) => r.sender_id))]
      const avatarLookup = await loadProfileAvatarsByIds(supabase, senderIds)
      if (companyId) {
        const { data: cp } = await supabase
          .from('company_profiles')
          .select('logo_url')
          .eq('id', companyId)
          .maybeSingle()
        const logo = normalizeProfileAvatarUrl((cp as { logo_url?: string | null } | null)?.logo_url)
        if (logo) avatarLookup.set(companyId, logo)
      }
      setRows(mapMergedToRows(projectId, merged, avatarLookup))
    }
    setLoading(false)
  }, [projectId, jobId, companyId])

  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  useEffect(() => {
    if (!jobContextReady) return

    let channel = supabase
      .channel(`project-messages-${projectId}-${jobId ?? 'none'}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'project_messages',
          filter: `project_id=eq.${projectId}`,
        },
        () => {
          load()
        }
      )

    if (jobId) {
      channel = channel.on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'job_messages',
          filter: `job_id=eq.${jobId}`,
        },
        () => {
          load()
        }
      )
    }

    channel.subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [projectId, jobId, jobContextReady, load])

  const send = async () => {
    const t = body.trim()
    if (!t || sending || sendingLockRef.current) return
    const drafts = mentionsStillInBody(t, mentionDrafts)
    sendingLockRef.current = true
    setSending(true)
    try {
      const { data: insertedMsg, error } = await supabase
        .from('project_messages')
        .insert({
          project_id: projectId,
          sender_id: userId,
          body: t,
        })
        .select('id, project_id, sender_id, body, created_at, profiles(name, avatar_url)')
        .single()
      if (error) {
        Alert.alert('Send failed', error.message)
        return
      }
      const inserted = insertedMsg as {
        id: string
        project_id: string
        sender_id: string
        body: string
        created_at: string
        profiles?: { name?: string | null; avatar_url?: string | null } | { name?: string | null; avatar_url?: string | null }[] | null
      } | null
      let mentionError: string | null = null
      if (drafts.length && inserted?.id) {
        const saved = await insertWorkspaceMessageMentions(supabase, {
          projectMessageId: inserted.id,
          mentions: drafts,
        })
        mentionError = saved.error
      }
      if (inserted) {
        const profRaw = inserted.profiles
        const prof = Array.isArray(profRaw) ? profRaw[0] : profRaw
        const avatar_url = normalizeProfileAvatarUrl(prof?.avatar_url) ?? null
        setRows((prev) =>
          appendMessageRow(prev, {
            id: inserted.id,
            project_id: inserted.project_id,
            sender_id: inserted.sender_id,
            body: inserted.body,
            created_at: inserted.created_at,
            avatar_url,
            profiles: prof ? { name: prof.name ?? null, avatar_url } : null,
            mentionLabels: drafts.map((draft) => draft.label),
          })
        )
      }
      setBody('')
      setMentionDrafts([])
      setCursor(0)
      if (jobId && inserted?.id) {
        const mirrored = await mirrorProjectMessageToJob({
          jobId,
          senderId: userId,
          body: t,
          createdAt: inserted.created_at ?? null,
        })
        if (mirrored.error) {
          Alert.alert('Sync warning', `Message sent, but web workspace sync failed: ${mirrored.error}`)
        } else if (drafts.length && mirrored.jobMessageId) {
          const saved = await insertWorkspaceMessageMentions(supabase, {
            jobMessageId: mirrored.jobMessageId,
            mentions: drafts,
          })
          mentionError = mentionError ?? saved.error
        }
      }
      if (mentionError) {
        Alert.alert('Tags', `Message sent, but tags could not be saved: ${mentionError}`)
      }
      if (insertedMsg?.id) {
        void notifyExpoEvent({ kind: 'project_message', messageId: insertedMsg.id })
      }
      // Realtime + focus refresh; avoid an immediate load() race that can flash a mirror duplicate.
    } finally {
      sendingLockRef.current = false
      setSending(false)
    }
  }

  const removeMessage = (item: Row) => {
    if (item.sender_id !== userId || deletingId) return
    Alert.alert('Delete message', 'Remove this message from the crew chat?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingId(item.id)
          const { error } = await deleteOwnWorkspaceMessage(supabase, {
            messageId: item.id,
            senderId: item.sender_id,
            body: item.body,
            createdAt: item.created_at,
            jobId,
            projectId,
          })
          setDeletingId(null)
          if (error) {
            Alert.alert('Could not delete', error)
            return
          }
          setRows((prev) => filterRowsAfterDelete(prev, item))
        },
      },
    ])
  }

  const applyMention = (person: TaggablePerson) => {
    const next = insertMentionToken(body, cursor, person.label)
    setBody(next.text)
    setCursor(next.cursor)
    setMentionDrafts((prev) => [
      ...prev.filter((draft) => draft.profileId !== person.profileId),
      { profileId: person.profileId, label: person.label },
    ])
    setTimeout(() => {
      inputRef.current?.setNativeProps({ selection: { start: next.cursor, end: next.cursor } })
    }, 0)
  }

  const activeMention = activeMentionQuery(body, cursor)
  const mentionQuery = activeMention?.query.trim().toLowerCase() ?? ''
  const mentionMatches = activeMention
    ? taggable
        .filter((person) => {
          if (!mentionQuery) return true
          return (
            person.label.toLowerCase().includes(mentionQuery) || person.name.toLowerCase().includes(mentionQuery)
          )
        })
        .slice(0, 6)
    : []

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.text} />
      </View>
    )
  }

  return (
    <KeyboardAvoidingView
      style={styles.wrap}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={88}
    >
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(item) => item.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => {
          const mine = item.sender_id === userId
          const prof = item.profiles
          const name = resolveProfileDisplayName(prof?.name, { fallback: 'Member' })
          return (
            <View style={[styles.bubbleWrap, mine && styles.bubbleWrapMine]}>
              {!mine && item.avatar_url ? (
                <Image source={{ uri: item.avatar_url }} style={styles.msgAvatar} />
              ) : null}
              <View style={styles.bubbleCol}>
                <Text style={styles.meta}>
                  {name}
                  {!mine ? '' : ' · you'}
                </Text>
                <View style={[styles.bubble, mine && styles.bubbleMine]}>
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>
                    {splitBodyByMentions(item.body, item.mentionLabels).map((part, index) =>
                      part.mention ? (
                        <Text key={`${item.id}-m-${index}`} style={styles.mention}>
                          {part.text}
                        </Text>
                      ) : (
                        <Text key={`${item.id}-t-${index}`}>{part.text}</Text>
                      )
                    )}
                  </Text>
                </View>
              </View>
              {mine ? (
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => removeMessage(item)}
                  disabled={deletingId === item.id}
                  accessibilityLabel="Delete message"
                >
                  {deletingId === item.id ? (
                    <ActivityIndicator size="small" color={color.textMuted} />
                  ) : (
                    <Trash2 size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
                  )}
                </TouchableOpacity>
              ) : null}
              {mine && item.avatar_url ? (
                <Image source={{ uri: item.avatar_url }} style={styles.msgAvatar} />
              ) : null}
            </View>
          )
        }}
        ListEmptyComponent={<Text style={styles.empty}>No messages yet — start the thread.</Text>}
      />
      <View style={[styles.composer, { paddingBottom: composerPadBottom }]}>
        {mentionMatches.length > 0 ? (
          <View style={styles.mentionPicker}>
            {mentionMatches.map((person) => {
              const avatar = normalizeProfileAvatarUrl(person.avatarUrl)
              return (
                <TouchableOpacity
                  key={person.profileId}
                  style={styles.mentionRow}
                  onPress={() => applyMention(person)}
                  accessibilityLabel={`Tag ${person.label}`}
                >
                  {avatar ? <Image source={{ uri: avatar }} style={styles.mentionAvatar} /> : <View style={styles.mentionAvatar} />}
                  <View style={styles.mentionMeta}>
                    <Text style={styles.mentionName}>{person.label}</Text>
                    {person.role ? <Text style={styles.mentionRole}>{person.role}</Text> : null}
                  </View>
                </TouchableOpacity>
              )
            })}
          </View>
        ) : null}
        <View style={styles.composerRow}>
          <TextInput
            ref={inputRef}
            style={styles.input}
            placeholder="Message the crew…  @ to tag"
            placeholderTextColor={color.textMuted}
            value={body}
            onChangeText={(text) => {
              setBody(text)
              setCursor((prev) => (prev >= body.length ? text.length : Math.min(prev, text.length)))
            }}
            onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
            multiline
            maxLength={4000}
          />
          <TouchableOpacity style={[styles.sendBtn, sending && styles.dim]} onPress={send} disabled={sending}>
            <Send size={20} color={color.onAccent} strokeWidth={ICON_STROKE} />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  center: { paddingVertical: 40, alignItems: 'center' },
  list: { flex: 1 },
  listContent: { paddingBottom: space.rowY, paddingTop: space.gap },
  empty: { ...typeScale.body, textAlign: 'center', color: color.textOnGlass, marginTop: space.section, paddingHorizontal: space.screenX },
  bubbleWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.gap,
    alignSelf: 'flex-start',
    maxWidth: '92%',
    marginBottom: space.rowY,
  },
  bubbleWrapMine: { alignSelf: 'flex-end', flexDirection: 'row-reverse' },
  msgAvatar: { width: 32, height: 32, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  bubbleCol: { flex: 1, minWidth: 0 },
  meta: { ...typeScale.caption, marginBottom: 4, marginLeft: 4 },
  bubble: {
    backgroundColor: color.bubbleTheirs,
    borderRadius: 20,
    borderBottomLeftRadius: 6,
    paddingHorizontal: space.rowY,
    paddingVertical: 11,
  },
  bubbleMine: {
    backgroundColor: color.bubbleMine,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 6,
  },
  bubbleText: { ...typeScale.body, lineHeight: 21 },
  bubbleTextMine: { color: color.bubbleMineText },
  deleteBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  mention: { color: color.text, fontWeight: '600' },
  composer: {
    paddingTop: space.gap,
    borderTopWidth: 1,
    borderTopColor: color.line,
    gap: space.gap,
  },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.gap },
  mentionPicker: { backgroundColor: color.fieldFill, borderRadius: radius.field, overflow: 'hidden' },
  mentionRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch, paddingHorizontal: space.rowY },
  mentionAvatar: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  mentionMeta: { flex: 1, minWidth: 0 },
  mentionName: { ...typeScale.rowTitle },
  mentionRole: { ...typeScale.caption, marginTop: 1 },
  input: {
    ...typeScale.body,
    flex: 1,
    minHeight: size.touch,
    maxHeight: 120,
    backgroundColor: color.fieldFill,
    borderRadius: radius.pill,
    paddingHorizontal: space.cardPad,
    paddingVertical: space.gap,
    color: color.text,
  },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.5 },
})
