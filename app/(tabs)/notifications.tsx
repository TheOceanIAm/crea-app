import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { usePathname, useRouter, type Href } from 'expo-router'
import { Check, MessageCircle } from 'lucide-react-native'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { setScreenReturn } from '@/lib/screenReturn'
import { useUnreadDmCount } from '@/hooks/useUnreadDmCount'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { useFocusEffect } from '@react-navigation/native'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { queryClient } from '@/lib/queryClient'
import { authUserIdKey, notificationsKey } from '@/lib/queryKeys'
import {
  fetchAlertReadKeys,
  loadNotificationFeed,
  markAlertRead,
  markAlertsRead,
  type NotificationRow,
} from '@/lib/notificationsFeed'
import { respondToCrewInvite } from '@/lib/crewInvites'
import {
  cacheNotifications,
  hydrateNotificationsFromDisk,
  persistNotificationsToDisk,
  readCachedNotifications,
  type NotificationsCache,
} from '@/lib/notificationsCache'
import { invalidateAlertsBadge, subscribeAlertsLivePatch } from '@/lib/invalidateAlerts'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'
import { formatTimeAgo } from '@/lib/formatTimeAgo'
import { applyMilestoneInsertAlert } from '@/lib/alertsLivePatch'
import { LIST_STALE_MS } from '@/lib/cachePolicy'

const TIME_AGO_TICK_MS = 30_000

/** Unique Supabase Realtime topic — reusing the same name returns an already-subscribed channel. */
let alertsRealtimeTopicSeq = 0

export default function NotificationsScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const [refreshing, setRefreshing] = useState(false)
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [markingRead, setMarkingRead] = useState(false)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const authQuery = useQuery({
    queryKey: authUserIdKey,
    queryFn: async () => {
      const { data } = await supabase.auth.getUser()
      return data.user?.id ?? null
    },
    staleTime: 5 * 60_000,
    initialData: () => peekWarmedOverview()?.userId ?? undefined,
  })
  const userId = authQuery.data ?? null
  const pathname = usePathname()
  const { unreadDmCount } = useUnreadDmCount(userId, true)
  const enabled = Boolean(userId)

  const cachedBoot = userId ? readCachedNotifications(userId) : null

  const alertsQuery = useQuery({
    queryKey: notificationsKey(userId),
    enabled,
    staleTime: LIST_STALE_MS,
    placeholderData: (prev) => prev,
    initialData: (): NotificationsCache | undefined => cachedBoot ?? undefined,
    // Fresh enough to paint instantly; background refetch after LIST_STALE_MS / focus.
    initialDataUpdatedAt: cachedBoot ? Date.now() : undefined,
    queryFn: async (): Promise<NotificationsCache> => {
      const uid = userId as string
      const [feed, reads] = await Promise.all([loadNotificationFeed(uid), fetchAlertReadKeys(uid)])
      const data: NotificationsCache = { rows: feed, reads: Array.from(reads) }
      cacheNotifications(uid, data)
      void persistNotificationsToDisk(uid, data)
      return data
    },
  })

  // If mem cache missed (TTL), pull disk into QueryClient before network returns.
  useEffect(() => {
    if (!userId) return
    if (alertsQuery.data?.rows?.length) return
    let cancelled = false
    void hydrateNotificationsFromDisk(userId).then((ok) => {
      if (cancelled || !ok) return
      const hit = readCachedNotifications(userId)
      if (hit && !queryClient.getQueryData(notificationsKey(userId))) {
        queryClient.setQueryData(notificationsKey(userId), hit)
      }
    })
    return () => {
      cancelled = true
    }
  }, [userId, alertsQuery.data?.rows?.length])

  const rows = alertsQuery.data?.rows ?? []
  const readKeys = useMemo(() => new Set(alertsQuery.data?.reads ?? []), [alertsQuery.data?.reads])
  const unreadIds = useMemo(() => rows.filter((row) => !readKeys.has(row.id)).map((row) => row.id), [rows, readKeys])
  const loading = authQuery.isLoading || (enabled && alertsQuery.isLoading && rows.length === 0)

  const scheduleInvalidate = useCallback(() => {
    if (!userId) return
    if (reloadTimer.current) clearTimeout(reloadTimer.current)
    reloadTimer.current = setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: notificationsKey(userId) })
      reloadTimer.current = null
    }, 320)
  }, [userId])

  // Live row patches from badge bridge (project messages) + local milestone inserts.
  useEffect(() => {
    return subscribeAlertsLivePatch((patch) => {
      if (userId && patch.userId !== userId) return
      queryClient.setQueryData<NotificationsCache>(notificationsKey(patch.userId), (prev) => {
        const base = prev ?? readCachedNotifications(patch.userId) ?? { rows: [], reads: [] }
        const idx = base.rows.findIndex((r) => r.id === patch.row.id)
        let nextRows: NotificationRow[]
        if (idx === -1) nextRows = [patch.row, ...base.rows]
        else {
          nextRows = base.rows.slice()
          nextRows[idx] = patch.row
        }
        const next = { rows: nextRows, reads: base.reads }
        cacheNotifications(patch.userId, next)
        return next
      })
    })
  }, [userId])

  useFocusEffect(
    useCallback(() => {
      setNowTick(Date.now())
      const tickId = setInterval(() => setNowTick(Date.now()), TIME_AGO_TICK_MS)
      invalidateAlertsBadge()
      if (userId) {
        void queryClient.refetchQueries({ queryKey: notificationsKey(userId), stale: true })
      }
      return () => clearInterval(tickId)
    }, [userId])
  )

  useEffect(() => {
    if (!userId) return
    const topic = `alerts-feed-refresh-${userId}-${++alertsRealtimeTopicSeq}`
    const onSoftChange = () => scheduleInvalidate()
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, onSoftChange)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'project_messages' }, onSoftChange)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'project_messages' }, onSoftChange)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'project_messages' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_applications' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_crew_invites' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_tasks' }, onSoftChange)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'project_milestones' },
        (payload) => {
          applyMilestoneInsertAlert(userId, (payload.new ?? {}) as Record<string, unknown>)
          scheduleInvalidate()
        }
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'project_milestones' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'milestones' }, onSoftChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_alert_reads' }, onSoftChange)
      .subscribe()

    return () => {
      if (reloadTimer.current) clearTimeout(reloadTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [userId, scheduleInvalidate])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await alertsQuery.refetch()
    } finally {
      setRefreshing(false)
    }
  }, [alertsQuery])

  const emptyText = useMemo(() => 'No alerts yet.', [])

  const respondInvite = useCallback(
    async (item: NotificationRow, action: 'accept' | 'decline') => {
      const inviteId = item.targetId
      if (!inviteId || busyInviteId || !userId) return
      setBusyInviteId(item.id)
      const res = await respondToCrewInvite(inviteId, action)
      setBusyInviteId(null)
      if (!res.ok) {
        Alert.alert('Could not respond', res.error ?? 'Please try again.')
        return
      }
      queryClient.setQueryData<NotificationsCache>(notificationsKey(userId), (prev) => {
        if (!prev) return prev
        const next = { ...prev, rows: prev.rows.filter((r) => r.id !== item.id) }
        cacheNotifications(userId, next)
        return next
      })
      void queryClient.invalidateQueries({ queryKey: notificationsKey(userId) })
      invalidateAlertsBadge()
      if (action === 'accept' && item.projectId) {
        router.push(`/project/${item.projectId}`)
      }
    },
    [busyInviteId, router, userId]
  )

  const exitSelection = useCallback(() => {
    setSelecting(false)
    setSelected(new Set())
  }, [])

  const toggleSelected = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleSelectAllUnread = useCallback(() => {
    setSelected((prev) => {
      const allSelected = unreadIds.length > 0 && unreadIds.every((id) => prev.has(id))
      return allSelected ? new Set() : new Set(unreadIds)
    })
  }, [unreadIds])

  const markSelectedRead = useCallback(async () => {
    if (!userId || markingRead) return
    const keys = [...selected].filter((id) => !readKeys.has(id))
    if (keys.length === 0) {
      exitSelection()
      return
    }
    setMarkingRead(true)
    const ok = await markAlertsRead(userId, keys)
    setMarkingRead(false)
    if (!ok) {
      Alert.alert('Could not mark as read', 'Please try again.')
      return
    }
    queryClient.setQueryData<NotificationsCache>(notificationsKey(userId), (prev) => {
      const base = prev ?? { rows, reads: Array.from(readKeys) }
      const reads = [...new Set([...base.reads, ...keys])]
      const next = { ...base, reads }
      cacheNotifications(userId, next)
      void persistNotificationsToDisk(userId, next)
      return next
    })
    invalidateAlertsBadge()
    exitSelection()
  }, [userId, markingRead, selected, readKeys, rows, exitSelection])

  const onPressRow = useCallback(
    async (item: NotificationRow) => {
      if (selecting) {
        toggleSelected(item.id)
        return
      }
      if (item.kind === 'crew_invite') return
      if (userId) {
        await markAlertRead(userId, item.id)
        queryClient.setQueryData<NotificationsCache>(notificationsKey(userId), (prev) => {
          const base = prev ?? { rows, reads: Array.from(readKeys) }
          if (base.reads.includes(item.id)) return base
          const next = { ...base, reads: [...base.reads, item.id] }
          cacheNotifications(userId, next)
          void persistNotificationsToDisk(userId, next)
          return next
        })
        invalidateAlertsBadge()
      }
      if (item.kind === 'invoice_incoming' || item.kind === 'invoice_freelancer') {
        if (item.targetId) router.push(`/(tabs)/invoices/${item.targetId}`)
        return
      }
      if (item.kind === 'job_application') {
        router.push('/(tabs)/company-applications')
        return
      }
      if (item.kind === 'workspace_ready' && item.projectId) {
        router.push(`/project/${item.projectId}`)
        return
      }
      if (item.kind === 'task_assigned' && item.projectId) {
        router.push(`/project/${item.projectId}?tab=production&tool=tasks`)
        return
      }
      if (item.projectId) router.push(`/project/${item.projectId}`)
    },
    [router, userId, rows, readKeys, selecting, toggleSelected]
  )

  const allUnreadSelected = unreadIds.length > 0 && unreadIds.every((id) => selected.has(id))
  const selectedUnreadCount = unreadIds.filter((id) => selected.has(id)).length

  return (
    <ScreenBackground>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={typeScale.screenTitle}>Alerts</Text>
        <TouchableOpacity
          onPress={() => {
            setScreenReturn((pathname || '/(tabs)/notifications') as Href)
            router.push('/(tabs)/messages')
          }}
          style={styles.messagesBtn}
          accessibilityRole="button"
          accessibilityLabel="Messages"
        >
          <MessageCircle size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          {unreadDmCount > 0 ? <View style={styles.headerDot} /> : null}
        </TouchableOpacity>
      </View>
      {rows.length > 0 ? (
        <View style={styles.selectBar}>
          {selecting ? (
            <>
              <TouchableOpacity onPress={exitSelection} hitSlop={8} accessibilityRole="button" style={styles.selectCancel}>
                <Text style={styles.selectBarMuted}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={toggleSelectAllUnread}
                disabled={unreadIds.length === 0}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={[styles.selectBarMuted, unreadIds.length === 0 && styles.selectBarDisabled]}>
                  {allUnreadSelected ? 'Clear' : 'All'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.markReadBtn, (selectedUnreadCount === 0 || markingRead) && styles.markReadBtnDisabled]}
                onPress={() => void markSelectedRead()}
                disabled={selectedUnreadCount === 0 || markingRead}
                accessibilityRole="button"
              >
                {markingRead ? (
                  <ActivityIndicator color={color.onAccent} size="small" />
                ) : (
                  <Text style={styles.markReadText}>Mark as read</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              onPress={() => setSelecting(true)}
              disabled={unreadIds.length === 0}
              accessibilityRole="button"
              style={styles.selectBtn}
            >
              <Text style={[styles.selectBarAction, unreadIds.length === 0 && styles.selectBarDisabled]}>Select</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : null}
      <FlatList
        style={{ flex: 1, marginBottom: tabBarInset + 12 }}
        data={rows}
        keyExtractor={(r) => r.id}
        extraData={`${selecting}:${[...selected].join(',')}:${nowTick}`}
        initialNumToRender={14}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.text} />}
        renderItem={({ item }) => {
          const unread = !readKeys.has(item.id)
          const isInviteAction = item.kind === 'crew_invite' && !selecting
          const inviteBusy = busyInviteId === item.id
          const isSelected = selected.has(item.id)
          return (
            <TouchableOpacity
              style={[styles.card, unread && styles.cardUnread, selecting && styles.cardSelecting]}
              activeOpacity={isInviteAction ? 1 : 0.85}
              onPress={() => void onPressRow(item)}
              onLongPress={() => {
                setSelecting(true)
                toggleSelected(item.id)
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: selecting ? isSelected : undefined }}
            >
              {selecting ? (
                <View style={[styles.check, isSelected && styles.checkOn]}>
                  {isSelected ? <Check size={14} color={color.onAccent} strokeWidth={ICON_STROKE_LARGE} /> : null}
                </View>
              ) : null}
              <View style={styles.cardBody}>
              <View style={styles.kickerRow}>
                <Text style={styles.kicker}>
                  {item.kind === 'invite' || item.kind === 'crew_invite'
                    ? 'Invitation'
                    : item.kind === 'project_message'
                      ? 'Project chat'
                      : item.kind === 'project_completed'
                        ? 'Completed'
                        : item.kind === 'job_application'
                          ? 'Application'
                          : item.kind === 'invoice_incoming' || item.kind === 'invoice_freelancer'
                            ? 'Invoice'
                            : item.kind === 'workspace_ready'
                              ? 'Workspace'
                              : item.kind === 'task_assigned'
                                ? 'Task'
                                : 'Project'}
                </Text>
                <View style={styles.timeCol}>
                  <Text style={styles.time}>{formatTimeAgo(item.at, nowTick)}</Text>
                  {unread ? <View style={styles.dot} /> : null}
                </View>
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.body}>{item.body}</Text>
              {isInviteAction ? (
                <View style={styles.inviteActions}>
                  <TouchableOpacity
                    style={[styles.inviteBtn, styles.inviteDecline, inviteBusy && styles.inviteDim]}
                    onPress={() => void respondInvite(item, 'decline')}
                    disabled={inviteBusy}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.inviteDeclineText}>Decline</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.inviteBtn, styles.inviteAccept, inviteBusy && styles.inviteDim]}
                    onPress={() => void respondInvite(item, 'accept')}
                    disabled={inviteBusy}
                    activeOpacity={0.85}
                  >
                    {inviteBusy ? (
                      <ActivityIndicator color={color.onAccent} size="small" />
                    ) : (
                      <Text style={styles.inviteAcceptText}>Accept</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ) : null}
              </View>
            </TouchableOpacity>
          )
        }}
        ListEmptyComponent={
          loading ? (
            <ScreenListSkeleton rows={6} />
          ) : (
            <View style={styles.center}>
              <Text style={styles.empty}>{emptyText}</Text>
            </View>
          )
        }
      />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.screenX,
    minHeight: size.touch,
    gap: space.gap,
  },
  messagesBtn: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  headerDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  list: { paddingHorizontal: space.screenX, flexGrow: 1 },
  selectBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.section,
    paddingHorizontal: space.screenX,
    minHeight: size.touch,
  },
  selectCancel: { marginRight: 'auto' },
  selectBtn: { minHeight: size.touch, justifyContent: 'center', paddingHorizontal: space.gap },
  selectBarAction: { ...typeScale.pillButton, color: color.textOnGlass },
  selectBarMuted: { ...typeScale.pillButton, color: color.text },
  selectBarDisabled: { opacity: 0.35 },
  markReadBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.control,
    paddingHorizontal: space.rowY,
    minHeight: size.touch,
    minWidth: 118,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markReadBtnDisabled: { opacity: 0.4 },
  markReadText: { ...typeScale.pillButton, color: color.onAccent },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.rowY,
    paddingVertical: space.rowY,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  cardSelecting: { alignItems: 'center' },
  cardBody: { flex: 1, minWidth: 0, gap: 3 },
  check: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkOn: { backgroundColor: color.accent, borderColor: color.accent },
  cardUnread: {},
  kickerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.rowY },
  kicker: typeScale.caption,
  timeCol: { alignItems: 'flex-end', gap: space.gap },
  time: typeScale.caption,
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.accent },
  cardTitle: typeScale.rowTitle,
  body: { ...typeScale.pillButton, fontWeight: '400', color: color.textOnGlass },
  inviteActions: { flexDirection: 'row', gap: space.gap, marginTop: space.rowY },
  inviteBtn: { flex: 1, minHeight: size.button, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' },
  inviteDim: { opacity: 0.6 },
  inviteAccept: { backgroundColor: color.accent },
  inviteAcceptText: { ...typeScale.button, color: color.onAccent },
  inviteDecline: { backgroundColor: color.fieldFill },
  inviteDeclineText: { ...typeScale.button, color: color.text },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  empty: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
})
