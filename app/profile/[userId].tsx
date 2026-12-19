import { useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Pressable,
  Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ChevronLeft, Share2 } from 'lucide-react-native'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, size, space, type as typeScale } from '@/lib/theme'
import { CeoPublicProfileView } from '@/components/CeoPublicProfileView'
import { FreelancerPublicProfileContent } from '@/components/profile/FreelancerPublicProfileContent'
import { supabase } from '@/lib/supabase'
import { loadPublicProfile } from '@/lib/loadPublicProfile'
import { firstRouteParam } from '@/lib/routeParams'
import type { FreelancerPublicProfilePayload } from '@/lib/freelancerPublicProfileTypes'
import { isCeoProfile, isFreelancerProfile } from '@/lib/profileRole'
import { parsePublicProfileWidgets } from '@/lib/publicProfileWidgets'
import type { PublicProfileWidgets } from '@/lib/publicProfileWidgets'
import { loadLiveCeoWidgets } from '@/lib/ceoLiveWidgets'
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout'
import { FloatingTabBarOverlay } from '@/components/FloatingTabBarOverlay'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'

function strTrim(v: string | null | undefined): string {
  if (v == null) return ''
  return typeof v === 'string' ? v.trim() : ''
}

export default function PublicProfileShareScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ userId: string | string[] }>()
  const userId = useMemo(() => firstRouteParam(params.userId), [params.userId])
  const { contentMaxWidth, horizontalPadding, isTablet } = useResponsiveLayout('wide')
  const tabBarInset = useFloatingTabBarBottomInset()
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<FreelancerPublicProfilePayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [authUserId, setAuthUserId] = useState<string | null>(null)
  const [liveWidgets, setLiveWidgets] = useState<PublicProfileWidgets | null>(null)

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setAuthUserId(data.user?.id ?? null))
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!userId) {
        setLoading(false)
        setProfile(null)
        return
      }
      setLoading(true)
      const { profile: next, error: loadErr } = await loadPublicProfile(userId)
      if (cancelled) return
      if (loadErr) {
        setError(loadErr)
        setProfile(null)
      } else if (next) {
        setProfile(next)
        setError(null)
      } else {
        setProfile(null)
        setError(null)
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [userId])

  const ceo = isCeoProfile(profile?.role ?? null)
  const widgetsBase = useMemo(
    () => parsePublicProfileWidgets(profile?.public_profile_widgets),
    [profile?.public_profile_widgets]
  )
  const widgets = liveWidgets ?? widgetsBase

  useEffect(() => {
    let cancelled = false
    if (!profile || !ceo) {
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
  }, [ceo, profile, widgetsBase])

  if (loading) {
    return (
      <ScreenBackground glow>
        <View style={styles.center}>
          <ActivityIndicator color={color.text} size="large" />
        </View>
      </ScreenBackground>
    )
  }

  if (error) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <ScrollView contentContainerStyle={styles.scrollPad}>
            <Text style={styles.brand}>Crea</Text>
            <Text style={styles.title}>Couldn’t load this profile</Text>
            <Text style={styles.body}>This profile isn’t available right now. Try again in a moment.</Text>
          </ScrollView>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (!profile) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <ScrollView contentContainerStyle={styles.scrollPad}>
            <Text style={styles.brand}>Crea</Text>
            <Text style={styles.title}>Profile not found</Text>
            <Text style={styles.body}>This user may not exist or the link is invalid.</Text>
          </ScrollView>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  const name = strTrim(profile.name) || 'Crea member'
  const avatarUri = profile.avatar_url?.trim() ?? ''

  if (ceo) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <ScrollView contentContainerStyle={styles.ceoScrollPad} showsVerticalScrollIndicator={false}>
            <Text style={styles.brand}>Crea</Text>
            <Text style={styles.kicker}>Public CEO profile</Text>
            <CeoPublicProfileView
              name={name}
              headline={profile.headline}
              location={profile.location}
              bio={profile.bio}
              avatarUrl={avatarUri}
              widgets={widgets}
            />
          </ScrollView>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  const roleKind = isFreelancerProfile(profile.role) ? 'freelancer' : 'company'
  const topBarStyle = [
    styles.topBar,
    contentMaxWidth != null ? { maxWidth: contentMaxWidth, alignSelf: 'center' as const, width: '100%' as const } : null,
    isTablet ? { paddingHorizontal: horizontalPadding } : null,
  ]

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        style={styles.pageScroll}
        contentContainerStyle={[styles.pageScrollContent, { paddingBottom: tabBarInset + space.section }]}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        showsVerticalScrollIndicator={Platform.OS !== 'web'}
      >
        <View style={topBarStyle}>
          <Pressable
            style={styles.topBarSide}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          </Pressable>
          <Text style={styles.topBarTitle} numberOfLines={1}>
            {name}
          </Text>
          <Pressable
            style={styles.topBarSide}
            onPress={() => setShareOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Share profile"
          >
            <Share2 size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          </Pressable>
        </View>

        <FreelancerPublicProfileContent
          profile={profile}
          userId={userId}
          authUserId={authUserId}
          roleKind={roleKind}
          shareModalOpen={shareOpen}
          onShareModalOpenChange={setShareOpen}
          scrollMode="none"
        />
      </ScrollView>
      <FloatingTabBarOverlay />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  pageScroll: { flex: 1 },
  pageScrollContent: { flexGrow: 1, paddingBottom: space.section },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.screenX,
    minHeight: size.touch,
    width: '100%',
    gap: space.gap,
  },
  topBarSide: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { ...typeScale.subScreenTitle, flex: 1, textAlign: 'center' },
  scrollPad: { paddingHorizontal: space.screenX, paddingBottom: space.section, width: '100%', gap: space.rowY },
  ceoScrollPad: {
    paddingHorizontal: space.screenX,
    paddingBottom: space.section,
    maxWidth: 420,
    alignSelf: 'center',
    width: '100%',
    gap: space.rowY,
  },
  brand: typeScale.subScreenTitle,
  kicker: typeScale.label,
  title: typeScale.subScreenTitle,
  body: { ...typeScale.body, color: color.textMuted },
})
