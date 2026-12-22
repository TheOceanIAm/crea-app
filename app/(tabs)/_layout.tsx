import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, InteractionManager, Platform, StyleSheet, View } from 'react-native'
import * as Notifications from 'expo-notifications'
import { Tabs, usePathname, useRouter, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bell, Briefcase, Clipboard, House, UserRound, Users } from 'lucide-react-native'
import { FloatingGlassTabBar } from '@/components/FloatingGlassTabBar'
import { floatingTabBarSlotHeight } from '@/lib/floatingTabBarLayout'
import { useUnreadDmCount } from '@/hooks/useUnreadDmCount'
import { ICON_STROKE_TAB } from '@/lib/iconTheme'
import { getAuthUser } from '@/lib/getAuthUser'
import { supabase } from '@/lib/supabase'
import { useAppBootstrapOverlay } from '@/contexts/AppBootstrapOverlayContext'
import { markGoodNewsModalShownToday, shouldShowGoodNewsModalToday } from '@/lib/goodNewsDailyGate'
import { mainTabFromPathname, writeLastMainTab } from '@/lib/appEntryRoute'
import { prefetchMainTabData } from '@/lib/prefetchTabData'
import { readBootstrapHints, writeBootstrapHints } from '@/lib/bootstrapHints'
import { hydrateDashboardOverviewFromDisk } from '@/lib/dashboardOverview'
import { profileNeedsOnboarding } from '@/lib/onboardingGate'
import { isCeoProfile, isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { refreshNotificationsAndCount } from '@/lib/notificationsCache'
import {
  applyProjectMessageInsertAlert,
  countUnreadAlertsCached,
  enrichProjectMessageAlertTitle,
} from '@/lib/alertsLivePatch'
import { subscribeAlertsInvalidate } from '@/lib/invalidateAlerts'
import { registerPushTokenSilently } from '@/lib/registerPushOnLaunch'
import { GoodNewsDailyModal } from '@/components/GoodNewsDailyModal'
import { color, radius } from '@/lib/theme'
import { fetchGoodNewsOfTheDayHeadline } from '@/lib/ceoLiveWidgets'

/** Unique Supabase Realtime topic per subscription — reusing the same name returns an already-`subscribe()`d channel, which throws when chaining `.on()`. */
let realtimeTopicSeq = 0

function DashboardTabIcon({ color, size }: { color: string; size: number }) {
  return <House size={size} color={color} strokeWidth={ICON_STROKE_TAB} />
}

function ProjectsTabIcon({ color, size }: { color: string; size: number }) {
  return <Clipboard size={size} color={color} strokeWidth={ICON_STROKE_TAB} />
}

export default function TabLayout() {
  const pathname = usePathname()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { isBootstrapOverlayBlocking } = useAppBootstrapOverlay()
  const [userId, setUserId] = useState<string | null>(null)
  const [goodNewsPopup, setGoodNewsPopup] = useState<{ body: string; source?: string } | null>(null)
  const [pendingGoodNews, setPendingGoodNews] = useState<{ body: string; source?: string } | null>(null)
  const [unreadAlertsCount, setUnreadAlertsCount] = useState(0)
  /** Bumps after an alerts recount so the icon badge is written back once counts exist. */
  const [iconBadgeRevision, setIconBadgeRevision] = useState(0)
  /** Company: Projects. Freelancer: Jobs and Projects (booked work, including completed). */
  const [showWorkspaceProjectsTab, setShowWorkspaceProjectsTab] = useState(false)
  const [showMarketplaceJobsTab, setShowMarketplaceJobsTab] = useState(false)
  const [showTalentPoolTab, setShowTalentPoolTab] = useState(false)
  const unreadAlertsInFlight = useRef<Promise<void> | null>(null)
  const needsUnreadAlertsReload = useRef(false)
  const dmEnabled = Boolean(userId)
  const { unreadDmCount } = useUnreadDmCount(userId, dmEnabled)

  const loadUnreadAlertsCount = useCallback(async (uid: string) => {
    if (unreadAlertsInFlight.current) {
      needsUnreadAlertsReload.current = true
      return unreadAlertsInFlight.current
    }
    // Instant badge from patched cache while a full recount runs.
    const cachedCount = countUnreadAlertsCached(uid)
    if (cachedCount != null) setUnreadAlertsCount(cachedCount)

    unreadAlertsInFlight.current = (async () => {
      try {
        const n = await refreshNotificationsAndCount(uid)
        setUnreadAlertsCount(n)
        setIconBadgeRevision((rev) => rev + 1)
      } catch {
        setUnreadAlertsCount(countUnreadAlertsCached(uid) ?? 0)
        setIconBadgeRevision((rev) => rev + 1)
      }
    })()
    try {
      await unreadAlertsInFlight.current
    } finally {
      unreadAlertsInFlight.current = null
      if (needsUnreadAlertsReload.current) {
        needsUnreadAlertsReload.current = false
        void loadUnreadAlertsCount(uid)
      }
    }
  }, [])

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user?.id ?? null)
    })

    const syncTabsForSession = async () => {
      const user = await getAuthUser()
      if (!user) {
        setUserId(null)
        setUnreadAlertsCount(0)
        setShowWorkspaceProjectsTab(false)
        setShowMarketplaceJobsTab(false)
        setShowTalentPoolTab(false)
        return
      }
      setUserId(user.id)

      const hints = await readBootstrapHints(user.id)
      const diskOverview = await hydrateDashboardOverviewFromDisk(user.id)
      const role = resolveAppRole(diskOverview?.role ?? hints?.role, user)
      const isCompanyAccount = role === 'company'
      const isFreelancerAccount = isFreelancerProfile(role)
      setShowWorkspaceProjectsTab(isCompanyAccount || isFreelancerAccount)
      setShowMarketplaceJobsTab(isFreelancerAccount)
      setShowTalentPoolTab(isCompanyAccount || isFreelancerAccount || isCeoProfile(role))

      if (!hints && !diskOverview) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, subscription_tier, onboarding_completed, name')
          .eq('id', user.id)
          .maybeSingle()
        const fetchedRole = resolveAppRole(profile?.role, user)
        const fetchedFreelancer = isFreelancerProfile(fetchedRole)
        setShowWorkspaceProjectsTab(fetchedRole === 'company' || fetchedFreelancer)
        setShowMarketplaceJobsTab(fetchedFreelancer)
        setShowTalentPoolTab(fetchedRole === 'company' || fetchedFreelancer || isCeoProfile(fetchedRole))
        await writeBootstrapHints(user.id, {
          role: fetchedRole,
          onboardingCompleted: !profileNeedsOnboarding(profile),
        })
      }

      await loadUnreadAlertsCount(user.id)
      if (Platform.OS !== 'web') {
        void registerPushTokenSilently()
      }
    }

    const task = InteractionManager.runAfterInteractions(() => {
      void syncTabsForSession()
    })
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      void syncTabsForSession()
    })
    return () => {
      task.cancel()
      subscription.unsubscribe()
    }
  }, [loadUnreadAlertsCount])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && userId) {
        void loadUnreadAlertsCount(userId)
      }
    })
    return () => sub.remove()
  }, [loadUnreadAlertsCount, userId])

  useEffect(() => {
    return subscribeAlertsInvalidate(() => {
      if (userId) void loadUnreadAlertsCount(userId)
    })
  }, [loadUnreadAlertsCount, userId])

  /** iOS home-screen badge mirrors unread DM + Alerts (tab dots stay source of truth). */
  useEffect(() => {
    if (Platform.OS === 'web') return
    const total = unreadDmCount + unreadAlertsCount
    void Notifications.setBadgeCountAsync(total).catch(() => {})
    // Skip the first paint (counts are still 0) so a push badge is not wiped before the recount.
    if (!userId || iconBadgeRevision === 0) return
    void supabase.from('profiles').update({ app_icon_badge: total }).eq('id', userId)
  }, [unreadDmCount, unreadAlertsCount, userId, iconBadgeRevision])

  /** Prefetch daily headline while splash/feed load; show only after bootstrap overlay is gone. */
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const loadHeadline = async () => {
      const open = await shouldShowGoodNewsModalToday()
      if (!open || cancelled) return
      const news = await fetchGoodNewsOfTheDayHeadline()
      if (cancelled || !news) return
      setPendingGoodNews(news)
    }
    void loadHeadline()
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void loadHeadline()
    })
    return () => {
      cancelled = true
      sub.remove()
    }
  }, [userId])

  useEffect(() => {
    if (!userId || isBootstrapOverlayBlocking || !pendingGoodNews || goodNewsPopup) return
    const task = InteractionManager.runAfterInteractions(() => {
      setGoodNewsPopup(pendingGoodNews)
      setPendingGoodNews(null)
    })
    return () => task.cancel()
  }, [userId, isBootstrapOverlayBlocking, pendingGoodNews, goodNewsPopup])

  const dismissGoodNewsPopup = useCallback(async () => {
    await markGoodNewsModalShownToday()
    setGoodNewsPopup(null)
  }, [])

  useEffect(() => {
    // Feed is no longer a destination. History back from Projects used to land here.
    if (pathname === '/feed') {
      router.replace('/(tabs)/dashboard' as Href)
    }
  }, [pathname, router])

  useEffect(() => {
    if (!userId) return
    const tab = mainTabFromPathname(pathname)
    if (!tab) return
    void writeLastMainTab(userId, tab)
    prefetchMainTabData(userId, tab)
  }, [pathname, userId])

  useEffect(() => {
    if (!userId) return
    const topic = `tabs-unread-alerts-${userId}-${++realtimeTopicSeq}`
    const channel = supabase
      .channel(topic)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'project_messages' },
        (payload) => {
          const result = applyProjectMessageInsertAlert(
            userId,
            (payload.new ?? {}) as Record<string, unknown>
          )
          if (result.badgeDelta > 0) {
            setUnreadAlertsCount((n) => n + result.badgeDelta)
          } else if (result.inserted) {
            setUnreadAlertsCount(result.unreadCount)
          }
          if (result.inserted && result.row && result.row.title === 'Project') {
            void enrichProjectMessageAlertTitle(userId, result.row.projectId, result.row.id)
          }
          // Background reconcile (trailing-safe) after optimistic patch.
          void loadUnreadAlertsCount(userId)
        }
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'project_messages' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'project_messages' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_applications' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members' }, () => {
        void loadUnreadAlertsCount(userId)
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_alert_reads',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          void loadUnreadAlertsCount(userId)
        }
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [loadUnreadAlertsCount, userId])

  return (
    <View style={styles.tabsShell}>
      <GoodNewsDailyModal
        visible={goodNewsPopup !== null}
        body={goodNewsPopup?.body ?? ''}
        source={goodNewsPopup?.source}
        onDismiss={dismissGoodNewsPopup}
      />
      <Tabs
        initialRouteName="dashboard"
        tabBar={(props) => <FloatingGlassTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          lazy: true,
          tabBarActiveTintColor: color.accent,
          tabBarInactiveTintColor: color.textMuted,
          tabBarStyle: {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'transparent',
            borderTopWidth: 0,
            elevation: 0,
            height: floatingTabBarSlotHeight(insets.bottom),
          },
        }}
      >
        <Tabs.Screen
          name="dashboard"
          options={{
            title: 'Dashboard',
            tabBarIcon: DashboardTabIcon,
          }}
        />
        <Tabs.Screen
          name="feed"
          options={{
            // Updates feed is not a tab. Old history entries redirect to the dashboard.
            href: null,
            title: 'Feed',
          }}
        />
        <Tabs.Screen
          name="jobs"
          options={{
            href: !showMarketplaceJobsTab ? null : '/(tabs)/jobs',
            title: 'Jobs',
            tabBarIcon: ({ color, size }) => (
              <Briefcase size={size} color={color} strokeWidth={ICON_STROKE_TAB} />
            ),
          }}
        />
        <Tabs.Screen
          name="workspace-projects"
          options={{
            href: showWorkspaceProjectsTab ? '/(tabs)/workspace-projects' : null,
            title: 'Projects',
            tabBarIcon: ProjectsTabIcon,
          }}
        />
        <Tabs.Screen
          name="messages"
          options={{
            href: null,
            title: 'Messages',
          }}
        />
        <Tabs.Screen
          name="talent-pool"
          options={{
            href: showTalentPoolTab ? '/(tabs)/talent-pool' : null,
            title: 'Talent pool',
            tabBarIcon: ({ color, size }) => (
              <Users size={size} color={color} strokeWidth={ICON_STROKE_TAB} />
            ),
          }}
        />
        <Tabs.Screen
          name="notifications"
          options={{
            title: 'Alerts',
            tabBarIcon: ({ color: tint, size }) => (
              <View>
                <Bell size={size} color={tint} strokeWidth={ICON_STROKE_TAB} />
                {unreadAlertsCount > 0 ? (
                  <View
                    style={{
                      position: 'absolute',
                      top: -2,
                      right: -4,
                      width: 9,
                      height: 9,
                      borderRadius: radius.pill,
                      backgroundColor: color.accent,
                    }}
                  />
                ) : null}
              </View>
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color, size }) => (
              <UserRound size={size} color={color} strokeWidth={ICON_STROKE_TAB} />
            ),
          }}
        />
        <Tabs.Screen
          name="invoices"
          options={{
            href: null,
            title: 'Finance',
          }}
        />
        <Tabs.Screen
          name="availability"
          options={{
            href: null,
            title: 'Availability',
          }}
        />
        <Tabs.Screen
          name="project-calendar"
          options={{
            href: null,
            title: 'Calendar',
          }}
        />
        <Tabs.Screen
          name="profile-preview"
          options={{
            href: null,
            title: 'Profile preview',
          }}
        />
        <Tabs.Screen
          name="ceo-users"
          options={{
            href: null,
            title: 'CEO users',
          }}
        />
        <Tabs.Screen
          name="ceo-companies"
          options={{
            href: null,
            title: 'CEO companies',
          }}
        />
        <Tabs.Screen
          name="ceo-revenue"
          options={{
            href: null,
            title: 'CEO revenue',
          }}
        />
        <Tabs.Screen
          name="ceo-settings"
          options={{
            href: null,
            title: 'CEO settings',
          }}
        />
        <Tabs.Screen
          name="company-post-job"
          options={{
            href: null,
            title: 'Post job',
          }}
        />
        <Tabs.Screen
          name="company-my-jobs"
          options={{
            href: null,
            title: 'My jobs',
          }}
        />
        <Tabs.Screen
          name="company-applications"
          options={{
            href: null,
            title: 'Applications',
          }}
        />
      </Tabs>
    </View>
  )
}

const styles = StyleSheet.create({
  /** CREA black behind all tab scenes (avoids default white while a screen loads) */
  tabsShell: { flex: 1, backgroundColor: color.ground },
})
