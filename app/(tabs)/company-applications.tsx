import { useCallback, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  Image,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { getAuthUser } from '@/lib/getAuthUser'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/Segmented'
import { StatusTag } from '@/components/ui/StatusTag'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import {
  readCachedCompanyApplications,
  hydrateCompanyApplicationsFromDisk,
  loadCompanyApplicationsCache,
  cacheCompanyApplications,
  companyApplicationsCacheKey,
  type CompanyApplicationRow,
} from '@/lib/companyApplicationsLoad'
import {
  acceptCompanyJobApplication,
  declineCompanyJobApplication,
} from '@/lib/companyApplicantActions'
import { deleteCache } from '@/lib/appCache'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'

type Row = CompanyApplicationRow

type StatusFilter = 'all' | 'pending' | 'accepted' | 'declined'

const FILTERS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'declined', label: 'Declined' },
]

function statusKey(status: string): StatusFilter {
  const s = status.toLowerCase()
  if (s === 'accepted') return 'accepted'
  if (s === 'declined') return 'declined'
  return 'pending'
}

function initial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

function readInitialApplications(): {
  loading: boolean
  allowed: boolean
  proRequired: boolean
  rows: Row[]
} {
  const uid = peekWarmedOverview()?.userId
  if (!uid) return { loading: true, allowed: false, proRequired: false, rows: [] }
  const cached = readCachedCompanyApplications(uid)
  if (!cached) return { loading: true, allowed: false, proRequired: false, rows: [] }
  return {
    loading: false,
    allowed: cached.allowed,
    proRequired: cached.proRequired,
    rows: cached.rows,
  }
}

export default function CompanyApplicationsScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const boot = useRef(readInitialApplications()).current
  const lastFetchedAt = useRef(boot.loading ? 0 : Date.now())
  const [loading, setLoading] = useState(boot.loading)
  const [allowed, setAllowed] = useState(boot.allowed)
  const [proRequired, setProRequired] = useState(boot.proRequired)
  const [rows, setRows] = useState<Row[]>(boot.rows)
  const [filter, setFilter] = useState<StatusFilter>('pending')
  const [busyId, setBusyId] = useState<string | null>(null)

  const counts = useMemo(() => {
    const c = { all: rows.length, pending: 0, accepted: 0, declined: 0 }
    for (const r of rows) c[statusKey(r.status)] += 1
    return c
  }, [rows])

  const visibleRows = useMemo(
    () => (filter === 'all' ? rows : rows.filter((r) => statusKey(r.status) === filter)),
    [rows, filter]
  )

  const applyStatusLocally = useCallback(
    (applicationId: string, nextStatus: string) => {
      setRows((prev) =>
        prev.map((r) => (r.id === applicationId ? { ...r, status: nextStatus } : r))
      )
    },
    []
  )

  const bustCache = useCallback(async () => {
    const user = await getAuthUser()
    if (user) deleteCache(companyApplicationsCacheKey(user.id))
    lastFetchedAt.current = 0
  }, [])

  const openWorkspace = useCallback(
    (row: Row) => {
      const target = row.projectId ? `/project/${row.projectId}` : `/(tabs)/jobs/${row.jobId}`
      router.push(target as Href)
    },
    [router]
  )

  const onAccept = useCallback(
    (row: Row) => {
      if (busyId) return
      Alert.alert(
        'Accept application',
        `Accept ${row.freelancerName} for «${row.jobTitle}»? They'll get access to the project workspace.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Accept',
            onPress: () => {
              void (async () => {
                setBusyId(row.id)
                const prevStatus = row.status
                applyStatusLocally(row.id, 'accepted')
                const res = await acceptCompanyJobApplication({
                  applicationId: row.id,
                  freelancerId: row.freelancerId,
                })
                setBusyId(null)
                if (!res.ok) {
                  applyStatusLocally(row.id, prevStatus)
                  Alert.alert('Could not accept', res.error ?? 'Please try again.')
                  return
                }
                await bustCache()
              })()
            },
          },
        ]
      )
    },
    [busyId, applyStatusLocally, bustCache]
  )

  const onDecline = useCallback(
    (row: Row) => {
      if (busyId) return
      Alert.alert(
        'Decline application',
        `Decline ${row.freelancerName} for «${row.jobTitle}»? They won't get workspace access.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Decline',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                setBusyId(row.id)
                const prevStatus = row.status
                applyStatusLocally(row.id, 'declined')
                const res = await declineCompanyJobApplication(row.id)
                setBusyId(null)
                if (!res.ok) {
                  applyStatusLocally(row.id, prevStatus)
                  Alert.alert('Could not decline', res.error ?? 'Please try again.')
                  return
                }
                await bustCache()
              })()
            },
          },
        ]
      )
    },
    [busyId, applyStatusLocally, bustCache]
  )

  const load = useCallback(async (opts?: { force?: boolean }) => {
    if (
      !opts?.force &&
      lastFetchedAt.current > 0 &&
      Date.now() - lastFetchedAt.current < 30_000
    ) {
      return
    }
    const user = await getAuthUser()
    if (!user) {
      setAllowed(false)
      setRows([])
      setLoading(false)
      router.replace('/login')
      return
    }
    let cached = readCachedCompanyApplications(user.id)
    if (!cached) {
      await hydrateCompanyApplicationsFromDisk(user.id)
      cached = readCachedCompanyApplications(user.id)
    }
    if (cached) {
      setAllowed(cached.allowed)
      setProRequired(cached.proRequired)
      setRows(cached.rows)
      setLoading(false)
    }
    const data = await loadCompanyApplicationsCache(user)
    setAllowed(data.allowed)
    setProRequired(data.proRequired)
    setRows(data.rows)
    cacheCompanyApplications(user.id, data)
    lastFetchedAt.current = Date.now()
    setLoading(false)
  }, [loading, router])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  if (loading) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={styles.loading}>
            <ScreenListSkeleton rows={6} />
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!allowed) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <Pressable
            style={styles.backRow}
            onPress={() => returnToPreviousScreen(router)}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
          <View style={styles.center}>
            <Text style={styles.blockTitle}>Companies only</Text>
            <Text style={styles.blockSub}>Only company accounts can review job applications.</Text>
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (proRequired) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <Pressable
            style={styles.backRow}
            onPress={() => returnToPreviousScreen(router)}
            accessibilityRole="button"
            accessibilityLabel="Tools"
          >
            <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            <Text style={styles.backText}>Tools</Text>
          </Pressable>
          <View style={styles.center}>
            <Text style={styles.blockTitle}>Unlock with Pro</Text>
            <Text style={styles.blockSub}>
              Free includes one job listing per month. Review applicants, accept crew, and manage hiring on Pro.
            </Text>
            <Button label="View Pro plans" onPress={() => router.push('/paywall')} />
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          style={styles.backRow}
          onPress={() => returnToPreviousScreen(router)}
          accessibilityRole="button"
          accessibilityLabel="Tools"
        >
          <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          <Text style={styles.backText}>Tools</Text>
        </Pressable>
        <View style={styles.headerText}>
          <Text style={typeScale.subScreenTitle}>Applications</Text>
          <Text style={styles.count}>{rows.length} total</Text>
        </View>
      </View>

      <View style={styles.filterRow}>
        <Segmented
          options={FILTERS.map((f) => ({
            value: f.id,
            label: counts[f.id] > 0 ? `${f.label} ${counts[f.id]}` : f.label,
          }))}
          value={filter}
          onChange={(value) => setFilter(value as StatusFilter)}
        />
      </View>

      <FlatList
        style={{ flex: 1, marginBottom: tabBarInset }}
        data={visibleRows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            {filter === 'pending'
              ? 'No pending applications. New applicants show up here.'
              : rows.length === 0
                ? 'No applications yet. Post a project to receive applicants.'
                : 'Nothing here for this filter.'}
          </Text>
        }
        renderItem={({ item }) => {
          const sk = statusKey(item.status)
          const isBusy = busyId === item.id
          const tone = sk === 'accepted' ? 'good' : sk === 'pending' ? 'accent' : 'neutral'
          const statusLabel = sk === 'accepted' ? 'Accepted' : sk === 'declined' ? 'Declined' : 'Pending'
          return (
            <View style={styles.item}>
              <Pressable
                style={styles.row}
                accessibilityRole="button"
                accessibilityLabel={item.freelancerName}
                onPress={() => router.push(`/profile/${item.freelancerId}` as Href)}
              >
                {item.avatarUrl ? (
                  <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarPh}>
                    <Text style={styles.avatarLetter}>{initial(item.freelancerName)}</Text>
                  </View>
                )}
                <View style={styles.body}>
                  <Text style={typeScale.rowTitle} numberOfLines={1}>
                    {item.freelancerName}
                  </Text>
                  <Text style={typeScale.rowMeta} numberOfLines={2}>
                    {item.appliedRole ? `${item.appliedRole} · ` : ''}
                    {item.jobTitle}
                  </Text>
                </View>
                <StatusTag label={statusLabel} tone={tone} />
                <ChevronRight size={16} color={color.textDisabled} strokeWidth={ICON_STROKE_LARGE} />
              </Pressable>

              {sk === 'pending' ? (
                <View style={styles.actions}>
                  <Button
                    label={isBusy ? 'Accepting…' : 'Accept'}
                    onPress={() => onAccept(item)}
                    disabled={isBusy}
                    style={styles.actionBtn}
                  />
                  <Button
                    label="Decline"
                    variant="secondary"
                    onPress={() => onDecline(item)}
                    disabled={isBusy}
                    style={styles.actionBtn}
                  />
                </View>
              ) : sk === 'accepted' ? (
                <Button label="Open workspace" variant="secondary" onPress={() => openWorkspace(item)} />
              ) : null}
            </View>
          )
        }}
      />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX, gap: space.section },
  loading: { paddingHorizontal: space.screenX, paddingTop: space.rowY },
  backRow: { minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.rowY },
  backText: { ...typeScale.rowMeta, color: color.text },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingRight: space.screenX,
  },
  headerText: { flex: 1, minWidth: 0 },
  count: typeScale.caption,
  filterRow: { paddingHorizontal: space.screenX, paddingBottom: space.section },
  list: { paddingHorizontal: space.screenX, paddingBottom: space.section, flexGrow: 1 },
  item: {
    gap: space.rowY,
    paddingVertical: space.rowY,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.rowY, minHeight: size.touch },
  avatar: { width: size.avatar, height: size.avatar, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  avatarPh: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: typeScale.tag,
  body: { flex: 1, minWidth: 0, gap: 3 },
  actions: { flexDirection: 'row', gap: space.gap },
  actionBtn: { flex: 1 },
  emptyText: { ...typeScale.rowMeta, textAlign: 'center', paddingVertical: space.section },
  blockTitle: { ...typeScale.subScreenTitle, textAlign: 'center' },
  blockSub: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
})
