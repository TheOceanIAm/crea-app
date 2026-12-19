import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  Image,
  ScrollView,
  Alert,
  TextInput,
  RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { setScreenReturn } from '@/lib/screenReturn'
import { Search, Star } from 'lucide-react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { getAuthUser } from '@/lib/getAuthUser'
import { formatProfileLocationEnglish } from '@/lib/formatProfileLocationEnglish'
import { supabase } from '@/lib/supabase'
import { getCache, setCache } from '@/lib/appCache'
import { hydrateTalentPoolFromDisk, talentPoolCacheKey } from '@/lib/talentPoolPrefetch'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { isCeoProfile, isCompanyProfile, isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { isFreelancerTalentPoolPlan } from '@/lib/freelancerPlan'
import { loadProToolsPlan } from '@/lib/proEntitlement'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { Chip } from '@/components/ui/Chip'
import { Segmented } from '@/components/ui/Segmented'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { ResponsiveScreen } from '@/components/ResponsiveScreen'
import { resolveProfileDisplayName } from '@/lib/resolveProfileDisplayName'
import { isFreelancerProPlanTier } from '@/lib/freelancerPlan'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'

type TalentRow = {
  id: string
  name: string
  headline: string
  location: string
  avatarUrl: string | null
  role: string | null
  skills: string[]
  isPro: boolean
}

type FreelancerDirectoryRow = {
  id: string
  location: string | null
  plan_tier: string | null
}

type Folder = {
  id: string
  name: string
  profileIds: string[]
}

const foldersStorageKey = (uid: string) => `crea_app_talent_pool_folders_v1:${uid}`
const FOLDERS_TABLE = 'talent_pool_folders'
const TALENT_POOL_PAGE_SIZE = 1000
const TALENT_POOL_CACHE_TTL_MS = 60_000

type TalentPoolCache = {
  rows: TalentRow[]
  favoriteProfileIds: string[]
  folders: Folder[]
}

function initial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

function normalizeSkillTokens(raw: string): string[] {
  return raw
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
}

function rowMatchesTalentQuery(row: TalentRow, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const hay = [row.name, row.location, row.headline, ...row.skills].join(' ').toLowerCase()
  return tokens.every((tok) => hay.includes(tok))
}

/**
 * Name search hits profiles directly. The on-screen list can still be a
 * cached first page, and a name past that page would otherwise never match.
 */
async function searchTalentDirectory(options: {
  tokens: string[]
  excludeUserId: string
}): Promise<TalentRow[]> {
  const tokens = options.tokens
    .map((token) => token.trim())
    .filter((token) => token.length >= 2)
    .slice(0, 5)
  if (tokens.length === 0) return []

  let query = supabase
    .from('profiles')
    .select('id, name, email, headline, location, avatar_url, role, skills')
    .neq('id', options.excludeUserId)
    .limit(40)

  for (const token of tokens) {
    const safe = token.replace(/[%_\\]/g, '').trim()
    if (safe.length < 2) continue
    query = query.ilike('name', `%${safe}%`)
  }

  const { data, error } = await query
  if (error || !data?.length) return []

  const profiles = (data as Array<Record<string, unknown>>).filter((row) => {
    const role = String(row.role ?? '').toLowerCase()
    return role !== 'company' && role !== 'ceo'
  })
  const ids = profiles
    .map((row) => String(row.id ?? '').trim())
    .filter((id) => id.length > 0 && id !== options.excludeUserId)
  if (ids.length === 0) return []

  const { data: fpData, error: fpErr } = await supabase
    .from('freelancer_profiles')
    .select('id, location, plan_tier')
    .in('id', ids)
  if (fpErr || !fpData?.length) return []

  const fpRows = fpData as FreelancerDirectoryRow[]
  const inDirectory = new Set(fpRows.map((row) => row.id))
  const visibleProfiles = profiles.filter((row) => inDirectory.has(String(row.id)))
  return buildTalentRows(fpRows, visibleProfiles)
}

async function loadFreelancerDirectoryRows(options: { excludeUserId: string }) {
  const out: FreelancerDirectoryRow[] = []
  const seen = new Set<string>()
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .from('freelancer_profiles')
      .select('id, location, plan_tier')
      .neq('id', options.excludeUserId)
      .order('id', { ascending: true })
      .range(offset, offset + TALENT_POOL_PAGE_SIZE - 1)
    if (error) return { rows: [] as FreelancerDirectoryRow[], error: error.message }
    const chunk = (data ?? []) as unknown as FreelancerDirectoryRow[]
    let added = 0
    for (const row of chunk) {
      const id = typeof row?.id === 'string' ? row.id.trim() : ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push(row)
      added += 1
    }
    if (chunk.length < TALENT_POOL_PAGE_SIZE || added === 0) break
    offset += TALENT_POOL_PAGE_SIZE
  }

  return { rows: out, error: null as string | null }
}

async function loadProfilesForTalentIds(ids: string[]) {
  if (ids.length === 0) return { profiles: [] as Array<Record<string, unknown>>, error: null as string | null }
  const chunkSize = 100
  const chunks: string[][] = []
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize))
  }
  const results = await Promise.all(
    chunks.map((chunk) =>
      supabase
        .from('profiles')
        .select('id, name, email, headline, location, avatar_url, role, skills')
        .in('id', chunk)
        .neq('role', 'company')
        .neq('role', 'ceo')
        .order('name', { ascending: true })
    )
  )
  const profilesOut: Array<Record<string, unknown>> = []
  for (const { data, error } of results) {
    if (error) return { profiles: [] as Array<Record<string, unknown>>, error: error.message }
    profilesOut.push(...((data ?? []) as Array<Record<string, unknown>>))
  }
  return { profiles: profilesOut, error: null as string | null }
}

function buildTalentRows(
  candidates: FreelancerDirectoryRow[],
  profilesOut: Array<Record<string, unknown>>
): TalentRow[] {
  const fpById = new Map<string, FreelancerDirectoryRow>()
  for (const fp of candidates) {
    if (typeof fp.id === 'string' && fp.id.trim()) fpById.set(fp.id.trim(), fp)
  }
  return profilesOut.map((r) => {
    const id = String(r.id)
    const fp = fpById.get(id)
    const url = (r.avatar_url as string | null)?.trim()
    const profileLoc = String(r.location ?? '').trim()
    const fpLoc = fp?.location ? String(fp.location).trim() : ''
    const rawSkills = (r as { skills?: unknown }).skills
    const skills = Array.isArray(rawSkills)
      ? rawSkills.map((x) => String(x ?? '').trim()).filter(Boolean)
      : []
    return {
      id,
      name: resolveProfileDisplayName(r.name as string | null, { email: r.email as string | null }),
      headline: String(r.headline ?? '').trim(),
      location: profileLoc || fpLoc,
      avatarUrl: url && /^https?:\/\//i.test(url) ? url : null,
      role: typeof r.role === 'string' ? r.role : null,
      skills,
      isPro: isFreelancerProPlanTier(fp?.plan_tier),
    }
  })
}

async function loadTalentPoolFavorites(
  userId: string,
  favUi: boolean,
  mode: 'company' | 'freelancer' | null
): Promise<{ favoriteProfileIds: string[]; folders: Folder[] }> {
  if (!favUi || !mode) {
    return { favoriteProfileIds: [], folders: [] }
  }

  let favIds: string[] = []
  try {
    if (mode === 'company') {
      const { data: favRows, error: favErr } = await supabase
        .from('pool_saves')
        .select('freelancer_id')
        .eq('company_id', userId)
        .limit(500)
      if (!favErr && favRows) {
        favIds = favRows
          .map((r) => String((r as { freelancer_id?: string }).freelancer_id ?? '').trim())
          .filter(Boolean)
      }
    } else {
      const { data: favRows, error: favErr } = await supabase
        .from('talent_pool_favorites')
        .select('favorite_profile_id')
        .eq('owner_id', userId)
        .limit(500)
      if (!favErr && favRows) {
        favIds = favRows
          .map((r) => String((r as { favorite_profile_id?: string }).favorite_profile_id ?? '').trim())
          .filter(Boolean)
      }
    }
  } catch {
    /* table may not exist until SQL is deployed */
  }

  let folders: Folder[] = []
  try {
    const raw = await AsyncStorage.getItem(foldersStorageKey(userId))
    let localFolders: Folder[] = []
    if (raw) {
      const parsed = JSON.parse(raw) as Folder[]
      localFolders = (Array.isArray(parsed) ? parsed : [])
        .filter((f) => typeof f?.id === 'string' && typeof f?.name === 'string')
        .map((f) => ({
          id: f.id,
          name: f.name,
          profileIds: Array.isArray(f.profileIds) ? f.profileIds.map((x) => String(x)).filter(Boolean) : [],
        }))
    }
    try {
      const { data: remoteRows, error: remoteErr } = await supabase
        .from(FOLDERS_TABLE)
        .select('id,name,position,profile_ids')
        .eq('owner_id', userId)
        .order('position', { ascending: true })
        .limit(100)
      if (!remoteErr && Array.isArray(remoteRows)) {
        const remoteFolders: Folder[] = remoteRows
          .filter((r) => typeof r?.id === 'string' && typeof r?.name === 'string')
          .map((r) => ({
            id: String(r.id),
            name: String(r.name),
            profileIds: Array.isArray((r as { profile_ids?: unknown }).profile_ids)
              ? ((r as { profile_ids?: unknown[] }).profile_ids ?? []).map((x) => String(x)).filter(Boolean)
              : [],
          }))
        if (remoteFolders.length > 0 || localFolders.length === 0) {
          const localById = new Map(localFolders.map((folder) => [folder.id, folder]))
          const merged = remoteFolders.map((remote) => {
            const local = localById.get(remote.id)
            if (remote.profileIds.length === 0 && local && local.profileIds.length > 0) {
              return { ...remote, profileIds: local.profileIds }
            }
            return remote
          })
          for (const local of localFolders) {
            if (!merged.some((folder) => folder.id === local.id)) merged.push(local)
          }
          localFolders = merged
        }
      }
    } catch {
      // Table missing is fine; local-only remains active.
    }
    folders = localFolders
  } catch {
    folders = []
  }

  return { favoriteProfileIds: favIds, folders }
}

function readInitialTalentPool(): {
  loading: boolean
  rows: TalentRow[]
  favoriteProfileIds: string[]
  folders: Folder[]
} {
  const uid = peekWarmedOverview()?.userId
  if (!uid) return { loading: true, rows: [], favoriteProfileIds: [], folders: [] }
  const cached = getCache<TalentPoolCache>(talentPoolCacheKey(uid))
  if (!cached) return { loading: true, rows: [], favoriteProfileIds: [], folders: [] }
  return {
    loading: false,
    rows: cached.rows,
    favoriteProfileIds: cached.favoriteProfileIds,
    folders: cached.folders,
  }
}

export default function TalentPoolScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const boot = useRef(readInitialTalentPool()).current
  const [loading, setLoading] = useState(boot.loading)
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [showFavoriteUi, setShowFavoriteUi] = useState(false)
  const [favoriteMode, setFavoriteMode] = useState<'company' | 'freelancer' | null>(null)
  const [rows, setRows] = useState<TalentRow[]>(boot.rows)
  const [favoriteProfileIds, setFavoriteProfileIds] = useState<string[]>(boot.favoriteProfileIds)
  const [folders, setFolders] = useState<Folder[]>(boot.folders)
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [showNewFolderInput, setShowNewFolderInput] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null)
  const [renameFolderName, setRenameFolderName] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [skillsQuery, setSkillsQuery] = useState('')
  const [remoteRows, setRemoteRows] = useState<TalentRow[]>([])
  const [remoteSearchPending, setRemoteSearchPending] = useState(false)
  const [listFilter, setListFilter] = useState<'all' | 'favorites'>('all')
  const [proOnly, setProOnly] = useState(false)
  const [meId, setMeId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const realtimeReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const load = useCallback(async (opts?: { force?: boolean }) => {
    setLoadError(null)
    const user = await getAuthUser()
    if (!user) {
      setAllowed(false)
      setRows([])
      setLoading(false)
      router.replace('/login')
      return
    }
    setMeId(user.id)

    // Paint from mem/disk before role gate so the list isn't blocked on auth round-trips.
    const cacheKey = talentPoolCacheKey(user.id)
    if (!opts?.force) {
      let cached = getCache<TalentPoolCache>(cacheKey)
      if (!cached) {
        await hydrateTalentPoolFromDisk(user.id)
        cached = getCache<TalentPoolCache>(cacheKey)
      }
      if (cached) {
        setRows(cached.rows)
        setFavoriteProfileIds(cached.favoriteProfileIds)
        setFolders(cached.folders)
        setAllowed(true)
        setLoading(false)
      }
    }

    const { data: p } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    const role = resolveAppRole(p?.role, user)
    const plan = await loadProToolsPlan(user.id)
    const canViewTalentPool =
      isCompanyProfile(role) ||
      isCeoProfile(role) ||
      (isFreelancerProfile(role) && isFreelancerTalentPoolPlan(plan))
    if (!canViewTalentPool) {
      setAllowed(false)
      setShowFavoriteUi(false)
      setFavoriteMode(null)
      setFavoriteProfileIds([])
      setFolders([])
      setRows([])
      setLoading(false)
      return
    }
    setAllowed(true)
    const favUi = isCompanyProfile(role) || (isFreelancerProfile(role) && isFreelancerTalentPoolPlan(plan))
    setShowFavoriteUi(favUi)
    const mode: 'company' | 'freelancer' | null = isCompanyProfile(role)
      ? 'company'
      : isFreelancerProfile(role) && isFreelancerTalentPoolPlan(plan)
        ? 'freelancer'
        : null
    setFavoriteMode(mode)

    const [{ rows: fpRows, error: fpErr }, favoritesPayload] = await Promise.all([
      loadFreelancerDirectoryRows({
        excludeUserId: user.id,
      }),
      loadTalentPoolFavorites(user.id, favUi, mode),
    ])

    setFavoriteProfileIds(favoritesPayload.favoriteProfileIds)
    setFolders(favoritesPayload.folders)

    if (fpErr) {
      setLoadError(fpErr)
      setRows([])
    } else {
      const candidates = fpRows ?? []
      const ids = [
        ...new Set(
          candidates
            .map((r) => (typeof r.id === 'string' ? r.id.trim() : ''))
            .filter((x) => x.length > 0)
        ),
      ]
      if (ids.length === 0) {
        setRows([])
        setCache(cacheKey, { rows: [], favoriteProfileIds: favoritesPayload.favoriteProfileIds, folders: favoritesPayload.folders }, TALENT_POOL_CACHE_TTL_MS)
      } else {
        const { profiles: profilesOut, error: profilesErr } = await loadProfilesForTalentIds(ids)
        if (profilesErr) {
          setLoadError(profilesErr)
          setRows([])
        } else {
          const nextRows = buildTalentRows(candidates, profilesOut)
          setRows(nextRows)
          setCache(
            cacheKey,
            {
              rows: nextRows,
              favoriteProfileIds: favoritesPayload.favoriteProfileIds,
              folders: favoritesPayload.folders,
            },
            TALENT_POOL_CACHE_TTL_MS
          )
        }
      }
    }
    setLoading(false)
  }, [router])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load])
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await load({ force: true })
    } finally {
      setRefreshing(false)
    }
  }, [load])

  useFocusEffect(
    useCallback(() => {
      const scheduleReload = () => {
        if (realtimeReloadTimerRef.current) clearTimeout(realtimeReloadTimerRef.current)
        realtimeReloadTimerRef.current = setTimeout(() => {
          void load()
          realtimeReloadTimerRef.current = null
        }, 450)
      }

      const channel = supabase
        .channel('talent-pool-live')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'freelancer_profiles' },
          scheduleReload
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'profiles', filter: 'role=eq.freelancer' },
          scheduleReload
        )
        .subscribe()

      return () => {
        if (realtimeReloadTimerRef.current) {
          clearTimeout(realtimeReloadTimerRef.current)
          realtimeReloadTimerRef.current = null
        }
        void supabase.removeChannel(channel)
      }
    }, [load])
  )

  const skillsTokens = useMemo(() => normalizeSkillTokens(skillsQuery), [skillsQuery])
  const searchGenRef = useRef(0)

  useEffect(() => {
    const tokens = skillsTokens.filter((token) => token.length >= 2)
    if (!meId || tokens.length === 0) {
      searchGenRef.current += 1
      setRemoteRows([])
      setRemoteSearchPending(false)
      return
    }

    const gen = ++searchGenRef.current
    setRemoteSearchPending(true)
    const timer = setTimeout(() => {
      void searchTalentDirectory({ tokens, excludeUserId: meId }).then((found) => {
        if (searchGenRef.current !== gen) return
        setRemoteRows(found)
        setRemoteSearchPending(false)
      })
    }, 280)

    return () => clearTimeout(timer)
  }, [skillsTokens, meId])

  const displayRows = useMemo(() => {
    const source =
      skillsTokens.length === 0
        ? rows
        : (() => {
            const byId = new Map<string, TalentRow>()
            for (const row of rows) byId.set(row.id, row)
            for (const row of remoteRows) if (!byId.has(row.id)) byId.set(row.id, row)
            return [...byId.values()]
          })()
    let out = source.filter((r) => rowMatchesTalentQuery(r, skillsTokens))
    if (proOnly) out = out.filter((r) => r.isPro)
    if (listFilter === 'favorites' && showFavoriteUi) {
      const set = new Set(favoriteProfileIds)
      out = out.filter((r) => set.has(r.id))
    }
    if (activeFolderId && showFavoriteUi) {
      const folder = folders.find((f) => f.id === activeFolderId)
      const folderSet = new Set((folder?.profileIds ?? []).map((id) => id.trim()))
      out = out.filter((r) => folderSet.has(r.id))
    }
    return out
  }, [rows, remoteRows, skillsTokens, proOnly, listFilter, favoriteProfileIds, showFavoriteUi, activeFolderId, folders])

  const persistFolders = useCallback(
    async (nextFolders: Folder[]) => {
      if (!meId) return
      await AsyncStorage.setItem(foldersStorageKey(meId), JSON.stringify(nextFolders))
      // Optional sync: no-op when table doesn't exist.
      try {
        await supabase.from(FOLDERS_TABLE).delete().eq('owner_id', meId)
        if (nextFolders.length > 0) {
          const payload = nextFolders.map((f, idx) => ({
            owner_id: meId,
            id: f.id,
            name: f.name,
            position: idx,
            profile_ids: f.profileIds,
          }))
          await supabase.from(FOLDERS_TABLE).upsert(payload, { onConflict: 'owner_id,id' })
        }
      } catch {
        // Keep local behavior if remote sync isn't available.
      }
    },
    [meId]
  )

  const toggleFavorite = useCallback(
    async (profileId: string) => {
      if (!meId || !showFavoriteUi) return
      const isFav = favoriteProfileIds.includes(profileId)
      try {
        if (isFav) {
          const { error } =
            favoriteMode === 'company'
              ? await supabase.from('pool_saves').delete().eq('company_id', meId).eq('freelancer_id', profileId)
              : await supabase
                  .from('talent_pool_favorites')
                  .delete()
                  .eq('owner_id', meId)
                  .eq('favorite_profile_id', profileId)
          if (error) throw error
          setFavoriteProfileIds((prev) => prev.filter((id) => id !== profileId))
          const nextFolders = folders.map((f) => ({ ...f, profileIds: f.profileIds.filter((id) => id !== profileId) }))
          setFolders(nextFolders)
          void persistFolders(nextFolders)
        } else {
          const { error } =
            favoriteMode === 'company'
              ? await supabase.from('pool_saves').upsert(
                  { company_id: meId, freelancer_id: profileId },
                  { onConflict: 'company_id,freelancer_id' }
                )
              : await supabase.from('talent_pool_favorites').insert({
                  owner_id: meId,
                  favorite_profile_id: profileId,
                })
          if (error) throw error
          setFavoriteProfileIds((prev) => [...prev, profileId])
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Could not update favorite'
        Alert.alert('Favorites', msg)
      }
    },
    [meId, showFavoriteUi, favoriteProfileIds, favoriteMode, folders, persistFolders]
  )

  const createFolder = useCallback(async () => {
    const name = newFolderName.trim()
    if (!name || !meId) return
    const nextFolders = [...folders, { id: `${Date.now()}`, name, profileIds: [] }]
    setFolders(nextFolders)
    setNewFolderName('')
    setShowNewFolderInput(false)
    await persistFolders(nextFolders)
  }, [folders, newFolderName, meId, persistFolders])

  const renameFolder = useCallback(async () => {
    const name = renameFolderName.trim()
    if (!name || !renamingFolderId) return
    const nextFolders = folders.map((f) => (f.id === renamingFolderId ? { ...f, name } : f))
    setFolders(nextFolders)
    setRenamingFolderId(null)
    setRenameFolderName('')
    await persistFolders(nextFolders)
  }, [folders, renameFolderName, renamingFolderId, persistFolders])

  const deleteFolder = useCallback(
    async (folderId: string) => {
      const nextFolders = folders.filter((f) => f.id !== folderId)
      setFolders(nextFolders)
      if (activeFolderId === folderId) setActiveFolderId(null)
      await persistFolders(nextFolders)
    },
    [folders, activeFolderId, persistFolders]
  )

  const moveFolder = useCallback(
    async (folderId: string, dir: -1 | 1) => {
      const idx = folders.findIndex((f) => f.id === folderId)
      const to = idx + dir
      if (idx < 0 || to < 0 || to >= folders.length) return
      const next = [...folders]
      const [item] = next.splice(idx, 1)
      next.splice(to, 0, item)
      setFolders(next)
      await persistFolders(next)
    },
    [folders, persistFolders]
  )

  const toggleFolderMembership = useCallback(
    async (folderId: string, profileId: string) => {
      const nextFolders = folders.map((f) => {
        if (f.id !== folderId) return f
        const has = f.profileIds.includes(profileId)
        return { ...f, profileIds: has ? f.profileIds.filter((id) => id !== profileId) : [...f.profileIds, profileId] }
      })
      setFolders(nextFolders)
      await persistFolders(nextFolders)
    },
    [folders, persistFolders]
  )

  if (allowed === null || loading) {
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
          <ResponsiveScreen>
            <View style={styles.center}>
              <Text style={styles.blockTitle}>Talent pool</Text>
              <Text style={styles.blockSub}>
                Only available for Pro users. Upgrade to browse freelancers, save favorites, and search by name, location, or skill.
              </Text>
            </View>
          </ResponsiveScreen>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  const filterOptions = showFavoriteUi
    ? [
        { value: 'all', label: 'All' },
        { value: 'favorites', label: 'Favorites' },
      ]
    : [{ value: 'all', label: 'All' }]

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ResponsiveScreen>
      <View style={styles.header}>
        <Text style={typeScale.screenTitle}>Talent pool</Text>
      </View>

      {rows.length > 0 ? (
        <View style={styles.filterBlock}>
          <View style={styles.search}>
            <Search size={18} color={color.textMuted} strokeWidth={ICON_STROKE_LARGE} />
            <TextInput
              style={[styles.searchInput, typeScale.body]}
              value={skillsQuery}
              onChangeText={setSkillsQuery}
              placeholder="Name, location, or skill"
              placeholderTextColor={color.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              accessibilityLabel="Search talent"
            />
          </View>
          <View style={styles.filterTools}>
            <View style={styles.segmentGrow}>
              <Segmented
                options={filterOptions}
                value={showFavoriteUi ? listFilter : 'all'}
                onChange={(value) => setListFilter(value as 'all' | 'favorites')}
              />
            </View>
            <Chip label="Pro" selected={proOnly} onPress={() => setProOnly((v) => !v)} />
          </View>
          {showFavoriteUi ? (
            <View style={styles.folderBlock}>
              <Text style={typeScale.label}>Folders</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                <Chip label="All folders" selected={activeFolderId === null} onPress={() => setActiveFolderId(null)} />
                {folders.map((f) => (
                  <Chip
                    key={f.id}
                    label={`${f.name} (${f.profileIds.length})`}
                    selected={activeFolderId === f.id}
                    onPress={() => setActiveFolderId(f.id)}
                  />
                ))}
                <Chip label="New folder" onPress={() => setShowNewFolderInput((v) => !v)} />
              </ScrollView>
              {showNewFolderInput ? (
                <View style={styles.inline}>
                  <TextInput
                    style={[styles.searchInput, styles.inlineInput, typeScale.body]}
                    value={newFolderName}
                    onChangeText={setNewFolderName}
                    placeholder="Folder name"
                    placeholderTextColor={color.textMuted}
                    accessibilityLabel="Folder name"
                  />
                  <Chip label="Create" accessibilityLabel="Create folder" onPress={() => void createFolder()} />
                </View>
              ) : null}
              {folders.length > 0 ? (
                <View style={styles.manage}>
                  {folders.map((f, i) => (
                    <View key={`manage:${f.id}`} style={styles.manageRow}>
                      {renamingFolderId === f.id ? (
                        <>
                          <TextInput
                            style={[styles.searchInput, styles.inlineInput, typeScale.body]}
                            value={renameFolderName}
                            onChangeText={setRenameFolderName}
                            placeholder="Rename folder"
                            placeholderTextColor={color.textMuted}
                            accessibilityLabel="Rename folder"
                          />
                          <Chip label="Save" selected onPress={() => void renameFolder()} />
                        </>
                      ) : (
                        <>
                          <Pressable
                            style={styles.folderName}
                            onPress={() => setActiveFolderId(f.id)}
                            accessibilityRole="button"
                            accessibilityLabel={`Open folder ${f.name}`}
                          >
                            <Text style={activeFolderId === f.id ? styles.folderNameOn : typeScale.rowTitle} numberOfLines={1}>
                              {f.name}
                            </Text>
                          </Pressable>
                          <Chip label="Up" accessibilityLabel={`Move ${f.name} up`} onPress={i === 0 ? undefined : () => moveFolder(f.id, -1)} />
                          <Chip label="Down" accessibilityLabel={`Move ${f.name} down`} onPress={i === folders.length - 1 ? undefined : () => moveFolder(f.id, 1)} />
                          <Chip
                            label="Rename"
                            onPress={() => {
                              setRenamingFolderId(f.id)
                              setRenameFolderName(f.name)
                            }}
                          />
                          <Chip label="Delete" onPress={() => void deleteFolder(f.id)} />
                        </>
                      )}
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {loadError ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{loadError}</Text>
          <Text style={styles.bannerHint}>Try again in a moment.</Text>
        </View>
      ) : null}

      <FlatList
        style={styles.listFlex}
        data={displayRows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.list, { paddingBottom: tabBarInset + space.section }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        extraData={skillsQuery}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.accent} />}
        ListEmptyComponent={
          !loadError ? (
            <Text style={styles.empty}>
              {remoteSearchPending && skillsTokens.length > 0
                ? 'Searching…'
                : activeFolderId
                  ? 'No freelancers in this folder.'
                : rows.length === 0
                ? 'No freelancers found yet.'
                : listFilter === 'favorites'
                  ? 'No favorites match this search.'
                  : proOnly && skillsTokens.length > 0
                    ? 'No Pro freelancers match this search.'
                    : proOnly
                      ? 'No Pro freelancers in the pool right now.'
                      : skillsTokens.length > 0
                    ? 'No freelancers match this search.'
                    : 'No freelancers match these filters.'}
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const isFav = favoriteProfileIds.includes(item.id)
          const place = item.location ? formatProfileLocationEnglish(item.location) : ''
          const meta = [item.role, place].filter(Boolean).join(' · ')
          return (
            <View style={styles.cardRow}>
              <Pressable
                style={styles.cardMain}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                onPress={() => {
                  setScreenReturn('/(tabs)/talent-pool')
                  router.push(`/profile/${item.id}` as Href)
                }}
              >
                {item.avatarUrl ? (
                  <Image source={{ uri: item.avatarUrl }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarPh}>
                    <Text style={styles.avatarLetter}>{initial(item.name)}</Text>
                  </View>
                )}
                <View style={styles.meta}>
                  <View style={styles.nameRow}>
                    <Text style={typeScale.rowTitle} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.isPro ? <Text style={styles.proPill}>Pro</Text> : null}
                  </View>
                  {item.headline ? (
                    <Text style={typeScale.rowMeta} numberOfLines={1}>
                      {item.headline}
                    </Text>
                  ) : null}
                  {meta ? (
                    <Text style={typeScale.caption} numberOfLines={1}>
                      {meta}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
              {showFavoriteUi ? (
                <View style={styles.favCol}>
                  <Pressable
                    style={styles.starBtn}
                    onPress={() => void toggleFavorite(item.id)}
                    hitSlop={space.rowY}
                    accessibilityRole="button"
                    accessibilityLabel={isFav ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    <Star
                      size={20}
                      color={isFav ? color.accent : color.textDisabled}
                      strokeWidth={ICON_STROKE_LARGE}
                      fill={isFav ? color.accent : 'transparent'}
                    />
                  </Pressable>
                  {isFav && folders.length > 0 ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                      {folders.map((f) => (
                        <Chip
                          key={`${item.id}:${f.id}`}
                          label={f.name}
                          selected={f.profileIds.includes(item.id)}
                          onPress={() => void toggleFolderMembership(f.id, item.id)}
                        />
                      ))}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}
            </View>
          )
        }}
      />
      </ResponsiveScreen>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  loading: { paddingHorizontal: space.screenX, paddingTop: space.rowY },
  header: { paddingHorizontal: space.screenX, paddingTop: space.screenTop, gap: space.gap },
  subtitle: typeScale.rowMeta,
  filterBlock: { paddingHorizontal: space.screenX, marginTop: space.section, gap: space.section },
  search: {
    minHeight: size.field,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    paddingHorizontal: space.rowY,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  searchInput: { flex: 1, color: color.text, paddingVertical: space.rowY },
  filterTools: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  segmentGrow: { flex: 1, minWidth: 0 },
  folderBlock: { gap: space.gap },
  chipRow: { flexDirection: 'row', gap: space.gap, alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  inlineInput: { minHeight: size.field },
  manage: { gap: space.gap },
  manageRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.gap },
  folderName: { flexGrow: 1, flexBasis: 120, minHeight: size.touch, justifyContent: 'center' },
  folderNameOn: { ...typeScale.rowTitle, color: color.text },
  listFlex: { flex: 1 },
  list: { paddingHorizontal: space.screenX, flexGrow: 1 },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: color.line,
    gap: space.gap,
  },
  cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.rowY, paddingVertical: space.rowY, minWidth: 0 },
  favCol: { alignItems: 'flex-end', gap: space.gap, maxWidth: 160 },
  starBtn: { minWidth: size.touch, minHeight: size.touch, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: size.avatar, height: size.avatar, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  avatarPh: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: typeScale.tag,
  meta: { flex: 1, minWidth: 0, gap: 3 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minWidth: 0 },
  proPill: {
    ...typeScale.tag,
    color: color.textOnGlass,
    borderWidth: 1,
    borderColor: color.lineOnGlass,
    borderRadius: radius.tile,
    paddingHorizontal: space.gap,
    overflow: 'hidden',
  },
  empty: { ...typeScale.rowMeta, textAlign: 'center', marginTop: space.section },
  blockTitle: { ...typeScale.subScreenTitle, textAlign: 'center', marginBottom: space.gap },
  blockSub: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
  banner: {
    marginHorizontal: space.screenX,
    marginTop: space.rowY,
    padding: space.rowY,
    borderRadius: radius.block,
    backgroundColor: color.warnFill,
    borderWidth: 1,
    borderColor: color.warnBorder,
    gap: space.gap,
  },
  bannerText: { ...typeScale.rowMeta, color: color.warn },
  bannerHint: typeScale.caption,
})
