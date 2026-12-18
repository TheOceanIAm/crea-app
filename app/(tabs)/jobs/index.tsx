import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  Image,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  RefreshControl,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { PreviousScreenButton } from '@/components/PreviousScreenButton'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { PlusCircle } from 'lucide-react-native'
import { ShareSheetModal } from '@/components/ShareSheetModal'
import { useJobStoryShare } from '@/components/JobStoryExporter'
import { jobShareUrl } from '@/lib/shareLinks'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import * as Linking from 'expo-linking'
import { getAuthUser } from '@/lib/getAuthUser'
import { supabase } from '@/lib/supabase'
import { isCeoUserId } from '@/lib/ceo'
import { isMarketplaceExcludedCompanyId } from '@/lib/marketplaceExcludedCompanies'
import { isCeoProfile, isCompanyProfile, isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { ICON_STROKE } from '@/lib/iconTheme'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { freelancerCanApplyToJobs } from '@/lib/freelancerPlan'
import { proToolsUnlocked } from '@/lib/proEntitlement'
import { publishCeoExternalJob, type ExternalJobEngagement } from '@/lib/ceoExternalJobsApi'
import { instagramUrl, linkedinUrl, normalizeExternalUrl } from '@/lib/profilePublicLinks'
import {
  cacheJobsFeed,
  hydrateJobsFeedBestEffort,
  loadJobsFeed,
  persistJobsFeedToDisk,
  prefetchJobsFeedTab,
  readCachedJobsFeed,
  type ExternalJobRow,
  type JobFeedRow,
} from '@/lib/jobsFeedLoad'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { readCachedDashboardOverview } from '@/lib/dashboardOverview'
import { ScreenListSkeleton } from '@/components/ScreenSkeletons'
import { JobListingCard } from '@/components/JobListingCard'
import { rememberJobPostingLogo } from '@/lib/loadJobStoryInput'

type Job = JobFeedRow
type ExternalJob = ExternalJobRow

const CEO_ENGAGEMENTS: { value: ExternalJobEngagement; label: string }[] = [
  { value: 'freelance', label: 'Freelancer' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'full_time', label: 'Full-time' },
]

function engagementChip(raw: string | null | undefined): string | null {
  return CEO_ENGAGEMENTS.find((option) => option.value === raw)?.label ?? null
}

function companyInitial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

function httpsLogo(raw: string | null | undefined): string {
  const logo = raw?.trim() ?? ''
  return /^https?:\/\//i.test(logo) ? logo : ''
}

function ExternalCompanyMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  const logo = httpsLogo(logoUrl)
  const [failed, setFailed] = useState(false)
  if (logo && !failed) {
    return (
      <View style={styles.companyLogo}>
        <Image
          source={{ uri: logo }}
          style={styles.companyLogoImage}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
    )
  }
  return (
    <View style={styles.companyLogoPlaceholder}>
      <Text style={styles.companyLogoLetter}>{companyInitial(name)}</Text>
    </View>
  )
}

function openExternalUrl(url: string, label: string) {
  void Linking.openURL(url).catch(() => {
    Alert.alert(`${label} did not open`, 'Copy the link from the listing and open it in your browser.')
  })
}

function normalizeRateLabel(rate: string | null): string | null {
  if (!rate) return null
  return rate
    .replace(/\/\s*tag\b/gi, '/day')
    .replace(/\bpro\s+tag\b/gi, 'per day')
    .replace(/\btagessatz\b/gi, 'day rate')
}

function externalJobRateLabel(rate: string | null | undefined): string {
  return normalizeRateLabel(rate ?? null) || 'Rate TBD'
}

async function listingLogoUrl(jobId: string): Promise<string | null> {
  const { data } = await supabase.from('external_jobs').select('logo_url').eq('id', jobId).maybeSingle()
  const logo = typeof data?.logo_url === 'string' ? data.logo_url.trim() : ''
  return /^https?:\/\//i.test(logo) ? logo : null
}

async function externalCompanyLogo(company: string, jobId: string): Promise<string | null> {
  const stored = await listingLogoUrl(jobId)
  if (stored) return stored
  const name = company.trim()
  const params = new URLSearchParams({ jobId })
  if (name.length >= 2 && !/^external company$/i.test(name)) params.set('name', name)
  const { data } = await fetchCreaApi<{ logoUrl?: string | null }>(
    `/api/company-logo?${params.toString()}`,
    { timeoutMs: 12000 }
  )
  const logo = data?.logoUrl?.trim()
  return logo && /^https?:\/\//i.test(logo) ? logo : null
}

function isCreaJobItem(item: Job | ExternalJob): item is Job {
  return 'company_name' in item
}

function readInitialJobsFeed(): { jobs: Job[]; externalJobs: ExternalJob[]; loading: boolean } {
  const warmed = peekWarmedOverview()
  const uid = warmed?.userId
  if (!uid) return { jobs: [], externalJobs: [], loading: true }
  const companyOnly = isCompanyProfile(warmed?.role ?? readCachedDashboardOverview(uid)?.role ?? null)
  const cached =
    readCachedJobsFeed(uid, 'crea', companyOnly) ??
    readCachedJobsFeed(uid, 'crea', !companyOnly)
  if (!cached) return { jobs: [], externalJobs: [], loading: true }
  return { jobs: cached.jobs, externalJobs: cached.externalJobs, loading: false }
}

export default function JobsListScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const bootJobs = useRef(readInitialJobsFeed()).current
  const hasLoadedRef = useRef(!bootJobs.loading)
  const lastLoadedAtRef = useRef(bootJobs.loading ? 0 : Date.now())
  const RELOAD_COOLDOWN_MS = 60_000
  const [jobs, setJobs] = useState<Job[]>(bootJobs.jobs)
  const [loading, setLoading] = useState(bootJobs.loading)
  const [isCompanyUser, setIsCompanyUser] = useState(false)
  const [isCeoUser, setIsCeoUser] = useState(false)
  const [isFreeFreelancer, setIsFreeFreelancer] = useState(false)
  const [feedTab, setFeedTab] = useState<'crea' | 'external'>('crea')
  const [search, setSearch] = useState('')
  const [externalJobs, setExternalJobs] = useState<ExternalJob[]>(bootJobs.externalJobs)
  const jobsCountRef = useRef(bootJobs.jobs.length + bootJobs.externalJobs.length)
  jobsCountRef.current = jobs.length + externalJobs.length
  const [activeExternalJob, setActiveExternalJob] = useState<ExternalJob | null>(null)
  const { externalJobId: externalJobIdParam } = useLocalSearchParams<{ externalJobId?: string | string[] }>()
  const pendingExternalJobId = (Array.isArray(externalJobIdParam) ? externalJobIdParam[0] : externalJobIdParam)?.trim() ?? ''
  const externalJobsRef = useRef(externalJobs)
  externalJobsRef.current = externalJobs
  const [externalShareOpen, setExternalShareOpen] = useState(false)
  const { shareStory, busy: storyBusy, holder: storyHolder } = useJobStoryShare()

  /** CEO-only: manual external listing (parity with CREA web). */
  const [addExternalOpen, setAddExternalOpen] = useState(false)
  const [ceoExtSaving, setCeoExtSaving] = useState(false)
  const [ceoTitle, setCeoTitle] = useState('')
  const [ceoEngagement, setCeoEngagement] = useState<ExternalJobEngagement>('freelance')
  const [ceoLocation, setCeoLocation] = useState('')
  const [ceoRate, setCeoRate] = useState('')
  const [ceoRoleLine, setCeoRoleLine] = useState('')
  const [ceoCompany, setCeoCompany] = useState('')
  const [ceoNeededWhen, setCeoNeededWhen] = useState('')
  const [ceoIntel, setCeoIntel] = useState('')
  const [ceoContactName, setCeoContactName] = useState('')
  const [ceoContactEmail, setCeoContactEmail] = useState('')
  const [ceoLinkedIn, setCeoLinkedIn] = useState('')
  const [ceoInstagram, setCeoInstagram] = useState('')
  const [ceoContactUrl, setCeoContactUrl] = useState('')

  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    if (!pendingExternalJobId) return
    let cancelled = false
    void (async () => {
      const known = externalJobsRef.current.find((job) => job.id === pendingExternalJobId) ?? null
      let row = known
      if (!row) {
        const { data } = await supabase
          .from('external_jobs')
          .select(
            'id,title,company,location,region,role,rate,needed_when,source_platform,source_url,intel_brief,contact_name,contact_email,contact_linkedin,contact_instagram,contact_url,logo_url,engagement,is_freelance'
          )
          .eq('id', pendingExternalJobId)
          .eq('status', 'published')
          .maybeSingle()
        row = (data as ExternalJob | null) ?? null
      }
      if (cancelled || !row) return
      setFeedTab('external')
      setActiveExternalJob(row)
      router.setParams({ externalJobId: '' })
    })()
    return () => {
      cancelled = true
    }
  }, [pendingExternalJobId, router])

  const loadJobs = useCallback(
    async (opts?: { bypassCooldown?: boolean }) => {
      const now = Date.now()
      if (
        !opts?.bypassCooldown &&
        hasLoadedRef.current &&
        now - lastLoadedAtRef.current < RELOAD_COOLDOWN_MS
      )
        return

      const user = await getAuthUser()
      if (!user) {
        setIsFreeFreelancer(false)
        setIsCeoUser(false)
        setIsCompanyUser(false)
        setLoading(false)
        return
      }

      const overview =
        peekWarmedOverview()?.userId === user.id
          ? peekWarmedOverview()
          : readCachedDashboardOverview(user.id)
      let role = overview?.role ? resolveAppRole(overview.role, user) : null
      let plan = overview?.freelancerPlan ?? null

      /** Paint cache immediately (memory, then disk) before any network. */
      const best = await hydrateJobsFeedBestEffort(user.id, feedTab)
      if (best) {
        const viewerIsCeo = isCeoUserId(user.id) || isCeoProfile(role)
        setJobs(
          best.companyOnly || viewerIsCeo
            ? best.data.jobs
            : best.data.jobs.filter((j) => !isMarketplaceExcludedCompanyId(j.company_id))
        )
        setExternalJobs(best.data.externalJobs)
        setLoading(false)
        hasLoadedRef.current = true
      } else if (!hasLoadedRef.current && jobsCountRef.current === 0) {
        setLoading(true)
      }

      /** Only hit profiles when role/plan are not already warmed. */
      if (!role || plan == null) {
        const { data: prof } = await supabase
          .from('profiles')
          .select('role, trial_ends_at, billing_status, stripe_sub_id')
          .eq('id', user.id)
          .maybeSingle()
        role = resolveAppRole(prof?.role, user)
        plan = proToolsUnlocked({
          trialEndsAt: prof?.trial_ends_at,
          billingStatus: prof?.billing_status,
          stripeSubId: prof?.stripe_sub_id,
        })
          ? 'pro'
          : 'free'
      }

      setIsFreeFreelancer(isFreelancerProfile(role) && !freelancerCanApplyToJobs(plan))
      const companyOnly = isCompanyProfile(role)
      setIsCompanyUser(companyOnly)
      setIsCeoUser(isCeoUserId(user.id) || isCeoProfile(role))

      const loaded = await loadJobsFeed(user, { feedTab, knownRole: role })
      if (!loaded) {
        setLoading(false)
        return
      }
      setJobs(loaded.data.jobs)
      setExternalJobs(loaded.data.externalJobs)
      cacheJobsFeed(user.id, loaded.feedTab, loaded.companyOnly, loaded.data)
      void persistJobsFeedToDisk(user.id, loaded.feedTab, loaded.companyOnly, loaded.data)
      setLoading(false)
      hasLoadedRef.current = true
      lastLoadedAtRef.current = Date.now()

      /** Warm the other tab in the background so tab switches feel instant. */
      if (!companyOnly) {
        const otherTab = feedTab === 'crea' ? 'external' : 'crea'
        void prefetchJobsFeedTab(user, otherTab, { knownRole: role })
      }
    },
    [feedTab]
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await loadJobs({ bypassCooldown: true })
    } finally {
      setRefreshing(false)
    }
  }, [loadJobs])

  useEffect(() => {
    hasLoadedRef.current = false
    lastLoadedAtRef.current = 0
  }, [feedTab])

  useFocusEffect(
    useCallback(() => {
      void loadJobs()
    }, [loadJobs])
  )

  const filteredCreaJobs = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return jobs
    return jobs.filter((j) =>
      j.title.toLowerCase().includes(needle) ||
      j.category.toLowerCase().includes(needle) ||
      j.location_type.toLowerCase().includes(needle) ||
      String(j.location ?? '').toLowerCase().includes(needle) ||
      j.company_name.toLowerCase().includes(needle)
    )
  }, [jobs, search])

  const filteredExternalJobs = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle) return externalJobs
    return externalJobs.filter((j) =>
      j.title.toLowerCase().includes(needle) ||
      j.company.toLowerCase().includes(needle) ||
      String(j.location ?? '').toLowerCase().includes(needle) ||
      String(j.role ?? '').toLowerCase().includes(needle)
    )
  }, [externalJobs, search])

  const currentItemsCount = !isCompanyUser && feedTab === 'external' ? filteredExternalJobs.length : filteredCreaJobs.length
  const countLabel = isCompanyUser ? `${currentItemsCount} listing${currentItemsCount === 1 ? '' : 's'}` : `${currentItemsCount} open`

  const showExternalFeed = !isCompanyUser && feedTab === 'external'
  const feedListData: (Job | ExternalJob)[] = showExternalFeed ? filteredExternalJobs : filteredCreaJobs

  const showInitialSkeleton =
    loading && (showExternalFeed ? externalJobs.length === 0 : jobs.length === 0)

  const openExternalStory = (job: ExternalJob) => {
    if (storyBusy) return
    void (async () => {
      const company = job.company.trim() || 'External company'
      const companyLogoUrl = await externalCompanyLogo(company, job.id)
      await shareStory({
        jobId: job.id,
        jobTitle: job.title,
        company,
        companyLogoUrl,
        budget: normalizeRateLabel(job.rate) || '—',
        location: job.location?.trim() || '—',
        description: job.intel_brief?.trim() || '—',
        engagement: job.engagement,
        isFreelance: job.is_freelance,
      })
    })()
  }

  async function submitCeoExternalListing() {
    const t = ceoTitle.trim()
    const email = ceoContactEmail.trim()
    if (!t) {
      Alert.alert('Title required', 'Please enter a project title.')
      return
    }
    if (email && !/\S+@\S+\.\S+/.test(email)) {
      Alert.alert('Invalid email', 'Contact email must be valid when provided.')
      return
    }
    setCeoExtSaving(true)
    const result = await publishCeoExternalJob({
      title: t,
      engagement: ceoEngagement,
      company: ceoCompany.trim() || undefined,
      location: ceoLocation.trim() || undefined,
      role: ceoRoleLine.trim() || undefined,
      rate: ceoRate.trim() || undefined,
      needed_when: ceoNeededWhen.trim() || undefined,
      intel_brief: ceoIntel.trim() || undefined,
      contact_name: ceoContactName.trim() || undefined,
      contact_email: email || undefined,
      contact_linkedin: ceoLinkedIn.trim() || undefined,
      contact_instagram: ceoInstagram.trim() || undefined,
      contact_url: ceoContactUrl.trim() || undefined,
    })
    setCeoExtSaving(false)
    if (result.ok === false) {
      Alert.alert('Could not publish', result.message)
      return
    }
    setCeoTitle('')
    setCeoEngagement('freelance')
    setCeoLocation('')
    setCeoRate('')
    setCeoRoleLine('')
    setCeoCompany('')
    setCeoNeededWhen('')
    setCeoIntel('')
    setCeoContactName('')
    setCeoContactEmail('')
    setCeoLinkedIn('')
    setCeoInstagram('')
    setCeoContactUrl('')
    setAddExternalOpen(false)
    hasLoadedRef.current = false
    lastLoadedAtRef.current = 0
    setFeedTab('external')
    void loadJobs()
    Alert.alert('Published', 'The listing appears in External.')
  }

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe}>
      <PreviousScreenButton />
      <View style={styles.headerRow}>
        <Text style={styles.title}>{isCompanyUser ? 'Projects' : 'Jobs'}</Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{countLabel}</Text>
        </View>
      </View>

      {isCompanyUser ? (
        <TouchableOpacity
          style={styles.postJobBtn}
          activeOpacity={0.85}
          onPress={() => router.push('/(tabs)/company-post-job')}
        >
          <PlusCircle size={22} color={color.onAccent} strokeWidth={ICON_STROKE} />
          <Text style={styles.postJobBtnText}>Post project</Text>
        </TouchableOpacity>
      ) : null}

      {isCeoUser ? (
        <TouchableOpacity
          style={styles.ceoAddExternalBtn}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add listing to external job pool"
          onPress={() => setAddExternalOpen(true)}
        >
          <PlusCircle size={22} color={color.text} strokeWidth={ICON_STROKE} />
          <Text style={styles.ceoAddExternalBtnText}>Add external job</Text>
        </TouchableOpacity>
      ) : null}

      {!isCompanyUser ? (
        <View style={styles.feedTabs}>
          <TouchableOpacity
            style={[styles.feedTabBtn, feedTab === 'crea' && styles.feedTabBtnActive]}
            onPress={() => setFeedTab('crea')}
            activeOpacity={0.85}
          >
            <Text style={[styles.feedTabText, feedTab === 'crea' && styles.feedTabTextActive]}>Job pool</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.feedTabBtn, feedTab === 'external' && styles.feedTabBtnActive]}
            onPress={() => setFeedTab('external')}
            activeOpacity={0.85}
          >
            <Text style={[styles.feedTabText, feedTab === 'external' && styles.feedTabTextActive]}>External</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.searchWrap}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={
            !isCompanyUser && feedTab === 'external'
              ? 'Search external jobs...'
              : 'Search jobs...'
          }
          placeholderTextColor={color.textMuted}
          style={styles.searchInput}
        />
      </View>

      <FlatList<Job | ExternalJob>
        style={{ flex: 1, marginBottom: tabBarInset + 12 }}
        data={feedListData}
        keyExtractor={(j) => j.id}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={8}
        removeClippedSubviews
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.textOnGlass} />
        }
        contentContainerStyle={[styles.list, feedListData.length === 0 && styles.listEmpty]}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => {
          const openCreaJob = () => {
            if (!isCreaJobItem(item)) return
            rememberJobPostingLogo(item.id, item.company_logo_url)
            router.push(`/(tabs)/jobs/${item.id}`)
          }
          if (isCreaJobItem(item) && !showExternalFeed) {
            return (
              <JobListingCard
                companyName={item.company_name}
                companyLogoUrl={item.company_logo_url}
                title={item.title}
                location={item.location}
                locationType={item.location_type}
                startDate={item.start_date}
                budgetType={item.budget_type}
                budgetAmount={item.budget_amount}
                budgetCurrency={item.budget_currency}
                onPress={openCreaJob}
              />
            )
          }
          return (
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.7}
            onPress={() => {
              if (showExternalFeed && !isCreaJobItem(item)) {
                setActiveExternalJob(item)
                return
              }
              openCreaJob()
            }}
          >
            {showExternalFeed && !isCreaJobItem(item) ? (
              <>
                <View style={styles.companyRow}>
                  <ExternalCompanyMark name={item.company} logoUrl={item.logo_url} />
                  <Text style={styles.companyName} numberOfLines={1}>
                    {item.company}
                  </Text>
                </View>
                <View style={styles.cardTop}>
                  <Text style={styles.jobTitle}>{item.title}</Text>
                  <View style={styles.budgetBadge}>
                    <Text style={styles.budgetText}>{normalizeRateLabel(item.rate) || 'Rate TBD'}</Text>
                  </View>
                </View>
                <Text style={styles.jobMeta}>
                  {[engagementChip(item.engagement), item.role || 'Role n/a', item.location || 'Location n/a']
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {item.needed_when ? (
                  <Text style={styles.jobMeta}>Needed: {item.needed_when}</Text>
                ) : null}
                <View style={styles.externalActions}>
                  <TouchableOpacity
                    style={styles.externalActionBtn}
                    activeOpacity={0.85}
                    onPress={() => setActiveExternalJob(item)}
                  >
                    <Text style={styles.externalActionBtnText}>View contact</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.externalGhostBtn}
                    activeOpacity={0.85}
                    disabled={storyBusy}
                    onPress={() => openExternalStory(item)}
                  >
                    <Text style={styles.externalGhostBtnText}>{storyBusy ? 'Story…' : 'Download story'}</Text>
                  </TouchableOpacity>
                  {item.source_url ? (
                    <TouchableOpacity
                      style={styles.externalGhostBtn}
                      activeOpacity={0.85}
                      onPress={() => {
                        const url = item.source_url
                        if (url) void Linking.openURL(url)
                      }}
                    >
                      <Text style={styles.externalGhostBtnText}>View source</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </>
            ) : null}
          </TouchableOpacity>
          )
        }}
        ListHeaderComponent={
          isFreeFreelancer ? (
            <View style={styles.freePlanBanner}>
              <Text style={styles.freePlanBannerTitle}>Browse mode</Text>
              <Text style={styles.freePlanBannerText}>
                You can browse all listings on Free. Upgrade to Pro to apply to jobs.
              </Text>
              <TouchableOpacity
                style={styles.freePlanBannerBtn}
                activeOpacity={0.85}
                onPress={() => router.push('/paywall')}
              >
                <Text style={styles.freePlanBannerBtnText}>Upgrade to Pro</Text>
              </TouchableOpacity>
            </View>
          ) : null
        }
        ListEmptyComponent={
          showInitialSkeleton ? (
            <ScreenListSkeleton rows={5} />
          ) : (
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyTitle}>No jobs right now</Text>
              <Text style={styles.emptyText}>
                {isCompanyUser
                  ? 'No projects yet. Post one above.'
                  : feedTab === 'external'
                    ? 'No external jobs found'
                    : 'No jobs found'}
              </Text>
            </View>
          )
        }
      />

      <Modal visible={!!activeExternalJob} transparent animationType="fade" onRequestClose={() => {
        setExternalShareOpen(false)
        setActiveExternalJob(null)
      }}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView
              style={styles.modalScroll}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.modalScrollContent}
            >
              <Text style={styles.modalKicker}>View contact</Text>
              <View style={styles.modalCompanyRow}>
                <ExternalCompanyMark name={activeExternalJob?.company || ''} logoUrl={activeExternalJob?.logo_url} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle}>{activeExternalJob?.title}</Text>
                  <Text style={styles.modalSub}>{activeExternalJob?.company}</Text>
                </View>
              </View>

              <View style={styles.modalDetailsCard}>
                <Text style={styles.modalContactLabel}>Job details</Text>
                <View style={styles.modalDetailRow}>
                  <Text style={styles.modalDetailLabel}>Budget</Text>
                  <Text style={styles.modalDetailValueHighlight}>
                    {externalJobRateLabel(activeExternalJob?.rate)}
                  </Text>
                </View>
                {activeExternalJob?.role ? (
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Role</Text>
                    <Text style={styles.modalDetailValue}>{activeExternalJob.role}</Text>
                  </View>
                ) : null}
                {activeExternalJob?.location ? (
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Location</Text>
                    <Text style={styles.modalDetailValue}>{activeExternalJob.location}</Text>
                  </View>
                ) : null}
                {activeExternalJob?.region ? (
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Region</Text>
                    <Text style={styles.modalDetailValue}>{activeExternalJob.region}</Text>
                  </View>
                ) : null}
                {activeExternalJob?.needed_when ? (
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Needed when</Text>
                    <Text style={styles.modalDetailValue}>{activeExternalJob.needed_when}</Text>
                  </View>
                ) : null}
                {activeExternalJob?.source_platform ? (
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Source</Text>
                    <Text style={styles.modalDetailValue}>{activeExternalJob.source_platform}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.modalContactCard}>
                <Text style={styles.modalContactLabel}>Contact</Text>
                <Text style={styles.modalContactName}>{activeExternalJob?.contact_name || 'n/a'}</Text>
                {activeExternalJob?.contact_email ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => openExternalUrl(`mailto:${activeExternalJob.contact_email!.trim()}`, 'Email')}
                  >
                    <Text style={styles.modalContactMail}>{activeExternalJob.contact_email}</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.modalContactMuted}>No email available</Text>
                )}
                {(() => {
                  const linkedIn = linkedinUrl(activeExternalJob?.contact_linkedin ?? '')
                  const instagram = instagramUrl(activeExternalJob?.contact_instagram ?? '')
                  if (!linkedIn && !instagram) return null
                  return (
                    <View style={styles.modalContactLinksRow}>
                      {linkedIn ? (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => openExternalUrl(linkedIn, 'LinkedIn')}
                        >
                          <Text style={styles.modalContactLink}>LinkedIn</Text>
                        </TouchableOpacity>
                      ) : null}
                      {instagram ? (
                        <TouchableOpacity
                          activeOpacity={0.85}
                          onPress={() => openExternalUrl(instagram, 'Instagram')}
                        >
                          <Text style={styles.modalContactLink}>Instagram</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  )
                })()}
              </View>
              {(() => {
                const applyUrl = normalizeExternalUrl(activeExternalJob?.contact_url ?? '')
                if (!applyUrl) return null
                return (
                  <View style={styles.modalApplyCard}>
                    <Text style={styles.modalApplyTitle}>Apply Via</Text>
                    <TouchableOpacity activeOpacity={0.85} onPress={() => openExternalUrl(applyUrl, 'Apply Via')}>
                      <Text style={styles.modalApplyUrl}>{applyUrl}</Text>
                    </TouchableOpacity>
                  </View>
                )
              })()}
              <View style={styles.modalIntelCard}>
                <Text style={styles.modalContactLabel}>Intel brief</Text>
                <Text style={styles.modalIntel}>
                  {(activeExternalJob?.intel_brief ?? '').trim() || 'No intel brief available yet.'}
                </Text>
              </View>
            </ScrollView>
            {activeExternalJob ? (
              <TouchableOpacity
                style={[styles.modalStoryBtn, storyBusy && styles.modalStoryBtnBusy]}
                onPress={() => openExternalStory(activeExternalJob)}
                disabled={storyBusy}
                activeOpacity={0.85}
              >
                {storyBusy ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.modalStoryBtnText}>Download story</Text>
                )}
              </TouchableOpacity>
            ) : null}
            <View style={styles.modalActions}>
                  {isCeoUser && activeExternalJob ? (
                  <TouchableOpacity
                    style={styles.modalGhost}
                    onPress={() => setExternalShareOpen(true)}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.modalGhostText}>Share link</Text>
                  </TouchableOpacity>
                  ) : null}
              <TouchableOpacity
                style={styles.modalGhost}
                onPress={() => {
                  setExternalShareOpen(false)
                  setActiveExternalJob(null)
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.modalGhostText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalPrimary}
                onPress={() => {
                  const email = activeExternalJob?.contact_email?.trim()
                  if (email) {
                    openExternalUrl(`mailto:${email}`, 'Email')
                    return
                  }
                  const generalUrl = normalizeExternalUrl(activeExternalJob?.contact_url ?? '')
                  if (generalUrl) openExternalUrl(generalUrl, 'Apply Via')
                }}
                activeOpacity={0.85}
                disabled={!activeExternalJob?.contact_email && !normalizeExternalUrl(activeExternalJob?.contact_url ?? '')}
              >
                <Text style={styles.modalPrimaryText}>
                  {activeExternalJob?.contact_email?.trim() ? 'Open email' : 'Apply via'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={addExternalOpen}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        onRequestClose={() => {
          if (!ceoExtSaving) setAddExternalOpen(false)
        }}
      >
        <SafeAreaView style={styles.ceoModalSafe} edges={['top', 'bottom']}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{ flex: 1 }}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
          >
            <View style={styles.ceoModalHeader}>
              <Text style={styles.ceoModalTitle}>External job</Text>
              <TouchableOpacity
                onPress={() => {
                  if (!ceoExtSaving) setAddExternalOpen(false)
                }}
                hitSlop={12}
                disabled={ceoExtSaving}
              >
                <Text style={styles.ceoModalClose}>Close</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.ceoModalHint}>Published to External — same visibility as freelancer pool.</Text>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.ceoFormScroll}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.ceoLabel}>Title — required</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoTitle}
                onChangeText={setCeoTitle}
                placeholder="e.g. Logo design"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Engagement</Text>
              <View style={styles.ceoEngagementRow}>
                {CEO_ENGAGEMENTS.map((option) => {
                  const selected = ceoEngagement === option.value
                  return (
                    <TouchableOpacity
                      key={option.value}
                      style={[styles.ceoEngagementBtn, selected && styles.ceoEngagementBtnOn]}
                      activeOpacity={0.85}
                      onPress={() => setCeoEngagement(option.value)}
                    >
                      <Text style={[styles.ceoEngagementBtnText, selected && styles.ceoEngagementBtnTextOn]}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
              <Text style={styles.ceoLabel}>Contact email</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoContactEmail}
                onChangeText={setCeoContactEmail}
                placeholder="Optional"
                placeholderTextColor={color.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Text style={styles.ceoLabel}>Company / client</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoCompany}
                onChangeText={setCeoCompany}
                placeholder="Optional"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Location</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoLocation}
                onChangeText={setCeoLocation}
                placeholder="Berlin · Remote…"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Budget / rate</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoRate}
                onChangeText={setCeoRate}
                placeholder="e.g. €450/day"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Role line</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoRoleLine}
                onChangeText={setCeoRoleLine}
                placeholder="Optional"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Timing</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoNeededWhen}
                onChangeText={setCeoNeededWhen}
                placeholder="ASAP, next month…"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>Contact name</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoContactName}
                onChangeText={setCeoContactName}
                placeholder="Optional"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.ceoLabel}>LinkedIn</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoLinkedIn}
                onChangeText={setCeoLinkedIn}
                placeholder="Optional URL"
                placeholderTextColor={color.textMuted}
                autoCapitalize="none"
              />
              <Text style={styles.ceoLabel}>Instagram</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoInstagram}
                onChangeText={setCeoInstagram}
                placeholder="Optional @handle"
                placeholderTextColor={color.textMuted}
                autoCapitalize="none"
              />
              <Text style={styles.ceoLabel}>Apply via</Text>
              <TextInput
                style={styles.ceoInput}
                value={ceoContactUrl}
                onChangeText={setCeoContactUrl}
                placeholder="Application URL"
                placeholderTextColor={color.textMuted}
                autoCapitalize="none"
              />
              <Text style={styles.ceoLabel}>Intel brief</Text>
              <TextInput
                style={[styles.ceoInput, styles.ceoTextArea]}
                value={ceoIntel}
                onChangeText={setCeoIntel}
                placeholder="Details shown alongside contact info"
                placeholderTextColor={color.textMuted}
                multiline
              />
              <TouchableOpacity
                style={[styles.ceoPublishBtn, ceoExtSaving && styles.ceoPublishBtnDisabled]}
                activeOpacity={0.85}
                disabled={ceoExtSaving}
                onPress={() => void submitCeoExternalListing()}
              >
                {ceoExtSaving ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.ceoPublishBtnText}>Publish to External</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
      {activeExternalJob ? (
        <ShareSheetModal
          visible={externalShareOpen}
          onClose={() => setExternalShareOpen(false)}
          sheetTitle="Share listing"
          shareMessage={`${activeExternalJob.title}${activeExternalJob.company ? ` — ${activeExternalJob.company}` : ''}`}
          shareUrl={jobShareUrl(activeExternalJob.id)}
          mailSubject={`Crea job: ${activeExternalJob.title}`}
          storyImage={{ busy: storyBusy, onPress: () => openExternalStory(activeExternalJob) }}
        />
      ) : null}
      {storyHolder}
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    paddingHorizontal: space.screenX,
    paddingTop: space.screenTop,
    paddingBottom: space.section,
  },
  title: { ...typeScale.screenTitle, flex: 1 },
  badge: {
    backgroundColor: color.selectedFill,
    borderRadius: radius.pill,
    paddingHorizontal: space.group,
    minHeight: 34,
    justifyContent: 'center',
  },
  badgeText: { ...typeScale.tag, color: color.text },
  postJobBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.group,
    marginHorizontal: space.screenX,
    marginBottom: space.section,
    minHeight: size.button,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  postJobBtnText: { ...typeScale.button, color: color.onAccent },
  feedTabs: {
    flexDirection: 'row',
    marginHorizontal: space.screenX,
    marginBottom: space.group,
    backgroundColor: color.segmentFill,
    borderRadius: radius.field,
    padding: space.gap / 2,
  },
  feedTabBtn: {
    flex: 1,
    borderRadius: radius.pill,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedTabBtnActive: { backgroundColor: color.selectedFill },
  feedTabText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  feedTabTextActive: { color: color.text },
  searchWrap: { marginHorizontal: space.screenX, marginBottom: space.group },
  searchInput: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
  },
  list: { paddingHorizontal: space.screenX, paddingBottom: space.sectionBreak, gap: space.group },
  listEmpty: { flexGrow: 1 },
  card: {
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  companyRow: { flexDirection: 'row', alignItems: 'center', gap: space.group, marginBottom: space.group },
  companyLogo: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    overflow: 'hidden',
  },
  companyLogoImage: { width: '100%', height: '100%' },
  companyLogoPlaceholder: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyLogoLetter: { ...typeScale.rowTitle, color: color.text },
  companyName: { ...typeScale.rowMeta, flex: 1 },
  statusPill: {
    paddingHorizontal: space.gap,
    minHeight: 24,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
  },
  statusPillText: { ...typeScale.caption, color: color.textOnGlass },
  lockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingHorizontal: space.gap,
    minHeight: 24,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  lockPillText: { ...typeScale.caption, color: color.textOnGlass },
  emptyWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: space.sectionBreak,
    paddingHorizontal: space.screenX,
    gap: space.gap,
  },
  emptyTitle: { ...typeScale.rowTitle, textAlign: 'center' },
  freePlanBanner: { marginBottom: space.section, gap: space.group },
  freePlanBannerTitle: typeScale.rowTitle,
  freePlanBannerText: typeScale.caption,
  freePlanBannerBtn: {
    alignSelf: 'flex-start',
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  freePlanBannerBtnText: { ...typeScale.pillButton, color: color.onAccent },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: space.gap,
    gap: space.group,
  },
  jobTitle: { ...typeScale.rowTitle, flex: 1 },
  budgetBadge: {},
  budgetText: { ...typeScale.rowMeta, color: color.text },
  jobMeta: typeScale.caption,
  emptyText: { ...typeScale.caption, textAlign: 'center' },
  externalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap, marginTop: space.group },
  externalActionBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  externalActionBtnText: { ...typeScale.pillButton, color: color.onAccent },
  externalGhostBtn: {
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  externalGhostBtnText: { ...typeScale.pillButton, color: color.text },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: space.section,
  },
  modalCard: {
    backgroundColor: color.ground,
    borderRadius: radius.block,
    padding: space.cardPad,
    maxHeight: '88%',
  },
  modalScroll: { flexGrow: 0, flexShrink: 1 },
  modalScrollContent: { paddingBottom: space.gap },
  modalCompanyRow: { flexDirection: 'row', alignItems: 'center', gap: space.group, marginBottom: space.group },
  modalKicker: { ...typeScale.label, marginBottom: space.gap },
  modalTitle: typeScale.subScreenTitle,
  modalSub: { ...typeScale.caption, marginTop: space.gap },
  modalStoryBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.section,
  },
  modalStoryBtnBusy: { opacity: 0.7 },
  modalStoryBtnText: { ...typeScale.button, color: color.onAccent },
  modalDetailsCard: { marginBottom: space.group, gap: space.gap },
  modalDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.group },
  modalDetailLabel: typeScale.caption,
  modalDetailValue: { ...typeScale.rowMeta, color: color.text, flex: 1, textAlign: 'right' },
  modalDetailValueHighlight: { ...typeScale.rowTitle, flex: 1, textAlign: 'right' },
  modalIntelCard: { marginBottom: space.group },
  modalIntel: { ...typeScale.body, color: color.textOnGlass },
  modalContactCard: { marginBottom: space.group },
  modalContactLabel: { ...typeScale.label, marginBottom: space.gap },
  modalContactName: { ...typeScale.rowTitle, marginBottom: space.gap },
  modalContactMail: typeScale.rowMeta,
  modalContactMuted: typeScale.caption,
  modalContactLinksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.section, marginTop: space.group },
  modalContactLink: { ...typeScale.rowMeta, color: color.text, textDecorationLine: 'underline' },
  modalApplyCard: { marginBottom: space.group },
  modalApplyTitle: { ...typeScale.rowTitle, marginBottom: space.gap },
  modalApplyUrl: { ...typeScale.rowMeta, color: color.text, textDecorationLine: 'underline' },
  modalActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.gap, marginTop: space.group },
  modalGhost: {
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  modalGhostText: { ...typeScale.pillButton, color: color.text },
  modalPrimary: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  modalPrimaryText: { ...typeScale.pillButton, color: color.onAccent },
  ceoAddExternalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.group,
    marginHorizontal: space.screenX,
    marginBottom: space.section,
    minHeight: size.button,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  ceoAddExternalBtnText: { ...typeScale.button, color: color.text },
  ceoModalSafe: { flex: 1, backgroundColor: color.ground },
  ceoModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.screenX,
    paddingTop: space.group,
    paddingBottom: space.gap,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  ceoModalTitle: typeScale.subScreenTitle,
  ceoModalClose: typeScale.rowTitle,
  ceoModalHint: { ...typeScale.caption, paddingHorizontal: space.screenX, paddingTop: space.group, paddingBottom: space.gap },
  ceoFormScroll: { paddingHorizontal: space.screenX, paddingBottom: space.sectionBreak, gap: space.gap },
  ceoEngagementRow: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
  ceoEngagementBtn: {
    flex: 1,
    borderRadius: radius.pill,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  ceoEngagementBtnOn: { backgroundColor: color.selectedFill },
  ceoEngagementBtnText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  ceoEngagementBtnTextOn: { color: color.text },
  ceoLabel: { ...typeScale.label, marginTop: space.group },
  ceoInput: {
    ...typeScale.body,
    marginTop: space.gap,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
  },
  ceoTextArea: { minHeight: size.field * 2, textAlignVertical: 'top', paddingVertical: space.rowY },
  ceoPublishBtn: {
    marginTop: space.section,
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.group,
  },
  ceoPublishBtnDisabled: { opacity: 0.65 },
  ceoPublishBtnText: { ...typeScale.button, color: color.onAccent },
})
