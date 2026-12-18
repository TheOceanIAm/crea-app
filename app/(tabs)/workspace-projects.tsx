import { useCallback, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
  Linking,
  SectionList,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { KeyboardFormModal } from '@/components/KeyboardFormModal'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { ICON_STROKE_TAB } from '@/lib/iconTheme'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { GlassCard } from '@/components/ui/GlassCard'
import { ListRow } from '@/components/ui/ListRow'
import { PillButton } from '@/components/ui/PillButton'
import { Button } from '@/components/ui/Button'
import { Chip } from '@/components/ui/Chip'
import { Field } from '@/components/ui/Field'
import { StatusTag } from '@/components/ui/StatusTag'
import { Segmented } from '@/components/ui/Segmented'
import { SectionLabel } from '@/components/ui/SectionLabel'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { getAuthUser } from '@/lib/getAuthUser'
import { createPrivateWorkspaceProject } from '@/lib/createPrivateWorkspaceProject'
import { resolveActingCompanyId } from '@/lib/companyAccount'
import {
  JOB_LISTING_BUDGET_TYPES,
  parseJobListingBudgetInput,
  type JobListingBudgetType,
} from '@/lib/jobListingBudget'
import { deleteCompanyJob } from '@/lib/deleteCompanyJob'
import { deletePrivateWorkspaceProject } from '@/lib/deletePrivateWorkspaceProject'
import { supabase } from '@/lib/supabase'
import { canFreelancerCreatePrivateProjects } from '@/lib/freelancerPlan'
import { loadProToolsPlan } from '@/lib/proEntitlement'
import {
  cacheWorkspaceProjects,
  hydrateWorkspaceProjectsFromDisk,
  loadWorkspaceProjectsCache,
  persistWorkspaceProjectsToDisk,
  readCachedWorkspaceProjects,
} from '@/lib/workspaceProjectsLoad'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { runTimed } from '@/lib/perfMarks'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'
import { ResponsiveScreen } from '@/components/ResponsiveScreen'
import { prefetchProjectShell } from '@/lib/projectShellCache'

type ListingKind = 'private' | 'customer'

type ProjectListing = {
  id: string
  kind: ListingKind
  title: string
  /** Customer company name, or optional solo client label */
  subtitle: string | null
  budgetLine: string
  logoUrl: string
  statusLabel: string
  updatedAt: string | null
  categoryLabel: string
  isArchived: boolean
  /** Customer jobs: native workspace (`/project/:id`); set when `projects.job_id` exists */
  workspaceProjectId?: string | null
}

type WorkspaceProject = {
  id: string
  job_id: string | null
  title: string
  status: string | null
  updated_at: string | null
  brief_ai_context: string | null
  workspace_summary: string | null
  brief_ai_outputs: Record<string, unknown> | null
}

function sentenceStatus(label: string): string {
  const text = label.trim().toLowerCase()
  if (!text) return ''
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function statusTone(label: string): 'good' | 'accent' | 'neutral' {
  if (label === 'ACTIVE' || label === 'COMPLETED') return 'good'
  if (label === 'RECRUITING') return 'accent'
  return 'neutral'
}

function fmtDate(v: string | null): string {
  if (!v) return '—'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

type ListingSection = {
  title: string
  subtitle: string
  data: ProjectListing[]
}

function readInitialWorkspaceProjects(): {
  listings: ProjectListing[]
  archivedListings: ProjectListing[]
  canCreatePrivate: boolean
  viewerRole: 'freelancer' | 'company' | null
  loading: boolean
} {
  const uid = peekWarmedOverview()?.userId
  if (!uid) {
    return { listings: [], archivedListings: [], canCreatePrivate: false, viewerRole: null, loading: true }
  }
  const cached = readCachedWorkspaceProjects(uid)
  if (!cached) {
    return { listings: [], archivedListings: [], canCreatePrivate: false, viewerRole: null, loading: true }
  }
  return {
    listings: cached.listings,
    archivedListings: cached.archivedListings,
    canCreatePrivate: cached.canCreatePrivate,
    viewerRole: cached.viewerRole,
    loading: false,
  }
}

export default function WorkspaceProjectsScreen() {
  const router = useRouter()
  const { create: createParam } = useLocalSearchParams<{ create?: string }>()
  const tabBarInset = useFloatingTabBarBottomInset()
  const boot = useRef(readInitialWorkspaceProjects()).current
  const hasLoadedRef = useRef(!boot.loading)
  const lastLoadedAtRef = useRef(boot.loading ? 0 : Date.now())
  const RELOAD_COOLDOWN_MS = 15000
  const [loading, setLoading] = useState(boot.loading)
  const [allowed, setAllowed] = useState<boolean | null>(boot.viewerRole ? true : null)
  const [denyKind, setDenyKind] = useState<'role' | null>(null)
  const [canCreatePrivate, setCanCreatePrivate] = useState(boot.canCreatePrivate)
  const [listings, setListings] = useState<ProjectListing[]>(boot.listings)
  const [archivedListings, setArchivedListings] = useState<ProjectListing[]>(boot.archivedListings)
  const [error, setError] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [budgetType, setBudgetType] = useState<JobListingBudgetType>('negotiable')
  const [budgetAmount, setBudgetAmount] = useState('')
  const [budgetCurrency, setBudgetCurrency] = useState('EUR')
  const [durationAmount, setDurationAmount] = useState('')
  const [durationUnit, setDurationUnit] = useState<'hours' | 'days' | 'weeks' | 'months' | 'ongoing' | ''>('')
  const [creating, setCreating] = useState(false)
  const [actingId, setActingId] = useState<string | null>(null)
  const [editOpen, setEditOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [editJobId, setEditJobId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editOutputs, setEditOutputs] = useState<Record<string, unknown>>({})
  const [segment, setSegment] = useState<'active' | 'completed' | 'archived'>('active')
  const [viewerRole, setViewerRole] = useState<'freelancer' | 'company' | null>(boot.viewerRole)

  const load = useCallback(async (opts?: { force?: boolean }) => {
    const now = Date.now()
    if (!opts?.force && hasLoadedRef.current && now - lastLoadedAtRef.current < RELOAD_COOLDOWN_MS) {
      return
    }
    const timed = await runTimed('workspace-projects.load', async () => {
      setError(null)
      const user = await getAuthUser()
      if (!user) {
        setAllowed(false)
        setListings([])
        setLoading(false)
        router.replace('/login')
        return { active: 0, archived: 0 }
      }

      // Instant paint from mem/disk while we revalidate in the background.
      let hydratedCache = false
      if (!opts?.force) {
        let wc = readCachedWorkspaceProjects(user.id)
        if (!wc) {
          await hydrateWorkspaceProjectsFromDisk(user.id)
          wc = readCachedWorkspaceProjects(user.id)
        }
        if (wc && Array.isArray(wc.listings) && Array.isArray(wc.archivedListings)) {
          setAllowed(true)
          setDenyKind(null)
          setViewerRole(wc.viewerRole)
          setCanCreatePrivate(wc.canCreatePrivate)
          setListings(wc.listings)
          setArchivedListings(wc.archivedListings)
          setLoading(false)
          hydratedCache = true
        }
      }
      if (!hydratedCache && !hasLoadedRef.current) setLoading(true)

      const res = await loadWorkspaceProjectsCache(user)
      if (!res) {
        setAllowed(false)
        setDenyKind('role')
        setListings([])
        setArchivedListings([])
        setLoading(false)
        return { active: 0, archived: 0 }
      }

      setAllowed(true)
      setDenyKind(null)
      setViewerRole(res.viewerRole)
      setCanCreatePrivate(res.canCreatePrivate)
      setListings(res.listings)
      setArchivedListings(res.archivedListings)
      cacheWorkspaceProjects(user.id, res)
      void persistWorkspaceProjectsToDisk(user.id, res)
      setLoading(false)
      hasLoadedRef.current = true
      lastLoadedAtRef.current = Date.now()
      return { active: res.listings.length, archived: res.archivedListings.length }
    })
    if (__DEV__) {
      console.log(
        `[perf] workspace-projects.rows: active=${timed.value?.active ?? 0} archived=${timed.value?.archived ?? 0}`
      )
    }
  }, [router])

  useFocusEffect(
    useCallback(() => {
      // Cache-first revalidate; force only after mutations / pull-to-refresh.
      void load()
    }, [load])
  )

  useFocusEffect(
    useCallback(() => {
      if (createParam !== '1') return
      setCreateOpen(true)
      router.setParams({ create: undefined })
    }, [createParam, router])
  )

  const listingSections = useMemo<ListingSection[]>(() => {
    if (viewerRole !== 'freelancer') {
      return [{ title: '', subtitle: '', data: listings }]
    }
    const completed = listings.filter((x) => x.statusLabel === 'COMPLETED')
    const jobs = listings.filter((x) => x.kind === 'customer' && x.statusLabel !== 'COMPLETED')
    const priv = listings.filter((x) => x.kind === 'private' && x.statusLabel !== 'COMPLETED')
    const sections: ListingSection[] = []
    if (jobs.length > 0) {
      sections.push({
        title: 'Customer jobs',
        subtitle: 'Bookings with client companies — open the job workspace.',
        data: jobs,
      })
    }
    if (priv.length > 0) {
      sections.push({
        title: 'Private workspaces',
        subtitle: 'Projects you created yourself — full edit, archive, and delete.',
        data: priv,
      })
    }
    if (completed.length > 0) {
      sections.push({
        title: 'Completed',
        subtitle: 'Finished projects stay here so you can still open files, call sheets, and the workspace.',
        data: completed,
      })
    }
    return sections.length > 0 ? sections : [{ title: '', subtitle: '', data: [] }]
  }, [viewerRole, listings])

  const visibleSections = useMemo(() => {
    if (segment === 'archived') {
      return archivedListings.length
        ? [{ title: 'Archived', subtitle: '', data: archivedListings }]
        : []
    }
    if (segment === 'completed') {
      const completed = listings.filter((item) => item.statusLabel === 'COMPLETED')
      return completed.length ? [{ title: 'Completed', subtitle: '', data: completed }] : []
    }
    return listingSections
      .map((section) => ({
        ...section,
        data: section.data.filter((item) => item.statusLabel !== 'COMPLETED' && !item.isArchived),
      }))
      .filter((section) => section.data.length > 0)
      .flatMap((section) => {
        if (section.title) return [section]
        const privateWork = section.data.filter((item) => item.kind === 'private')
        const publicListings = section.data.filter((item) => item.kind !== 'private')
        const parts: ListingSection[] = []
        if (privateWork.length) {
          parts.push({ title: 'Private workspaces', subtitle: '', data: privateWork })
        }
        if (publicListings.length) {
          parts.push({ title: 'Listings', subtitle: '', data: publicListings })
        }
        return parts
      })
  }, [segment, listingSections, listings, archivedListings])

  const heroId = visibleSections[0]?.data[0]?.id ?? null

  const resetCreateForm = () => {
    setTitle('')
    setNotes('')
    setBudgetType('negotiable')
    setBudgetAmount('')
    setBudgetCurrency('EUR')
    setDurationAmount('')
    setDurationUnit('')
  }

  const onCreate = async () => {
    const t = title.trim()
    if (!t || creating) return
    const budgetParsed = parseJobListingBudgetInput({
      budgetType,
      budgetAmount,
      budgetCurrency,
    })
    if (!budgetParsed.ok) {
      Alert.alert('Budget', budgetParsed.error)
      return
    }
    const u = await getAuthUser()
    if (!u) {
      Alert.alert('Projects', 'Please sign in again.')
      return
    }
    const isCompany = viewerRole === 'company'
    if (!isCompany) {
      if (!canFreelancerCreatePrivateProjects(await loadProToolsPlan(u.id))) {
        Alert.alert('Projects', 'Creating lead-owned private workspaces requires Pro or Workspace. Upgrade on the web.')
        return
      }
    }
    const ownerCompanyId = isCompany ? (await resolveActingCompanyId(u.id)) ?? u.id : u.id
    setCreating(true)
    setError(null)
    const durationCount = Number.parseInt(durationAmount.trim(), 10)
    const duration =
      durationUnit === 'ongoing'
        ? 'Ongoing'
        : durationUnit && Number.isFinite(durationCount) && durationCount > 0
          ? `${durationCount} ${durationCount === 1 ? durationUnit.slice(0, -1) : durationUnit}`
          : null
    const result = await createPrivateWorkspaceProject(supabase, ownerCompanyId, {
      title: t,
      notes: notes.trim() || undefined,
      budget_type: budgetParsed.budget_type,
      budget_amount: budgetParsed.budget_amount,
      budget_currency: budgetParsed.budget_currency,
      duration,
    })
    setCreating(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setCreateOpen(false)
    resetCreateForm()
    router.push(`/project/${result.projectId}` as Href)
  }

  const openListing = (item: ProjectListing) => {
    if (item.kind === 'private') {
      prefetchProjectShell(item.id)
      router.push(`/project/${item.id}` as Href)
    } else if (item.workspaceProjectId) {
      prefetchProjectShell(item.workspaceProjectId)
      router.push(`/project/${item.workspaceProjectId}` as Href)
    } else {
      router.push(`/(tabs)/jobs/${item.id}` as Href)
    }
  }

  const fetchProjectForEdit = async (projectId: string): Promise<WorkspaceProject | null> => {
    const { data, error: qErr } = await supabase
      .from('projects')
      .select('id, job_id, title, status, updated_at, brief_ai_context, brief_ai_outputs')
      .eq('id', projectId)
      .maybeSingle()
    if (qErr || !data) return null
    const outputs =
      data.brief_ai_outputs && typeof data.brief_ai_outputs === 'object'
        ? (data.brief_ai_outputs as Record<string, unknown>)
        : {}
    const ws =
      typeof outputs.workspace_summary === 'string' ? outputs.workspace_summary : ''
    return {
      id: String(data.id),
      job_id: typeof data.job_id === 'string' ? data.job_id : null,
      title: String(data.title ?? '').trim(),
      status: typeof data.status === 'string' ? data.status : null,
      updated_at: typeof data.updated_at === 'string' ? data.updated_at : null,
      brief_ai_context: typeof data.brief_ai_context === 'string' ? data.brief_ai_context : null,
      workspace_summary: ws,
      brief_ai_outputs: outputs,
    }
  }

  const openEdit = async (item: ProjectListing) => {
    if (item.kind !== 'private') return
    const row = await fetchProjectForEdit(item.id)
    if (!row) {
      Alert.alert('Projects', 'Could not load project for editing.')
      return
    }
    setEditId(row.id)
    setEditJobId(row.job_id)
    setEditTitle(row.title)
    setEditNotes(row.workspace_summary ?? row.brief_ai_context ?? '')
    setEditOutputs(row.brief_ai_outputs ?? {})
    setEditOpen(true)
  }

  const saveEdit = async () => {
    const t = editTitle.trim()
    if (!editId || !t || actingId) return
    setActingId(editId)
    setError(null)
    const { error: updErr } = await supabase
      .from('projects')
      .update({
        title: t,
        brief_ai_context: editNotes.trim() || null,
        brief_ai_outputs: { ...editOutputs, workspace_summary: editNotes.trim() || '' },
      })
      .eq('id', editId)
    if (!updErr && editJobId) {
      await supabase.from('jobs').update({ title: t }).eq('id', editJobId)
    }
    setActingId(null)
    if (updErr) {
      setError(updErr.message)
      return
    }
    setEditOpen(false)
    setEditId(null)
    setEditJobId(null)
    setEditTitle('')
    setEditNotes('')
    setEditOutputs({})
    await load({ force: true })
  }

  const archiveProject = async (item: ProjectListing) => {
    if (actingId || item.kind !== 'private') return
    const user = await getAuthUser()
    if (!user) {
      setError('Please sign in again.')
      return
    }
    setActingId(item.id)
    setError(null)
    const row = await fetchProjectForEdit(item.id)
    const next = row?.status === 'archived' ? 'active' : 'archived'
    const { error: updErr } = await supabase
      .from('projects')
      .update({ status: next })
      .eq('id', item.id)
      .eq('company_id', user.id)
    setActingId(null)
    if (updErr) {
      setError(updErr.message)
      return
    }
    await load({ force: true })
  }

  const deleteProject = async (item: ProjectListing) => {
    if (actingId || item.kind !== 'private') return
    const isCompany = viewerRole === 'company'
    Alert.alert(
      isCompany ? 'Delete job' : 'Delete project',
      isCompany
        ? 'This permanently deletes the job and everything linked to it (applications, workspace, crew, milestones, files, messages). Continue?'
        : 'This removes the project permanently. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const user = await getAuthUser()
              if (!user) {
                setError('Please sign in again.')
                return
              }
              setActingId(item.id)
              setError(null)
              const { data: jobRow } = await supabase
                .from('jobs')
                .select('is_solo_workspace')
                .eq('id', item.id)
                .maybeSingle()
              const inHouse = Boolean(jobRow?.is_solo_workspace)
              const result =
                isCompany && !inHouse
                  ? await deleteCompanyJob(supabase, user.id, item.id)
                  : await deletePrivateWorkspaceProject(supabase, user.id, item.id)
              setActingId(null)
              if (!result.ok) {
                setError(result.error)
                return
              }
              await load({ force: true })
            })()
          },
        },
      ]
    )
  }

  const projectActions = (item: ProjectListing) => (
    <View style={styles.cardActions}>
      <Button label="Open" onPress={() => openListing(item)} style={styles.actionBtn} />
      {item.kind === 'private' ? (
        <>
          <Button
            label="Edit"
            variant="secondary"
            onPress={() => void openEdit(item)}
            style={styles.actionBtn}
          />
          <Button
            label={item.isArchived ? 'Unarchive' : 'Archive'}
            variant="secondary"
            disabled={actingId === item.id}
            onPress={() => void archiveProject(item)}
            style={styles.actionBtn}
          />
          <Button
            label="Delete"
            variant="destructive"
            disabled={actingId === item.id}
            onPress={() => void deleteProject(item)}
            style={styles.actionBtn}
          />
        </>
      ) : null}
    </View>
  )

  const renderCard = (item: ProjectListing) => {
    const kindLabel =
      viewerRole === 'freelancer' ? (item.kind === 'customer' ? 'Client job' : 'Private') : null
    const meta = [item.budgetLine, item.updatedAt ? `Updated ${fmtDate(item.updatedAt)}` : null]
      .filter(Boolean)
      .join(' · ')
    const kicker = [kindLabel, item.subtitle, item.categoryLabel].filter(Boolean).join(' · ')
    if (item.id === heroId) {
      return (
        <GlassCard>
          <View style={styles.hero}>
            <Pressable accessibilityRole="button" accessibilityLabel={item.title} onPress={() => openListing(item)}>
              <View style={styles.kickerRow}>
                <Text style={styles.kicker} numberOfLines={1}>
                  {kicker || sentenceStatus(item.statusLabel)}
                </Text>
                <StatusTag label={sentenceStatus(item.statusLabel)} tone={statusTone(item.statusLabel)} />
              </View>
              <Text style={typeScale.indexRow}>{item.title}</Text>
              <Text style={styles.heroMeta}>{meta}</Text>
            </Pressable>
            {projectActions(item)}
          </View>
        </GlassCard>
      )
    }
    return (
      <View>
        <ListRow
          title={item.title}
          meta={meta}
          leading={
            <Image
              source={{ uri: item.logoUrl }}
              style={item.kind === 'private' ? styles.logoRound : styles.logoSquare}
            />
          }
          trailing={<StatusTag label={sentenceStatus(item.statusLabel)} tone={statusTone(item.statusLabel)} />}
          chevron
          onPress={() => openListing(item)}
        />
        {item.kind === 'private' ? projectActions(item) : null}
      </View>
    )
  }

  if (loading || allowed === null) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <ResponsiveScreen>
            <View style={styles.loadingShell}>
              <ScreenListSkeleton rows={6} />
            </View>
          </ResponsiveScreen>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!allowed) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <ResponsiveScreen>
            <Pressable
              style={styles.backRow}
              onPress={() => router.navigate('/(tabs)/dashboard' as Href)}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Text style={styles.backText}>Back</Text>
            </Pressable>
            <View style={styles.center}>
              <Text style={styles.blockTitle}>Account needed</Text>
              <Text style={styles.blockSub}>
                This overview is for Get booked or Hire crew accounts.
              </Text>
            </View>
          </ResponsiveScreen>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ResponsiveScreen>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Pressable
            onPress={() => router.navigate('/(tabs)/dashboard' as Href)}
            accessibilityRole="button"
            accessibilityLabel="Dashboard"
            style={styles.backRow}
          >
            <Text style={styles.backText}>Dashboard</Text>
          </Pressable>
          <Text style={typeScale.screenTitle}>Projects</Text>
        </View>
        <View style={styles.topActions}>
          {viewerRole === 'company' ? (
            <PillButton
              label="Post listing"
              variant="glass"
              onPress={() => router.push('/(tabs)/company-post-job' as Href)}
            />
          ) : null}
          {canCreatePrivate ? (
            <PillButton
              label="New project"
              icon={<Plus size={16} color={color.onAccent} strokeWidth={ICON_STROKE_TAB} />}
              onPress={() => setCreateOpen(true)}
            />
          ) : null}
        </View>
      </View>
      <View style={styles.segmentWrap}>
        <Segmented
          options={[
            { value: 'active', label: 'Active' },
            { value: 'completed', label: 'Completed' },
            { value: 'archived', label: 'Archived' },
          ]}
          value={segment}
          onChange={(value) => setSegment(value as 'active' | 'completed' | 'archived')}
        />
      </View>
      <Text style={styles.sub}>
        {viewerRole === 'company'
          ? 'Your company listings and in-house workspaces. You can open, edit, archive, or delete them here.'
          : "Private workspaces (your avatar) and customer jobs you're booked on — same overview as on the web. Budget comes from each project or job."}
      </Text>
      {!canCreatePrivate ? (
        <Text style={styles.planHint}>
          Upgrade to Pro or Workspace on the web to create new private projects (Starter can still manage jobs you're hired
          for).
        </Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <SectionList
        sections={visibleSections}
        keyExtractor={(item) => item.id}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={8}
        removeClippedSubviews
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) =>
          section.title ? (
            <View style={styles.sectionHeader}>
              <SectionLabel label={section.title} />
              {section.subtitle ? <Text style={styles.sectionSubtitle}>{section.subtitle}</Text> : null}
            </View>
          ) : null
        }
        SectionSeparatorComponent={() => <View style={styles.sectionGap} />}
        contentContainerStyle={[styles.list, { paddingBottom: tabBarInset + 24 }]}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>
              {segment === 'completed'
                ? 'No completed projects'
                : segment === 'archived'
                  ? 'No archived projects'
                  : 'No projects yet'}
            </Text>
            {segment === 'active' ? (
            <Text style={styles.emptySub}>
              {viewerRole === 'company'
                ? 'Post a public listing, or create an in-house workspace for work that stays inside your team.'
                : 'Accept a job from the Jobs tab, or create a private workspace when your plan allows.'}
            </Text>
            ) : null}
            {segment === 'active' && canCreatePrivate ? (
              <Button label="New private project" onPress={() => setCreateOpen(true)} />
            ) : null}
            {segment === 'active' ? (
            <Pressable
              style={styles.emptyDemo}
              accessibilityRole="link"
              accessibilityLabel="Explore demo project"
              onPress={() => {
                const base = process.env.EXPO_PUBLIC_CREA_WEB_URL || 'https://www.creaservices.de'
                void Linking.openURL(`${base.replace(/\/$/, '')}/demo/overview`).catch(() => {})
              }}
            >
              <Text style={styles.emptyDemoText}>Explore demo project</Text>
            </Pressable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => <View style={styles.cardWrap}>{renderCard(item)}</View>}
      />

      <KeyboardFormModal visible={createOpen} onClose={() => { setCreateOpen(false); resetCreateForm() }}>
            <View style={styles.form}>
            <Text style={styles.modalTitle}>
              {viewerRole === 'company' ? 'In-house project' : 'New project'}
            </Text>
            <Text style={styles.modalSub}>
              {viewerRole === 'company'
                ? 'Your team\'s workspace for one production. Brief, crew, call sheet and budget in one place. Only people you invite can see it.'
                : 'Your own workspace for one job. Brief, crew, call sheet and invoice in one place. Only people you invite can see it.'}
            </Text>

            <Field
              label="Project name"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Brand film, spring"
              returnKeyType="next"
            />

            <Text style={typeScale.label}>Budget</Text>
            <View style={styles.chipRow}>
              {JOB_LISTING_BUDGET_TYPES.map((b) => (
                <Chip
                  key={b.id}
                  label={b.label}
                  selected={budgetType === b.id}
                  onPress={() => setBudgetType(b.id)}
                />
              ))}
            </View>
            {budgetType !== 'negotiable' ? (
              <>
                <Text style={typeScale.label}>Currency</Text>
                <View style={styles.chipRow}>
                  {(['EUR', 'USD', 'GBP', 'CHF'] as const).map((code) => (
                    <Chip
                      key={code}
                      label={code}
                      selected={budgetCurrency === code}
                      onPress={() => setBudgetCurrency(code)}
                    />
                  ))}
                </View>
                <Text style={styles.fieldHint}>This project only. It does not change the site display currency.</Text>
                <Field
                  label={budgetType === 'day_rate' ? 'Day rate' : 'Fixed budget'}
                  value={budgetAmount}
                  onChangeText={setBudgetAmount}
                  placeholder="e.g. 1200"
                  keyboardType="decimal-pad"
                />
              </>
            ) : null}

            <Text style={typeScale.label}>Duration (optional)</Text>
            <View style={styles.chipRow}>
              {(['hours', 'days', 'weeks', 'months', 'ongoing'] as const).map((unit) => {
                const label = unit === 'hours' ? 'Hours' : unit === 'days' ? 'Days' : unit === 'weeks' ? 'Weeks' : unit === 'months' ? 'Months' : 'Ongoing'
                return (
                  <Chip
                    key={unit}
                    label={label}
                    selected={durationUnit === unit}
                    onPress={() => setDurationUnit(durationUnit === unit ? '' : unit)}
                  />
                )
              })}
            </View>
            {durationUnit === 'hours' || durationUnit === 'days' || durationUnit === 'weeks' || durationUnit === 'months' ? (
              <Field
                label="Amount"
                value={durationAmount}
                onChangeText={setDurationAmount}
                placeholder={durationUnit === 'hours' ? 'e.g. 6' : 'e.g. 2'}
                keyboardType="number-pad"
              />
            ) : null}

            <Field
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              multiline
              placeholder="Short context for yourself. You can add more in the workspace."
            />

            <View style={styles.modalActions}>
              <Button
                label="Cancel"
                variant="secondary"
                disabled={creating}
                onPress={() => { setCreateOpen(false); resetCreateForm() }}
                style={styles.actionBtn}
              />
              <Button
                label={creating ? 'Creating…' : 'Create'}
                disabled={!title.trim() || creating}
                onPress={onCreate}
                style={styles.actionBtn}
              />
            </View>
            </View>
      </KeyboardFormModal>

      <KeyboardFormModal visible={editOpen} onClose={() => setEditOpen(false)}>
            <View style={styles.form}>
            <Text style={styles.modalTitle}>Edit project</Text>
            <Text style={styles.modalSub}>Update project title and notes for this private workspace project.</Text>

            <Field
              label="Project name"
              value={editTitle}
              onChangeText={setEditTitle}
              placeholder="Project name"
            />

            <Field
              label="Notes (optional)"
              value={editNotes}
              onChangeText={setEditNotes}
              multiline
              placeholder="Project context"
            />

            <View style={styles.modalActions}>
              <Button
                label="Cancel"
                variant="secondary"
                disabled={!!actingId}
                onPress={() => setEditOpen(false)}
                style={styles.actionBtn}
              />
              <Button
                label={actingId ? 'Saving…' : 'Save changes'}
                disabled={!editTitle.trim() || !!actingId}
                onPress={() => void saveEdit()}
                style={styles.actionBtn}
              />
            </View>
            </View>
      </KeyboardFormModal>
      </ResponsiveScreen>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.gap,
    paddingHorizontal: space.screenX,
    paddingTop: space.screenTop,
  },
  headerText: { flex: 1, minWidth: 0 },
  backRow: { minHeight: size.touch, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { ...typeScale.rowMeta, color: color.text },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingBottom: space.gap },
  segmentWrap: { paddingHorizontal: space.screenX, marginTop: space.section },
  sub: { ...typeScale.rowMeta, paddingHorizontal: space.screenX, marginTop: space.rowY, marginBottom: space.gap },
  planHint: { ...typeScale.caption, paddingHorizontal: space.screenX, marginBottom: space.rowY },
  error: { ...typeScale.caption, color: color.warn, paddingHorizontal: space.screenX, marginBottom: space.gap },
  list: { paddingHorizontal: space.screenX, flexGrow: 1 },
  sectionHeader: { paddingTop: space.section, paddingBottom: space.gap },
  sectionSubtitle: { ...typeScale.caption, marginTop: space.gap },
  sectionGap: { height: space.section },
  cardWrap: { marginBottom: space.rowY },
  hero: { gap: space.section },
  kickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.rowY, marginBottom: space.gap },
  kicker: { ...typeScale.caption, color: color.textOnGlass, flex: 1 },
  heroMeta: { ...typeScale.pillButton, fontWeight: '400', color: color.textOnGlass, marginTop: space.gap },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  actionBtn: { flexGrow: 1, flexBasis: '46%' },
  logoRound: { width: size.avatar, height: size.avatar, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  logoSquare: { width: size.avatar, height: size.avatar, borderRadius: radius.tile, backgroundColor: color.avatarFill },
  emptyCard: { marginTop: space.section, alignItems: 'center', gap: space.rowY },
  emptyTitle: { ...typeScale.subScreenTitle, textAlign: 'center' },
  emptySub: { ...typeScale.rowMeta, textAlign: 'center' },
  emptyDemo: { minHeight: size.touch, justifyContent: 'center' },
  emptyDemoText: { ...typeScale.pillButton, color: color.text },
  loadingShell: { flex: 1, paddingHorizontal: space.screenX, paddingTop: space.section },
  blockTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap, textAlign: 'center' },
  blockSub: { ...typeScale.body, color: color.textMuted, textAlign: 'center' },
  form: { gap: space.section },
  modalTitle: typeScale.subScreenTitle,
  modalSub: typeScale.rowMeta,
  fieldHint: typeScale.caption,
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  modalActions: { flexDirection: 'row', gap: space.gap },
})
