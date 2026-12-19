import { useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Image,
  Linking,
  TouchableOpacity,
  Platform,
} from 'react-native'
import { BlurView } from 'expo-blur'
import { useRouter } from 'expo-router'
import { setScreenReturn } from '@/lib/screenReturn'
import {
  ChevronRight,
  Play,
} from 'lucide-react-native'
import { AvailabilityMonthPreview } from '@/components/profile/AvailabilityMonthPreview'
import { CreaShimmerBox } from '@/components/CreaLoading'
import { BookFreelancerModal } from '@/components/profile/BookFreelancerModal'
import { PortfolioVideoModal } from '@/components/profile/PortfolioVideoModal'
import { ShareSheetModal } from '@/components/ShareSheetModal'
import { SocialLinkButton } from '@/components/SocialLinkButton'
import { parseAvailabilityCalendar } from '@/lib/availabilityCalendar'
import { ICON_STROKE, ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { blur, color, radius, size, space, type as typeScale } from '@/lib/theme'
import type { FreelancerPublicProfilePayload } from '@/lib/freelancerPublicProfileTypes'
import { money } from '@/lib/invoiceFormatting'
import { buildProfileSocialLinks } from '@/lib/profileSocialLinks'
import { isCeoProfile, isCompanyProfile, isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { canFreelancerCreatePrivateProjects, isFreelancerProPlanTier } from '@/lib/freelancerPlan'
import { loadProToolsPlan } from '@/lib/proEntitlement'
import { enrichPortfolioProjectsThumbnails } from '@/lib/freelancerPortfolioTable'
import { nativeBinaryHasWebView } from '@/lib/nativeWebView'
import { portfolioVideoEmbed, type PortfolioVideoEmbed } from '@/lib/portfolioVideoEmbed'
import { parsePortfolioProjects, type PortfolioProject } from '@/lib/profileSettingsExtras'
import { profileShareUrl } from '@/lib/shareLinks'
import { supabase } from '@/lib/supabase'
import { normalizePublicProfileRpc } from '@/lib/normalizePublicProfileRpc'
import { formatProfileLocationEnglish } from '@/lib/formatProfileLocationEnglish'
import { formatBudgetDisplay } from '@/lib/budgetFormatting'
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout'
import { isLandscapeWindow } from '@/lib/responsiveLayout'

const WORK_CARD_WIDTH = 240
const WORK_THUMB_HEIGHT = (WORK_CARD_WIDTH * 9) / 16
const WORK_TITLE_SIZE = typeScale.rowTitle.fontSize ?? 16
const WORK_META_SIZE = typeScale.rowMeta.fontSize ?? 13
const WORK_ROW_HEIGHT =
  WORK_THUMB_HEIGHT + space.gap + WORK_TITLE_SIZE * 2 + space.group + WORK_META_SIZE + space.gap

function strTrim(v: string | null | undefined): string {
  if (v == null) return ''
  return typeof v === 'string' ? v.trim() : ''
}

function projectSubtitle(p: PortfolioProject): string {
  const r = strTrim(p.role)
  if (r) return r
  return strTrim(p.client)
}

type Props = {
  profile: FreelancerPublicProfilePayload
  userId: string
  authUserId: string | null
  /** Freelancer vs company public layout (rates, availability, stats apply to freelancers). */
  roleKind: 'freelancer' | 'company'
  /** Extra bottom padding (e.g. tab bar in profile preview). */
  contentBottomPad?: number
  /** When true, show a note that this matches the public link (preview screen). */
  previewMode?: boolean
  /** Optional: control share sheet from parent (e.g. header Share button on `/profile/:id`). */
  shareModalOpen?: boolean
  onShareModalOpenChange?: (open: boolean) => void
  /**
   * `inner` = this component owns a vertical ScrollView (default).
   * `none` = render body only; parent screen must wrap in ScrollView (fixes missing sections on some devices).
   */
  scrollMode?: 'inner' | 'none'
  /** Preview shell from Settings cache: availability is not in that cache yet. */
  publicFieldsPending?: boolean
}

export function FreelancerPublicProfileContent({
  profile,
  userId,
  authUserId,
  roleKind,
  contentBottomPad = 40,
  previewMode = false,
  shareModalOpen: shareModalOpenProp,
  onShareModalOpenChange,
  scrollMode = 'inner',
  publicFieldsPending = false,
}: Props) {
  const isFreelancer = roleKind === 'freelancer'
  const profileNorm = useMemo(() => normalizePublicProfileRpc(profile), [profile])
  const router = useRouter()
  const [shareOpenInternal, setShareOpenInternal] = useState(false)
  const shareOpen = shareModalOpenProp !== undefined ? shareModalOpenProp : shareOpenInternal
  const setShareOpen = onShareModalOpenChange ?? setShareOpenInternal
  const [viewerCanUseAvailabilityInvite, setViewerCanUseAvailabilityInvite] = useState(false)
  const [bookingSelection, setBookingSelection] = useState<Set<string> | null>(null)
  const [companyJobs, setCompanyJobs] = useState<
    {
      id: string
      title: string
      category: string
      budget_type: string
      budget_amount: number | null
      budget_currency: string | null
      location_type: string
    }[]
  >([])
  const [companyJobsLoading, setCompanyJobsLoading] = useState(false)
  const [visibleProjectCount, setVisibleProjectCount] = useState(6)
  const [playingProject, setPlayingProject] = useState<{
    title: string
    client: string
    embed: PortfolioVideoEmbed
  } | null>(null)

  const parsedProjects = useMemo(
    () => parsePortfolioProjects(profileNorm.portfolio_projects),
    [profileNorm.portfolio_projects]
  )
  const [projects, setProjects] = useState<PortfolioProject[]>(parsedProjects)

  useEffect(() => {
    let cancelled = false
    setProjects(parsedProjects)
    void (async () => {
      const enriched = await enrichPortfolioProjectsThumbnails(parsedProjects)
      if (!cancelled) setProjects(enriched)
    })()
    return () => {
      cancelled = true
    }
  }, [parsedProjects])

  const skills = useMemo(() => profileNorm.skills as string[], [profileNorm.skills])
  const equipment = useMemo(() => profileNorm.equipment as string[], [profileNorm.equipment])

  useEffect(() => {
    let cancelled = false
    if (!authUserId) {
      setViewerCanUseAvailabilityInvite(false)
      return
    }
    ;(async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      const { data: p } = await supabase.from('profiles').select('role').eq('id', authUserId).maybeSingle()
      if (cancelled) return
      const role = resolveAppRole(p?.role, user)
      const plan = user ? await loadProToolsPlan(user.id) : 'free'
      const freelancerCanCreatePrivate = canFreelancerCreatePrivateProjects(plan)
      setViewerCanUseAvailabilityInvite(
        Boolean(user) &&
          (isCompanyProfile(role) || (isFreelancerProfile(role) && freelancerCanCreatePrivate)) &&
          !isCeoProfile(role)
      )
    })()
    return () => {
      cancelled = true
    }
  }, [authUserId])

  useEffect(() => {
    if (isFreelancer || !userId) {
      setCompanyJobs([])
      setCompanyJobsLoading(false)
      return
    }
    let cancelled = false
    setCompanyJobsLoading(true)
    void (async () => {
      const { data, error } = await supabase
        .from('jobs')
        .select('id, title, category, budget_type, budget_amount, budget_currency, location_type, status')
        .eq('company_id', userId)
        .eq('status', 'active')
        .eq('is_solo_workspace', false)
        .order('created_at', { ascending: false })
        .limit(40)
      if (cancelled) return
      if (!error && Array.isArray(data)) {
        setCompanyJobs(data)
      } else {
        setCompanyJobs([])
      }
      setCompanyJobsLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [isFreelancer, userId])

  useEffect(() => {
    setVisibleProjectCount(6)
  }, [projects.length])

  const visibleProjects = useMemo(
    () => projects.slice(0, visibleProjectCount),
    [projects, visibleProjectCount]
  )
  const hasMoreProjects = visibleProjects.length < projects.length

  const calendar = useMemo(
    () => parseAvailabilityCalendar(profileNorm.availability_calendar),
    [profileNorm.availability_calendar]
  )

  const jobBookedIso = useMemo(() => {
    const raw = profileNorm.calendar_busy_dates
    if (!Array.isArray(raw) || raw.length === 0) return undefined
    const next = new Set<string>()
    for (const x of raw) {
      const s = typeof x === 'string' ? x.trim() : String(x).trim()
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) next.add(s)
    }
    return next.size > 0 ? next : undefined
  }, [profileNorm.calendar_busy_dates])

  const socials = useMemo(() => buildProfileSocialLinks(profileNorm), [profileNorm])

  const shareUrl = useMemo(() => profileShareUrl(userId), [userId])

  const name = strTrim(profileNorm.name) || 'Crea member'
  const avatarUri = profileNorm.avatar_url?.trim() ?? ''
  const showImage = /^https?:\/\//i.test(avatarUri)
  const letter = name.charAt(0).toUpperCase() || '?'
  const headlineDisplay = strTrim(profileNorm.headline)
  const locationDisplay = formatProfileLocationEnglish(profileNorm.location)
  const bioDisplay = strTrim(profileNorm.bio)
  const cur = profileNorm.rates_currency ?? 'EUR'
  const dayRate = profileNorm.day_rate_amount ?? null
  const halfDay = profileNorm.half_day_rate_amount ?? null
  const publicPlanTier = String(
    (profileNorm as Record<string, unknown>).plan_tier ??
      (profileNorm as Record<string, unknown>).subscription_tier ??
      'free'
  )
    .trim()
    .toLowerCase()
  const canShowPublicRates = publicPlanTier !== 'workspace' && publicPlanTier !== 'free'
  const availabilityStatus = strTrim(profileNorm.availability_status)
  const availabilityDetails = strTrim(profileNorm.availability_details)
  const shareMessage = `${name} — view on Crea`
  const viewingOwn = Boolean(authUserId && authUserId === userId)
  const companyAvailabilityInvite =
    Boolean(authUserId) &&
    viewerCanUseAvailabilityInvite &&
    isFreelancer &&
    !viewingOwn &&
    !isCeoProfile(profileNorm.role)

  const { windowWidth, windowHeight, isTablet, contentMaxWidth, horizontalPadding } =
    useResponsiveLayout('wide')
  const isTabletLandscape = isTablet && isLandscapeWindow(windowWidth, windowHeight)
  const isTabletPortrait = isTablet && !isTabletLandscape
  const avatarSize = isTabletLandscape ? 92 : isTablet ? 104 : 86
  const avatarRadius = avatarSize / 2
  const workPagePad = isTablet ? horizontalPadding : space.screenX
  const scrollPadStyle = [
    styles.scrollPad,
    contentMaxWidth != null ? { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' as const } : null,
    isTablet ? { paddingHorizontal: horizontalPadding, paddingTop: 16 } : null,
  ]
  const avatarStyle = { width: avatarSize, height: avatarSize, borderRadius: avatarRadius }

  const renderWorkTile = (proj: PortfolioProject, i: number) => {
    const sub = projectSubtitle(proj)
    const link = strTrim(proj.link)
    const embed = portfolioVideoEmbed(link)
    const openProject = () => {
      if (embed && Platform.OS !== 'web' && nativeBinaryHasWebView()) {
        setPlayingProject({ title: proj.title, client: sub, embed })
        return
      }
      const u = embed?.watchUrl || link
      if (u) Linking.openURL(u).catch(() => {})
    }
    return (
      <TouchableOpacity
        key={`${proj.title}-${i}`}
        style={styles.workTile}
        activeOpacity={0.85}
        onPress={openProject}
        disabled={!link}
      >
        <View style={styles.workMedia}>
          {proj.image_url ? (
            <Image source={{ uri: proj.image_url }} style={styles.workThumb} />
          ) : (
            <View style={styles.workThumbPlaceholder}>
              <Text style={styles.workThumbLetter}>{proj.title.charAt(0).toUpperCase() || '•'}</Text>
            </View>
          )}
          {embed ? (
            <View style={styles.playBadge} pointerEvents="none">
              <View style={styles.playCircle}>
                {Platform.OS === 'ios' ? (
                  <BlurView intensity={blur.control} tint="dark" style={StyleSheet.absoluteFill} />
                ) : (
                  <BlurView
                    intensity={blur.control}
                    tint="dark"
                    style={StyleSheet.absoluteFill}
                    experimentalBlurMethod="dimezisBlurView"
                  />
                )}
                <Play size={16} color={color.text} fill={color.text} strokeWidth={ICON_STROKE} />
              </View>
            </View>
          ) : null}
        </View>
        <Text style={styles.workTileTitle} numberOfLines={2}>
          {proj.title}
        </Text>
        {sub ? (
          <Text style={styles.workTileSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </TouchableOpacity>
    )
  }

  const renderWorkGrid = () => (
    <>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={WORK_CARD_WIDTH + space.group}
        snapToAlignment="start"
        disableIntervalMomentum
        contentContainerStyle={[styles.workCarouselContent, { paddingRight: workPagePad }]}
        style={[styles.workCarousel, { marginRight: -workPagePad }]}
      >
        {visibleProjects.map((proj, i) => renderWorkTile(proj, i))}
      </ScrollView>
      {hasMoreProjects ? (
        <TouchableOpacity
          onPress={() => setVisibleProjectCount((n) => n + 6)}
          style={styles.moreProjectsBtn}
          activeOpacity={0.85}
        >
          <Text style={styles.moreProjectsBtnText}>
            Load more ({projects.length - visibleProjects.length} left)
          </Text>
        </TouchableOpacity>
      ) : null}
    </>
  )

  const renderWorkSection = (landscapeFooter = false) => {
    if (isFreelancer) {
      return (
        <View style={[styles.block, landscapeFooter && styles.workLandscapeFooter]}>
          <Text style={styles.blockTitle}>Work</Text>
          {projects.length > 0 ? renderWorkGrid() : <Text style={styles.emptyHint}>No portfolio items yet.</Text>}
        </View>
      )
    }
    if (projects.length === 0) return null
    return (
      <View style={[styles.block, landscapeFooter && styles.workLandscapeFooter]}>
        <Text style={styles.blockTitle}>Work</Text>
        {renderWorkGrid()}
      </View>
    )
  }

  const renderAvailabilityPills = () =>
    publicFieldsPending && isFreelancer ? (
      <View style={styles.igPillRow}>
        <CreaShimmerBox style={styles.pendingPill} />
        <CreaShimmerBox style={styles.pendingPill} />
      </View>
    ) : (isFreelancer && availabilityStatus) ||
    (isFreelancer && profileNorm.open_to_remote) ||
    (isFreelancer && profileNorm.open_to_travel) ? (
      <View style={styles.igPillRow}>
        {isFreelancer && availabilityStatus ? (
          <View style={[styles.rolePill, styles.availPill]}>
            <Text style={styles.rolePillText}>{availabilityStatus}</Text>
          </View>
        ) : null}
        {isFreelancer && profileNorm.open_to_remote ? (
          <View style={[styles.rolePill, styles.tagPill]}>
            <Text style={styles.tagPillText}>Remote</Text>
          </View>
        ) : null}
        {isFreelancer && profileNorm.open_to_travel ? (
          <View style={[styles.rolePill, styles.tagPill]}>
            <Text style={styles.tagPillText}>Travel</Text>
          </View>
        ) : null}
      </View>
    ) : null

  const renderSocialIcons = () =>
    socials.length > 0 ? (
      <View style={styles.igSocialIconRow}>
        {socials.map((s) => (
          <SocialLinkButton
            key={s.platform}
            platform={s.platform}
            url={s.url}
            accessibilityLabel={s.label}
          />
        ))}
      </View>
    ) : null

  const renderAvatarAndRate = () => (
    <View style={styles.igTopRow}>
      {showImage ? (
        <Image source={{ uri: avatarUri }} style={[styles.igAvatar, avatarStyle]} />
      ) : (
        <View style={[styles.igAvatarPlaceholder, avatarStyle]}>
          <Text style={styles.igAvatarLetter}>{letter}</Text>
        </View>
      )}
      {isFreelancer && canShowPublicRates && dayRate != null ? (
        <View style={styles.igRateAside}>
          <Text style={styles.igRateLabel}>Day rate</Text>
          <Text style={[styles.igRateValue, isTablet && styles.igRateValueTablet]}>{money(dayRate, cur)}</Text>
          {halfDay != null ? <Text style={styles.igRateSub}>Half day {money(halfDay, cur)}</Text> : null}
        </View>
      ) : null}
    </View>
  )

  const renderProfileHeader = () => {
    const bioBlock =
      bioDisplay || (!isFreelancer && !bioDisplay && !headlineDisplay && !locationDisplay) ? (
        <View style={styles.igBio}>
          {bioDisplay ? (
            <Text style={[styles.igBioLine, isTablet && styles.igBioLineTablet]}>{bioDisplay}</Text>
          ) : null}
          {!bioDisplay && !headlineDisplay && !locationDisplay && !isFreelancer ? (
            <Text style={styles.igBioMuted}>No company description yet.</Text>
          ) : null}
        </View>
      ) : null

    return (
      <View style={[styles.igHeader, isTablet && styles.igHeaderTablet]}>
        {renderAvatarAndRate()}
        <View style={styles.igNameRow}>
          <Text style={[styles.igName, isTablet && styles.igNameTablet]} numberOfLines={1}>
            {name}
          </Text>
          {isFreelancer && isFreelancerProPlanTier(publicPlanTier) ? (
            <View style={styles.proPill}>
              <Text style={styles.proPillText}>Pro</Text>
            </View>
          ) : null}
          {locationDisplay ? (
            <Text style={[styles.igLocation, isTablet && styles.igLocationTablet]} numberOfLines={1}>
              {locationDisplay}
            </Text>
          ) : null}
        </View>
        {headlineDisplay ? (
          <View style={styles.yellowPill}>
            <Text style={[styles.yellowPillText, isTablet && styles.yellowPillTextTablet]}>{headlineDisplay}</Text>
          </View>
        ) : null}
        {bioBlock}
        {renderAvailabilityPills()}
        {renderSocialIcons()}
      </View>
    )
  }

  const showTabletMetaRow =
    isTabletPortrait && isFreelancer && skills.length > 0 && equipment.length > 0

  const renderCompanyJobs = () =>
    !isFreelancer ? (
      <View style={styles.block}>
        <Text style={styles.blockTitle}>Posted jobs</Text>
        {companyJobsLoading ? (
          <Text style={styles.emptyHint}>Loading jobs…</Text>
        ) : companyJobs.length === 0 ? (
          <Text style={styles.emptyHint}>No open jobs right now.</Text>
        ) : (
          companyJobs.map((job) => (
            <TouchableOpacity
              key={job.id}
              style={styles.jobRow}
              activeOpacity={0.85}
              onPress={() => router.push(`/(tabs)/jobs/${job.id}`)}
            >
              <View style={styles.jobRowBody}>
                <Text style={styles.jobRowTitle} numberOfLines={2}>
                  {job.title}
                </Text>
                <Text style={styles.jobRowMeta} numberOfLines={2}>
                  {[
                    strTrim(job.category),
                    formatBudgetDisplay({
                      budget_type: job.budget_type,
                      budget_amount: job.budget_amount,
                      budget_currency: job.budget_currency,
                    }),
                    strTrim(job.location_type),
                  ]
                    .filter((x) => x.length > 0)
                    .join(' · ')}
                </Text>
              </View>
              <ChevronRight size={16} color={color.textDisabled} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
          ))
        )}
      </View>
    ) : null

  const renderSkillsBlock = (compact = false, asideFirst = false, landscapeMetaRow = false) => {
    if (isFreelancer) {
      return (
        <View
          style={[
            styles.block,
            compact && styles.blockCompact,
            asideFirst && styles.blockAsideFirst,
            landscapeMetaRow && styles.blockLandscapeMeta,
          ]}
        >
          <Text style={styles.blockTitle}>Skills</Text>
          {skills.length > 0 ? (
            <View style={styles.chipRow}>
              {skills.map((s) => (
                <View key={s} style={styles.chip}>
                  <Text style={styles.chipText}>{s}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.emptyHint}>No skills listed yet.</Text>
          )}
        </View>
      )
    }
    if (skills.length === 0) return null
    return (
      <View
        style={[
          styles.block,
          compact && styles.blockCompact,
          asideFirst && styles.blockAsideFirst,
          landscapeMetaRow && styles.blockLandscapeMeta,
        ]}
      >
        <Text style={styles.blockTitle}>Skills</Text>
        <View style={styles.chipRow}>
          {skills.map((s) => (
            <View key={s} style={styles.chip}>
              <Text style={styles.chipText}>{s}</Text>
            </View>
          ))}
        </View>
      </View>
    )
  }

  const renderEssentialsBlock = (compact = false, landscapeMetaRow = false) =>
    isFreelancer && equipment.length > 0 ? (
      <View
        style={[
          styles.block,
          compact && styles.blockCompact,
          landscapeMetaRow && styles.blockLandscapeMeta,
        ]}
      >
        <Text style={styles.blockTitle}>Essentials</Text>
        {equipment.map((item) => (
          <View key={item} style={styles.essentialRow}>
            <Text style={styles.essentialMark}>✓</Text>
            <Text style={styles.essentialText}>{item}</Text>
          </View>
        ))}
      </View>
    ) : null

  const renderAvailabilityNote = (asideFirst = false) =>
    publicFieldsPending && isFreelancer ? (
      <View style={[styles.block, asideFirst && styles.blockAsideFirst]}>
        <CreaShimmerBox style={styles.pendingLine} />
        <CreaShimmerBox style={styles.pendingLineShort} />
      </View>
    ) : isFreelancer && availabilityDetails ? (
      <View style={[styles.block, asideFirst && styles.blockAsideFirst]}>
        <Text style={styles.blockTitle}>Availability note</Text>
        <Text style={styles.bio}>{availabilityDetails}</Text>
      </View>
    ) : null

  const renderCalendarSection = (asideFirst = false) =>
    publicFieldsPending && isFreelancer ? (
      <View style={[styles.block, asideFirst && styles.blockAsideFirst]} accessibilityLabel="Loading availability">
        <CreaShimmerBox style={styles.pendingLine} />
        <CreaShimmerBox style={styles.pendingCalendar} />
      </View>
    ) : isFreelancer ? (
      <View style={asideFirst ? styles.blockAsideFirst : undefined}>
        <AvailabilityMonthPreview
        calendar={calendar}
        anchor={new Date()}
        interactive={companyAvailabilityInvite}
        alwaysShow
        jobBookedIso={jobBookedIso}
        committedBookingIsos={bookingSelection ?? undefined}
        onCommitBookingSelection={
          companyAvailabilityInvite
            ? (isos) => {
                if (isos.size === 0) return
                setBookingSelection(new Set(isos))
              }
            : undefined
        }
        />
      </View>
    ) : null

  const renderProfileFooter = () => (
    <>
      {isFreelancer && previewMode && authUserId && authUserId === userId ? (
        <TouchableOpacity
          style={styles.availabilityPreviewLink}
          onPress={() => {
            setScreenReturn('/(tabs)/profile-preview')
            router.push('/(tabs)/availability')
          }}
          activeOpacity={0.85}
          accessibilityRole="link"
          accessibilityLabel="Manage availability calendar"
        >
          <Text style={styles.availabilityPreviewLinkText}>Manage availability</Text>
          <ChevronRight size={16} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
        </TouchableOpacity>
      ) : null}

      {isFreelancer ? (
        <TouchableOpacity
          style={styles.browseLink}
          onPress={() => router.push('/(tabs)/talent-pool')}
          activeOpacity={0.85}
        >
          <Text style={styles.browseLinkText}>Browse more freelancers →</Text>
        </TouchableOpacity>
      ) : null}
    </>
  )

  const scrollContent = (
    <>
      {previewMode ? (
        <View style={styles.previewBanner}>
          <Text style={styles.previewBannerTitle}>Public profile</Text>
          <Text style={styles.previewBannerSub}>This is how companies and other users see your profile.</Text>
        </View>
      ) : null}

      {isTabletLandscape ? (
        <>
          <View style={styles.tabletSplit}>
            <View style={styles.tabletPrimary}>
              {renderProfileHeader()}
              {renderCompanyJobs()}
            </View>
            <View style={styles.tabletAside}>
              {renderAvailabilityNote(true)}
              {renderCalendarSection(!availabilityDetails)}
              {renderProfileFooter()}
            </View>
          </View>
          {(isFreelancer && (skills.length > 0 || equipment.length > 0)) || (!isFreelancer && skills.length > 0) ? (
            <View style={[styles.tabletSplit, styles.tabletSkillsEssentialsRow]}>
              <View style={styles.tabletPrimary}>{renderSkillsBlock(false, false, true)}</View>
              <View style={styles.tabletAside}>{renderEssentialsBlock(false, true)}</View>
            </View>
          ) : null}
          {renderWorkSection(true)}
        </>
      ) : (
        <>
          {renderProfileHeader()}
          {renderCompanyJobs()}
          {renderAvailabilityNote()}
          {showTabletMetaRow ? (
            <View style={styles.tabletMetaRow}>
              <View style={styles.tabletMetaCol}>{renderSkillsBlock(true)}</View>
              <View style={styles.tabletMetaCol}>{renderEssentialsBlock(true)}</View>
            </View>
          ) : (
            <>
              {renderSkillsBlock()}
              {renderEssentialsBlock()}
            </>
          )}
          {renderWorkSection()}
          {renderCalendarSection()}
          {renderProfileFooter()}
        </>
      )}
    </>
  )

  return (
    <View style={scrollMode === 'inner' ? styles.root : styles.embedRoot}>
      {playingProject ? (
        <PortfolioVideoModal
          title={playingProject.title}
          client={playingProject.client}
          embed={playingProject.embed}
          onClose={() => setPlayingProject(null)}
        />
      ) : null}

      <ShareSheetModal
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        sheetTitle="Share profile"
        shareMessage={shareMessage}
        shareUrl={shareUrl}
        mailSubject={`Crea profile: ${name}`}
      />

      {authUserId && companyAvailabilityInvite && bookingSelection != null && bookingSelection.size > 0 ? (
        <BookFreelancerModal
          visible
          onClose={() => setBookingSelection(null)}
          companyUserId={authUserId}
          freelancerId={userId}
          freelancerName={name}
          freelancerAvatarUrl={showImage ? avatarUri : null}
          freelancerLetter={letter}
          dayRateAmount={dayRate}
          ratesCurrency={cur}
          selectedIsos={bookingSelection}
          onInviteSent={(conversationId) => {
            setBookingSelection(null)
            router.push(`/conversation/${conversationId}`)
          }}
        />
      ) : null}

      {scrollMode === 'inner' ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[scrollPadStyle, { paddingBottom: contentBottomPad }]}
          showsVerticalScrollIndicator={Platform.OS !== 'web'}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {scrollContent}
        </ScrollView>
      ) : (
        <View style={[scrollPadStyle, { paddingBottom: contentBottomPad }]}>{scrollContent}</View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  embedRoot: { width: '100%' },
  scroll: { flex: 1 },
  scrollPad: { paddingHorizontal: space.screenX, width: '100%' },
  emptyHint: { ...typeScale.rowMeta, fontStyle: 'italic' },
  previewBanner: { marginBottom: space.section, gap: space.gap },
  previewBannerTitle: typeScale.label,
  previewBannerSub: typeScale.caption,
  igHeader: { marginBottom: space.section, gap: space.rowY },
  igHeaderTablet: { marginBottom: space.section },
  tabletSplit: { flexDirection: 'row', alignItems: 'flex-start', gap: space.section, marginTop: space.gap },
  workLandscapeFooter: { marginTop: space.section },
  tabletPrimary: { flex: 0.58, minWidth: 0 },
  tabletAside: { flex: 0.42, minWidth: 280, maxWidth: 420 },
  tabletSkillsEssentialsRow: {
    alignItems: 'stretch',
    borderTopWidth: 1,
    borderTopColor: color.line,
    paddingTop: space.section,
    marginTop: space.gap,
  },
  blockLandscapeMeta: { marginBottom: 0, borderTopWidth: 0, paddingTop: 0, flex: 1 },
  tabletMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.section,
    marginBottom: space.section,
    borderTopWidth: 1,
    borderTopColor: color.line,
    paddingTop: space.section,
  },
  tabletMetaCol: { flex: 1, minWidth: 0 },
  igTopRow: { flexDirection: 'row', alignItems: 'center', gap: space.section },
  igRateAside: { flex: 1, justifyContent: 'center', minWidth: 0, gap: space.gap },
  igRateLabel: typeScale.label,
  igRateValue: typeScale.metric,
  igRateValueTablet: typeScale.hero,
  igRateSub: typeScale.caption,
  igAvatar: { width: 86, height: 86, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  igAvatarPlaceholder: {
    width: 86,
    height: 86,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  igAvatarLetter: typeScale.screenTitle,
  igNameRow: { flexDirection: 'row', alignItems: 'center', gap: space.rowY },
  igName: { ...typeScale.screenTitle, flex: 1 },
  igNameTablet: typeScale.hero,
  proPill: {
    borderWidth: 1,
    borderColor: color.lineOnGlass,
    borderRadius: radius.tile,
    paddingHorizontal: space.gap,
    paddingVertical: 2,
  },
  proPillText: { ...typeScale.tag, color: color.textOnGlass },
  igLocation: { ...typeScale.rowMeta, flexShrink: 1, maxWidth: '48%', textAlign: 'right' },
  igLocationTablet: typeScale.pillButton,
  igBio: { gap: 2 },
  igBioLine: typeScale.body,
  igBioLineTablet: typeScale.body,
  igBioMuted: { ...typeScale.body, color: color.textMuted },
  igPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  pendingPill: { height: size.touch, width: size.touch + size.avatar, borderRadius: radius.pill },
  pendingLine: { height: space.group, width: '42%', borderRadius: radius.pill },
  pendingLineShort: { height: space.group, width: '68%', borderRadius: radius.pill },
  pendingCalendar: { height: size.touch * 4, width: '100%', borderRadius: radius.tile },
  yellowPill: { alignSelf: 'flex-start' },
  yellowPillText: { ...typeScale.pillButton, color: color.textOnGlass },
  yellowPillTextTablet: { ...typeScale.pillButton, color: color.textOnGlass },
  igSocialIconRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  rolePill: {
    paddingHorizontal: space.rowY,
    paddingVertical: space.gap,
    borderRadius: radius.pill,
    backgroundColor: color.goodFill,
  },
  availPill: { backgroundColor: color.goodFill },
  rolePillText: { ...typeScale.tag, color: color.text },
  tagPill: { backgroundColor: color.fieldFill },
  tagPillText: { ...typeScale.tag, color: color.text },
  block: {
    marginBottom: space.section,
    borderTopWidth: 1,
    borderTopColor: color.line,
    paddingTop: space.section,
    gap: space.rowY,
  },
  blockCompact: { marginBottom: 0, borderTopWidth: 0, paddingTop: 0 },
  blockFlush: { borderTopWidth: 0, paddingTop: 0 },
  blockAsideFirst: { borderTopWidth: 0, paddingTop: 0 },
  blockTitle: typeScale.label,
  bio: typeScale.body,
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  chip: {
    paddingVertical: space.gap,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  chipText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  essentialRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.rowY },
  essentialMark: { ...typeScale.body, color: color.good, width: 18 },
  essentialText: { ...typeScale.body, flex: 1 },
  workCarousel: { flexGrow: 0, height: WORK_ROW_HEIGHT },
  workCarouselContent: { gap: space.group },
  workTile: { width: WORK_CARD_WIDTH },
  workMedia: { width: '100%' },
  workThumb: {
    width: '100%',
    height: WORK_THUMB_HEIGHT,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
  },
  playBadge: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: color.glassFill,
    borderWidth: 1,
    borderColor: color.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workThumbPlaceholder: {
    width: '100%',
    height: WORK_THUMB_HEIGHT,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  workThumbLetter: { ...typeScale.subScreenTitle, color: color.textMuted },
  workTileTitle: { ...typeScale.rowTitle, marginTop: space.gap },
  workTileSub: { ...typeScale.rowMeta, marginTop: space.gap },
  moreProjectsBtn: { marginTop: space.gap, alignSelf: 'center', minHeight: 44, justifyContent: 'center' },
  moreProjectsBtnText: { ...typeScale.pillButton, color: color.text },
  availabilityPreviewLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    minHeight: 44,
  },
  availabilityPreviewLinkText: { ...typeScale.pillButton, color: color.text },
  browseLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  browseLinkText: { ...typeScale.pillButton, color: color.text },
  companyDetailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.rowY },
  jobRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.rowY,
    paddingVertical: space.rowY,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
  },
  jobRowBody: { flex: 1, minWidth: 0, gap: 3 },
  jobRowTitle: typeScale.rowTitle,
  jobRowMeta: typeScale.rowMeta,
})
