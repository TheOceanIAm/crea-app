import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  Image,
  RefreshControl,
  Alert,
  Animated,
} from 'react-native'
import { Swipeable } from 'react-native-gesture-handler'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { useRouter } from 'expo-router'
import { PreviousScreenButton } from '@/components/PreviousScreenButton'
import { useFocusEffect } from '@react-navigation/native'
import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { queryClient } from '@/lib/queryClient'
import { loadDirectMessageInbox, type ConvoRow } from '@/lib/messagesInboxLoad'
import {
  cacheMessages,
  hydrateMessagesFromDisk,
  messagesCacheKey,
  persistMessagesToDisk,
  readCachedMessages,
} from '@/lib/messagesCache'
import { invalidateDmBadge } from '@/lib/invalidateDmBadge'
import { deleteCache } from '@/lib/appCache'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { authUserIdKey, messagesKey } from '@/lib/queryKeys'
import { prefetchConversation } from '@/lib/conversationCache'
import { LIST_STALE_MS } from '@/lib/cachePolicy'

/** Unique Supabase Realtime topic — reusing the same name returns an already-subscribed channel. */
let messagesRealtimeTopicSeq = 0

type MessagesData = { inbox: ConvoRow[]; archived: ConvoRow[] }

/** Move one conversation between inbox/archived lists (optimistic archive/unarchive). */
function moveConversation(
  data: MessagesData,
  conversationId: string,
  toArchived: boolean,
): MessagesData {
  const item = toArchived
    ? data.inbox.find((c) => c.id === conversationId)
    : data.archived.find((c) => c.id === conversationId)
  if (!item) return data
  if (toArchived) {
    return {
      inbox: data.inbox.filter((c) => c.id !== conversationId),
      archived: [item, ...data.archived],
    }
  }
  return {
    inbox: [item, ...data.inbox],
    archived: data.archived.filter((c) => c.id !== conversationId),
  }
}

/** Drop a conversation from both lists (optimistic delete). */
function removeConversation(data: MessagesData, conversationId: string): MessagesData {
  return {
    inbox: data.inbox.filter((c) => c.id !== conversationId),
    archived: data.archived.filter((c) => c.id !== conversationId),
  }
}

export default function MessagesScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()

  const header = (
    <View style={styles.headerRow}>
      <PreviousScreenButton always />
      <Text style={styles.title}>Messages</Text>
    </View>
  )
  const [showArchived, setShowArchived] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Auth user id — seeded synchronously from the warm bootstrap cache for instant paint.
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
  const enabled = Boolean(userId)

  const cachedBoot = userId ? readCachedMessages(userId) : null

  const inboxQuery = useQuery({
    queryKey: messagesKey(userId),
    enabled,
    staleTime: LIST_STALE_MS,
    placeholderData: (prev) => prev,
    initialData: (): MessagesData | undefined => cachedBoot ?? undefined,
    initialDataUpdatedAt: cachedBoot ? Date.now() : undefined,
    queryFn: async (): Promise<MessagesData> => {
      const result = await loadDirectMessageInbox(userId as string)
      if (result.ok === false) throw new Error(result.error)
      const data: MessagesData = { inbox: result.inbox, archived: result.archived }
      cacheMessages(userId as string, data)
      void persistMessagesToDisk(userId as string, data)
      return data
    },
  })

  useEffect(() => {
    if (!userId) return
    if ((inboxQuery.data?.inbox.length ?? 0) + (inboxQuery.data?.archived.length ?? 0) > 0) return
    let cancelled = false
    void hydrateMessagesFromDisk(userId).then((ok) => {
      if (cancelled || !ok) return
      const hit = readCachedMessages(userId)
      if (hit && !queryClient.getQueryData(messagesKey(userId))) {
        queryClient.setQueryData(messagesKey(userId), hit)
      }
    })
    return () => {
      cancelled = true
    }
  }, [userId, inboxQuery.data?.inbox.length, inboxQuery.data?.archived.length])

  const convos = inboxQuery.data?.inbox ?? []
  const archived = inboxQuery.data?.archived ?? []
  const loadError = inboxQuery.error ? (inboxQuery.error as Error).message : null
  const loading =
    authQuery.isLoading ||
    (enabled && inboxQuery.isLoading && convos.length === 0 && archived.length === 0)
  const signedIn = !(authQuery.isSuccess && userId === null)

  // Live updates: a DB change marks the inbox stale and refetches (debounced to avoid storms).
  useEffect(() => {
    if (!userId) return
    const topic = `messages-list-${userId}-${++messagesRealtimeTopicSeq}`
    const schedule = () => {
      if (reloadTimer.current) clearTimeout(reloadTimer.current)
      reloadTimer.current = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: messagesKey(userId) })
      }, 320)
    }
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, schedule)
      .subscribe()
    return () => {
      if (reloadTimer.current) clearTimeout(reloadTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Refresh the tab badge on focus, and revalidate the inbox only if it has gone stale.
  useFocusEffect(
    useCallback(() => {
      invalidateDmBadge()
      if (userId) {
        void queryClient.refetchQueries({ queryKey: messagesKey(userId), stale: true })
      }
    }, [userId]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await inboxQuery.refetch()
    } finally {
      setRefreshing(false)
    }
  }, [inboxQuery])

  const archiveMutation = useMutation({
    mutationFn: async ({
      conversationId,
      nextArchived,
    }: {
      conversationId: string
      nextArchived: boolean
    }) => {
      if (!userId) throw new Error('Not signed in')
      const { error } = await supabase.from('conversation_archives').upsert(
        {
          user_id: userId,
          conversation_id: conversationId,
          archived: nextArchived,
          archived_at: nextArchived ? new Date().toISOString() : null,
        },
        { onConflict: 'user_id,conversation_id' },
      )
      if (error) throw new Error(error.message)
    },
    onMutate: async ({ conversationId, nextArchived }) => {
      await queryClient.cancelQueries({ queryKey: messagesKey(userId) })
      const prev = queryClient.getQueryData<MessagesData>(messagesKey(userId))
      if (prev) {
        queryClient.setQueryData(
          messagesKey(userId),
          moveConversation(prev, conversationId, nextArchived),
        )
      }
      return { prev }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(messagesKey(userId), ctx.prev)
      Alert.alert('Could not update', 'Please try again.')
    },
    onSettled: () => {
      if (userId) deleteCache(messagesCacheKey(userId))
      void queryClient.invalidateQueries({ queryKey: messagesKey(userId) })
      invalidateDmBadge()
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async ({ conversationId }: { conversationId: string }) => {
      if (!userId) throw new Error('Not signed in')
      const { error: delErr } = await supabase
        .from('messages')
        .delete()
        .eq('conversation_id', conversationId)
      if (delErr) throw new Error(delErr.message)
      const { error: archErr } = await supabase.from('conversation_archives').upsert(
        {
          user_id: userId,
          conversation_id: conversationId,
          archived: true,
          archived_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,conversation_id' },
      )
      if (archErr) throw new Error(archErr.message)
    },
    onMutate: async ({ conversationId }) => {
      await queryClient.cancelQueries({ queryKey: messagesKey(userId) })
      const prev = queryClient.getQueryData<MessagesData>(messagesKey(userId))
      if (prev) {
        queryClient.setQueryData(messagesKey(userId), removeConversation(prev, conversationId))
      }
      return { prev }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) queryClient.setQueryData(messagesKey(userId), ctx.prev)
      Alert.alert('Could not delete', 'Please try again.')
    },
    onSettled: () => {
      if (userId) deleteCache(messagesCacheKey(userId))
      void queryClient.invalidateQueries({ queryKey: messagesKey(userId) })
      invalidateDmBadge()
    },
  })

  const archiveConversation = useCallback(
    (conversationId: string, nextArchived: boolean) => {
      archiveMutation.mutate({ conversationId, nextArchived })
    },
    [archiveMutation],
  )

  const deleteConversation = useCallback(
    (conversationId: string) => {
      Alert.alert('Delete conversation', 'Delete all messages in this conversation?', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => deleteMutation.mutate({ conversationId }),
        },
      ])
    },
    [deleteMutation],
  )

  const renderRow = useCallback(
    (item: ConvoRow, isArchived: boolean) => (
      <Swipeable
        friction={1.2}
        rightThreshold={28}
        overshootRight={false}
        renderRightActions={(progress) => (
          <Animated.View
            style={[
              styles.swipeActions,
              {
                opacity: progress.interpolate({
                  inputRange: [0, 0.12, 1],
                  outputRange: [0, 0.5, 1],
                  extrapolate: 'clamp',
                }),
                transform: [
                  {
                    translateX: progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [46, 0],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              },
            ]}
          >
            <TouchableOpacity
              style={styles.archiveAction}
              onPress={() => void archiveConversation(item.id, !isArchived)}
            >
              <Text style={styles.swipeActionText}>{isArchived ? 'Unarchive' : 'Archive'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.deleteAction} onPress={() => deleteConversation(item.id)}>
              <Text style={styles.swipeActionText}>Delete</Text>
            </TouchableOpacity>
          </Animated.View>
        )}
      >
        <TouchableOpacity
          style={[styles.card, !isArchived && item.unread && styles.cardUnread]}
          activeOpacity={0.7}
          onPressIn={() => {
            if (userId) prefetchConversation(item.id, userId)
          }}
          onPress={() => router.push(`/conversation/${item.id}`)}
        >
          <View style={styles.avatarWrap}>
            {item.avatar ? (
              <Image source={{ uri: item.avatar }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarLetter}>{item.name.charAt(0).toUpperCase() || '?'}</Text>
              </View>
            )}
          </View>
          <View style={styles.cardBody}>
            <View style={styles.cardTop}>
              <Text style={[styles.name, !isArchived && item.unread && styles.nameUnread]} numberOfLines={1}>
                {item.name}
              </Text>
              <View style={styles.trailing}>
                <Text style={styles.time}>{item.time}</Text>
                {!isArchived && item.unread ? <View style={styles.dot} /> : null}
              </View>
            </View>
            <Text style={styles.preview} numberOfLines={1}>
              {item.lastMessage}
            </Text>
          </View>
        </TouchableOpacity>
      </Swipeable>
    ),
    [archiveConversation, deleteConversation, router, userId],
  )

  if (loading) {
    return (
      <ScreenBackground>
        <SafeAreaView style={styles.safe} edges={['top']}>
          {header}
          <ScreenListSkeleton rows={6} />
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!signedIn) {
    return (
      <ScreenBackground>
        <SafeAreaView style={styles.safe} edges={['top']}>
          {header}
          <View style={styles.center}>
            <Text style={styles.emptyText}>Sign in to see your messages.</Text>
            <TouchableOpacity style={styles.loginBtn} onPress={() => router.push('/login')} activeOpacity={0.85}>
              <Text style={styles.loginBtnText}>Log in</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground>
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      <View style={styles.topActions}>
        <TouchableOpacity
          style={styles.archivedToggle}
          onPress={() => setShowArchived((v) => !v)}
        >
          <Text style={styles.archivedToggleText}>
            {showArchived ? 'Hide archived' : `Show archived (${archived.length})`}
          </Text>
        </TouchableOpacity>
      </View>
      {loadError ? (
        <Text style={styles.errorBanner}>{loadError}</Text>
      ) : null}
      <FlatList
        data={convos}
        keyExtractor={(c) => c.id}
        initialNumToRender={12}
        maxToRenderPerBatch={8}
        windowSize={8}
        removeClippedSubviews
        contentContainerStyle={[styles.list, { paddingBottom: tabBarInset + 24 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={color.text} />}
        renderItem={({ item }) => renderRow(item, false)}
        ListEmptyComponent={
          <View style={showArchived && archived.length > 0 ? styles.emptyInline : styles.center}>
            <Text style={styles.emptyText}>No conversations yet.</Text>
            <Text style={styles.emptySub}>Start a chat from a profile or job.</Text>
          </View>
        }
        ListFooterComponent={
          showArchived ? (
            <View style={styles.archivedSection}>
              <Text style={styles.archivedTitle}>Archived</Text>
              {archived.length > 0 ? (
                archived.map((item) => (
                  <View key={`arch-${item.id}`}>{renderRow(item, true)}</View>
                ))
              ) : (
                <Text style={styles.emptySub}>No archived conversations.</Text>
              )}
            </View>
          ) : null
        }
      />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space.screenX, minHeight: size.touch },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space.screenX, gap: space.rowY },
  title: { ...typeScale.subScreenTitle, flex: 1 },
  topActions: { paddingHorizontal: space.screenX, paddingBottom: space.gap, alignItems: 'flex-end' },
  archivedToggle: { minHeight: size.touch, justifyContent: 'center' },
  archivedToggleText: { ...typeScale.pillButton, color: color.textOnGlass },
  errorBanner: { ...typeScale.rowMeta, color: color.warn, marginHorizontal: space.screenX, marginBottom: space.gap },
  list: { paddingHorizontal: space.screenX, flexGrow: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.rowY,
    paddingVertical: space.rowY,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  cardUnread: {},
  avatarWrap: { position: 'relative' },
  avatar: { width: size.avatar, height: size.avatar, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  avatarFallback: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: typeScale.tag,
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: color.accent },
  cardBody: { flex: 1, minWidth: 0, gap: 3 },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.rowY },
  trailing: { alignItems: 'flex-end', gap: space.gap },
  name: { ...typeScale.rowTitle, flex: 1 },
  nameUnread: typeScale.rowTitle,
  time: typeScale.caption,
  preview: typeScale.rowMeta,
  swipeActions: { flexDirection: 'row', alignItems: 'center', height: 56, marginVertical: space.rowY },
  archiveAction: {
    backgroundColor: color.selectedFill,
    justifyContent: 'center',
    alignItems: 'center',
    width: 78,
    height: '100%',
    borderRadius: radius.control,
    marginRight: space.gap,
  },
  deleteAction: {
    backgroundColor: color.warn,
    justifyContent: 'center',
    alignItems: 'center',
    width: 70,
    height: '100%',
    borderRadius: radius.control,
  },
  swipeActionText: { ...typeScale.caption, color: color.text },
  emptyInline: { alignItems: 'center', paddingTop: space.section, paddingBottom: space.section, gap: space.gap },
  archivedSection: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.rowY, marginTop: space.gap },
  archivedTitle: { ...typeScale.label, marginBottom: space.gap },
  emptyText: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
  emptySub: { ...typeScale.caption, textAlign: 'center' },
  loginBtn: {
    marginTop: space.rowY,
    backgroundColor: color.accent,
    minHeight: size.button,
    paddingHorizontal: space.section,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginBtnText: { ...typeScale.button, color: color.onAccent },
})
