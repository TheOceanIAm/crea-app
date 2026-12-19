import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { router } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ChevronLeft, Share2 } from 'lucide-react-native'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { CreaShimmerBox } from '@/components/CreaLoading'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { CeoPublicProfileView } from '@/components/CeoPublicProfileView'
import { FreelancerPublicProfileContent } from '@/components/profile/FreelancerPublicProfileContent'
import { ShareSheetModal } from '@/components/ShareSheetModal'
import { getAuthUser } from '@/lib/getAuthUser'
import { supabase } from '@/lib/supabase'
import { loadPublicProfile } from '@/lib/loadPublicProfile'
import {
  hydrateSettingsProfileFromDisk,
  readCachedSettingsProfile,
  type SettingsProfileCache,
} from '@/lib/settingsProfileCache'
import { peekWarmedOverview } from '@/lib/warmAppCaches'
import { postSyncFreelancerProfileToWeb } from '@/lib/syncFreelancerProfileApi'
import { mirrorProfilesToFreelancerProfiles } from '@/lib/syncFreelancerProfileToWeb'
import type { FreelancerPublicProfilePayload } from '@/lib/freelancerPublicProfileTypes'
import { ICON_STROKE } from '@/lib/iconTheme'
import { isCeoProfile, isFreelancerProfile } from '@/lib/profileRole'
import { parsePublicProfileWidgets } from '@/lib/publicProfileWidgets'
import type { PublicProfileWidgets } from '@/lib/publicProfileWidgets'
import { loadLiveCeoWidgets } from '@/lib/ceoLiveWidgets'
import { profileShareUrl } from '@/lib/shareLinks'

import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout'

function rateFromCache(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

function payloadFromSettingsCache(
  userId: string,
  cache: SettingsProfileCache
): FreelancerPublicProfilePayload {
  return {
    id: userId,
    name: cache.editName.trim() || null,
    role: cache.role.trim() || null,
    headline: cache.headline.trim() || null,
    location: cache.location.trim() || null,
    bio: cache.bio.trim() || null,
    avatar_url: cache.avatarUrl.trim() || null,
    skills: cache.skillsList,
    equipment: cache.equipmentList,
    portfolio_website: cache.portfolioWebsite.trim() || null,
    portfolio_instagram: cache.portfolioInstagram.trim() || null,
    portfolio_linkedin: cache.portfolioLinkedin.trim() || null,
    portfolio_vimeo: cache.portfolioVimeo.trim() || null,
    portfolio_behance: cache.portfolioBehance.trim() || null,
    portfolio_projects: cache.portfolioProjects,
    day_rate_amount: rateFromCache(cache.dayRate),
    half_day_rate_amount: rateFromCache(cache.halfDayRate),
    rates_currency: cache.ratesCurrency.trim() || null,
    plan_tier: cache.subscriptionTier,
    subscription_tier: cache.subscriptionTier,
    portfolio_items_count: cache.portfolioProjects.length,
  }
}

function readBootPreview(): {
  userId: string | null
  payload: FreelancerPublicProfilePayload | null
} {
  const userId = peekWarmedOverview()?.userId ?? null
  if (!userId) return { userId: null, payload: null }
  const cache = readCachedSettingsProfile(userId)
  if (!cache) return { userId, payload: null }
  return { userId, payload: payloadFromSettingsCache(userId, cache) }
}

export default function ProfilePreviewScreen() {
  const tabBarInset = useFloatingTabBarBottomInset()
  const boot = useMemo(() => readBootPreview(), [])
  const [loading, setLoading] = useState(!boot.payload)
  const [payload, setPayload] = useState<FreelancerPublicProfilePayload | null>(boot.payload)
  const [authUserId, setAuthUserId] = useState<string | null>(boot.userId)
  const [shareOpen, setShareOpen] = useState(false)
  const [liveWidgets, setLiveWidgets] = useState<PublicProfileWidgets | null>(null)
  const [publicFieldsPending, setPublicFieldsPending] = useState(true)
  const paintedFromCacheRef = useRef(Boolean(boot.payload))
  const publicReadyRef = useRef(false)

  const load = useCallback(async () => {
    const user = await getAuthUser()
    if (!user) {
      setAuthUserId(null)
      setLoading(false)
      router.replace('/login')
      return
    }
    setAuthUserId(user.id)

    let cache = readCachedSettingsProfile(user.id)
    if (!cache) {
      await hydrateSettingsProfileFromDisk(user.id)
      cache = readCachedSettingsProfile(user.id)
    }
    if (cache && !publicReadyRef.current) {
      setPayload((current) => {
        if (current) return current
        paintedFromCacheRef.current = true
        return payloadFromSettingsCache(user.id, cache)
      })
      setPublicFieldsPending(true)
      setLoading(false)
    }

    const sync = await postSyncFreelancerProfileToWeb()
    if (!sync.ok) {
      await mirrorProfilesToFreelancerProfiles(user.id)
    }

    const { profile, error } = await loadPublicProfile(user.id)

    if (error || !profile) {
      if (!paintedFromCacheRef.current) setPayload(null)
      setPublicFieldsPending(false)
      setLoading(false)
      return
    }

    paintedFromCacheRef.current = false
    publicReadyRef.current = true
    setPayload(profile)
    setPublicFieldsPending(false)
    setLoading(false)
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const widgetsBase = useMemo(
    () => parsePublicProfileWidgets(payload?.public_profile_widgets),
    [payload?.public_profile_widgets]
  )
  const widgets = liveWidgets ?? widgetsBase

  useEffect(() => {
    let cancelled = false
    if (!payload || !isCeoProfile(payload.role)) {
      setLiveWidgets(null)
      return
    }
    void (async () => {
      const next = await loadLiveCeoWidgets(widgetsBase)
      if (!cancelled) setLiveWidgets(next)
    })()
    return () => {
      cancelled = true
    }
  }, [payload, widgetsBase])

  const profilePublicUrl = useMemo(() => (authUserId ? profileShareUrl(authUserId) : null), [authUserId])
  const profileCardMessage = useMemo(
    () => `${(payload?.name || '').trim() || 'My Crea profile'} — view my profile on Crea`,
    [payload?.name]
  )

  const bottomPad = tabBarInset + 24
  const { contentMaxWidth, horizontalPadding, isTablet } = useResponsiveLayout('wide')
  const topBarStyle = [
    styles.topBar,
    contentMaxWidth != null ? { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' as const } : null,
    isTablet ? { paddingHorizontal: horizontalPadding, paddingBottom: 32 } : null,
  ]

  if (loading) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={topBarStyle}>
            <TouchableOpacity
              style={styles.topBarSide}
              onPress={() => returnToPreviousScreen(router)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
            </TouchableOpacity>
            <View style={styles.topBarTitle} />
            <View style={[styles.topBarSide, styles.topBarSideRight]} />
          </View>
          <View style={styles.previewSkeleton} accessibilityLabel="Loading profile">
            <CreaShimmerBox style={styles.skelKicker} />
            <CreaShimmerBox style={styles.skelBanner} />
            <View style={styles.skelHero}>
              <CreaShimmerBox style={styles.skelAvatar} />
              <View style={styles.skelHeroCopy}>
                <CreaShimmerBox style={styles.skelMeta} />
                <CreaShimmerBox style={styles.skelRate} />
                <CreaShimmerBox style={styles.skelMeta} />
              </View>
            </View>
            <CreaShimmerBox style={styles.skelName} />
            <CreaShimmerBox style={styles.skelHeadline} />
            <CreaShimmerBox style={styles.skelBio} />
            <CreaShimmerBox style={styles.skelBioShort} />
            <View style={styles.skelChips}>
              <CreaShimmerBox style={styles.skelChip} />
              <CreaShimmerBox style={styles.skelChip} />
              <CreaShimmerBox style={styles.skelChip} />
            </View>
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!payload || !authUserId) {
    return (
      <ScreenBackground glow>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <TouchableOpacity style={styles.backRow} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.center}>
          <Text style={styles.emptyTitle}>Profile not loaded</Text>
          <Text style={styles.emptySub}>
            This preview isn’t available right now. Go back and try again.
          </Text>
        </View>
      </SafeAreaView>
      </ScreenBackground>
    )
  }

  const ceo = isCeoProfile(payload.role)
  const freelancer = isFreelancerProfile(payload.role)
  const name = (payload.name ?? '').trim() || 'Crea'
  const avatarUri = (payload.avatar_url ?? '').trim()

  const topBar = (
    <View style={topBarStyle}>
      <TouchableOpacity style={styles.topBarSide} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
        <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
      </TouchableOpacity>
      <Text style={styles.topBarTitle} numberOfLines={1}>
        {name}
      </Text>
      <View style={[styles.topBarSide, styles.topBarSideRight]}>
        <TouchableOpacity
          style={styles.shareIconBtn}
          onPress={() => setShareOpen(true)}
          hitSlop={12}
          accessibilityLabel="Share profile"
        >
          <Share2 size={22} color={color.text} strokeWidth={ICON_STROKE} />
        </TouchableOpacity>
      </View>
    </View>
  )

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      {ceo ? (
        <>
          {topBar}
          <ShareSheetModal
            visible={shareOpen}
            onClose={() => setShareOpen(false)}
            sheetTitle="Share profile"
            shareMessage={profileCardMessage}
            shareUrl={profilePublicUrl}
            mailSubject={`Crea profile: ${name}`}
          />
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[styles.ceoScrollContent, { paddingBottom: bottomPad }]}
            showsVerticalScrollIndicator={Platform.OS !== 'web'}
            nestedScrollEnabled
          >
            <View style={styles.banner}>
              <Text style={styles.bannerTitle}>Public CEO profile</Text>
              <Text style={styles.bannerSub}>
                This is how your public CEO page looks to visitors. Direct messages to you stay one-way: you can message
                users from the app; they cannot start a chat with you.
              </Text>
            </View>
            <CeoPublicProfileView
              name={name}
              headline={payload.headline}
              location={payload.location}
              bio={payload.bio}
              avatarUrl={avatarUri}
              widgets={publicFieldsPending ? { sports: null, goodNews: null } : widgets}
            />
            {publicFieldsPending ? (
              <View style={styles.previewSkeleton} accessibilityLabel="Loading profile widgets">
                <CreaShimmerBox style={styles.skelBanner} />
                <CreaShimmerBox style={styles.skelBio} />
              </View>
            ) : null}
          </ScrollView>
        </>
      ) : (
        <ScrollView
          style={styles.flex}
          contentContainerStyle={{ paddingBottom: bottomPad }}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          showsVerticalScrollIndicator={Platform.OS !== 'web'}
        >
          {topBar}
          <FreelancerPublicProfileContent
            profile={payload}
            userId={authUserId}
            authUserId={authUserId}
            roleKind={freelancer ? 'freelancer' : 'company'}
            previewMode
            publicFieldsPending={publicFieldsPending}
            contentBottomPad={0}
            shareModalOpen={shareOpen}
            onShareModalOpenChange={setShareOpen}
            scrollMode="none"
          />
        </ScrollView>
      )}
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space.section },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.screenX,
    paddingBottom: space.gap,
  },
  topBarSide: { width: size.touch, minHeight: size.touch, alignItems: 'flex-start', justifyContent: 'center' },
  topBarSideRight: { alignItems: 'flex-end' },
  topBarTitle: { ...typeScale.rowTitle, flex: 1, textAlign: 'center', paddingHorizontal: space.gap },
  shareIconBtn: { minWidth: size.touch, minHeight: size.touch, alignItems: 'flex-end', justifyContent: 'center' },
  banner: { marginBottom: space.section },
  bannerTitle: { ...typeScale.label, marginBottom: space.gap },
  bannerSub: typeScale.caption,
  ceoScrollContent: { paddingHorizontal: space.screenX },
  emptyTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  emptySub: { ...typeScale.caption, textAlign: 'center' },
  mono: { ...typeScale.caption, fontFamily: 'monospace' },
  previewSkeleton: { paddingHorizontal: space.screenX, paddingTop: space.gap, gap: space.group },
  skelKicker: { height: space.group, width: '28%', borderRadius: radius.pill },
  skelBanner: { height: space.group, width: '78%', borderRadius: radius.pill },
  skelHero: { flexDirection: 'row', alignItems: 'center', gap: space.group, marginTop: space.gap },
  skelAvatar: {
    width: size.touch + size.avatar,
    height: size.touch + size.avatar,
    borderRadius: radius.pill,
  },
  skelHeroCopy: { flex: 1, gap: space.gap },
  skelMeta: { height: space.group, width: '42%', borderRadius: radius.pill },
  skelRate: { height: space.section, width: '56%', borderRadius: radius.pill },
  skelName: { height: space.sectionBreak, width: '62%', borderRadius: radius.pill },
  skelHeadline: { height: space.group, width: '36%', borderRadius: radius.pill },
  skelBio: { height: space.group, width: '92%', borderRadius: radius.pill },
  skelBioShort: { height: space.group, width: '70%', borderRadius: radius.pill },
  skelChips: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
  skelChip: { height: size.touch, width: size.touch + size.avatar, borderRadius: radius.pill },
})
