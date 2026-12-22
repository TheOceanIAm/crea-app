import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { usePathname, useRouter, type Href } from 'expo-router'
import { MessageCircle, Plus } from 'lucide-react-native'
import { DashboardOverviewSection } from '@/components/DashboardOverviewSection'
import { IconButton } from '@/components/ui/IconButton'
import { PillButton } from '@/components/ui/PillButton'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { StartScreenBeacon } from '@/components/StartScreenBeacon'
import { useDashboardOverview } from '@/hooks/useDashboardOverview'
import { useUnreadDmCount } from '@/hooks/useUnreadDmCount'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { ICON_STROKE_LARGE, ICON_STROKE_TAB } from '@/lib/iconTheme'
import { isCompanyProfile } from '@/lib/profileRole'
import { setScreenReturn } from '@/lib/screenReturn'
import { supabase } from '@/lib/supabase'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export default function DashboardScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const { overview, loading, refresh } = useDashboardOverview()
  const [refreshing, setRefreshing] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const retriedEmptyOverview = useRef(false)
  const tabBarInset = useFloatingTabBarBottomInset()
  const { unreadDmCount } = useUnreadDmCount(userId, true)
  const showNewProject = isCompanyProfile(overview?.role ?? undefined)

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      setUserId(data.user?.id ?? null)
    })
  }, [])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    await refresh({ bustCache: true })
    setRefreshing(false)
  }, [refresh])

  useEffect(() => {
    if (overview) {
      retriedEmptyOverview.current = false
      return
    }
    if (loading || retriedEmptyOverview.current) return
    retriedEmptyOverview.current = true
    void refresh({ bustCache: true, force: true })
  }, [loading, overview, refresh])

  const openMessages = () => {
    setScreenReturn((pathname || '/(tabs)/dashboard') as Href)
    router.push('/(tabs)/messages')
  }

  const openNewProject = () => {
    setScreenReturn('/(tabs)/dashboard')
    router.push('/(tabs)/company-post-job')
  }

  return (
    <ScreenBackground glow>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <StartScreenBeacon role={overview ? (overview.role ?? '') : null} />
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>
            Dashboard
          </Text>
          <View style={styles.actions}>
            {showNewProject ? (
              <PillButton
                label="New project"
                icon={<Plus size={16} color={color.onAccent} strokeWidth={ICON_STROKE_TAB} />}
                onPress={openNewProject}
              />
            ) : null}
            <View style={styles.messageWrap}>
              <IconButton
                accessibilityLabel="Messages"
                icon={<MessageCircle size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
                onPress={openMessages}
              />
              {unreadDmCount > 0 ? <View pointerEvents="none" style={styles.unread} /> : null}
            </View>
          </View>
        </View>
        <ScrollView
          style={[styles.scroll, { marginBottom: tabBarInset }]}
          contentContainerStyle={styles.content}
          contentInsetAdjustmentBehavior="never"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={color.accent} />
          }
        >
          <DashboardOverviewSection
            overview={overview}
            loading={loading}
            collapsed={false}
            onToggleCollapsed={() => {}}
            showCollapseToggle={false}
          />
        </ScrollView>
      </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  header: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.gap,
    paddingHorizontal: space.screenX,
  },
  title: {
    ...typeScale.screenTitle,
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    flexShrink: 0,
  },
  messageWrap: {
    width: size.touch,
    height: size.touch,
  },
  unread: {
    position: 'absolute',
    top: space.gap,
    right: space.gap,
    width: 7,
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: space.screenX,
    paddingTop: space.section,
    paddingBottom: space.section,
    gap: space.section,
  },
})
