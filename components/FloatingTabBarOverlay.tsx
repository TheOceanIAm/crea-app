import { useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { BlurView } from 'expo-blur'
import { useRouter, type Href } from 'expo-router'
import { Bell, Briefcase, Clipboard, House, UserRound, Users } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  FLOATING_TAB_BAR_BOTTOM_GAP,
  FLOATING_TAB_BAR_HORIZONTAL_INSET,
  FLOATING_TAB_BAR_PILL_HEIGHT,
} from '@/lib/floatingTabBarLayout'
import { ICON_STROKE_TAB } from '@/lib/iconTheme'
import { peekScreenReturn, clearScreenReturn } from '@/lib/screenReturn'
import { readCachedDashboardOverview } from '@/lib/dashboardOverview'
import { getAuthUser } from '@/lib/getAuthUser'
import { supabase } from '@/lib/supabase'
import { isCeoProfile, isFreelancerProfile } from '@/lib/profileRole'
import { countUnreadAlertsCached } from '@/lib/alertsLivePatch'
import { blur, color, radius, size, space } from '@/lib/theme'

type TabName = 'dashboard' | 'jobs' | 'workspace-projects' | 'talent-pool' | 'notifications' | 'profile'

const TAB_HREF: Record<TabName, Href> = {
  dashboard: '/(tabs)/dashboard',
  jobs: '/(tabs)/jobs',
  'workspace-projects': '/(tabs)/workspace-projects',
  'talent-pool': '/(tabs)/talent-pool',
  notifications: '/(tabs)/notifications',
  profile: '/(tabs)/profile',
}

function focusedTabFromReturn(): TabName | null {
  const href = peekScreenReturn()
  if (!href) return null
  const path = (typeof href === 'string' ? href : href.pathname).replace(/\/+$/, '')
  if (path.includes('talent-pool')) return 'talent-pool'
  if (path.includes('workspace-projects')) return 'workspace-projects'
  if (path.includes('/jobs')) return 'jobs'
  if (path.includes('notifications')) return 'notifications'
  if (path.includes('profile')) return 'profile'
  if (path.includes('dashboard')) return 'dashboard'
  return null
}

/** Same floating bar as the tab shell, for a profile opened above the tabs. */
export function FloatingTabBarOverlay() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const [showJobs, setShowJobs] = useState(false)
  const [showProjects, setShowProjects] = useState(false)
  const [showTalent, setShowTalent] = useState(false)
  const [unread, setUnread] = useState(0)
  const focused = focusedTabFromReturn()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const user = await getAuthUser()
      if (!user || cancelled) return
      let role = readCachedDashboardOverview(user.id)?.role ?? null
      if (!role) {
        const { data } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
        role = typeof data?.role === 'string' ? data.role : null
      }
      const freelancer = isFreelancerProfile(role)
      const company = role === 'company'
      setShowProjects(company || freelancer)
      setShowJobs(freelancer)
      setShowTalent(company || freelancer || isCeoProfile(role))
      setUnread(countUnreadAlertsCached(user.id) ?? 0)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const tabs: { name: TabName; label: string; icon: typeof House }[] = [
    { name: 'dashboard', label: 'Dashboard', icon: House },
    ...(showJobs ? [{ name: 'jobs' as const, label: 'Jobs', icon: Briefcase }] : []),
    ...(showProjects ? [{ name: 'workspace-projects' as const, label: 'Projects', icon: Clipboard }] : []),
    ...(showTalent ? [{ name: 'talent-pool' as const, label: 'Talent pool', icon: Users }] : []),
    { name: 'notifications', label: 'Alerts', icon: Bell },
    { name: 'profile', label: 'Profile', icon: UserRound },
  ]

  return (
    <View
      style={[styles.outer, { paddingBottom: insets.bottom + FLOATING_TAB_BAR_BOTTOM_GAP }]}
      pointerEvents="box-none"
    >
      <View style={styles.pill}>
        {Platform.OS === 'ios' ? (
          <BlurView intensity={blur.tabBar} tint="dark" style={StyleSheet.absoluteFill} />
        ) : (
          <BlurView
            intensity={blur.tabBar}
            tint="dark"
            style={StyleSheet.absoluteFill}
            experimentalBlurMethod="dimezisBlurView"
          />
        )}
        <View style={styles.row}>
          {tabs.map((tab) => {
            const isFocused = focused === tab.name
            const Icon = tab.icon
            const iconColor = isFocused ? color.onAccent : color.textMuted
            return (
              <Pressable
                key={tab.name}
                accessibilityRole="button"
                accessibilityState={isFocused ? { selected: true } : {}}
                accessibilityLabel={tab.label}
                onPress={() => {
                  clearScreenReturn()
                  router.navigate(TAB_HREF[tab.name])
                }}
                style={styles.tab}
              >
                <View style={[styles.tabInner, isFocused && styles.tabInnerActive]}>
                  <Icon size={22} color={iconColor} strokeWidth={ICON_STROKE_TAB} />
                  {tab.name === 'notifications' && unread > 0 ? <View style={styles.badge} /> : null}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: FLOATING_TAB_BAR_HORIZONTAL_INSET,
  },
  pill: {
    height: FLOATING_TAB_BAR_PILL_HEIGHT,
    borderRadius: radius.pill,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.glassBorder,
    backgroundColor: color.glassFill,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: space.gap,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: size.tabItemH,
  },
  tabInner: {
    alignItems: 'center',
    justifyContent: 'center',
    width: size.tabItemW,
    height: size.tabItemH,
    borderRadius: radius.pill,
  },
  tabInnerActive: {
    backgroundColor: color.accent,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 9,
    height: 9,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
})
