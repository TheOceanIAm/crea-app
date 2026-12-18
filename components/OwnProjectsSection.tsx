import { useCallback, useState, type ReactNode } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import { ArrowUpRight } from 'lucide-react-native'

import { SetUpNextShootCard } from '@/components/SetUpNextShootCard'
import { GlassCard } from '@/components/ui/GlassCard'
import type { MetricItem } from '@/components/ui/MetricRow'
import { MetricRow } from '@/components/ui/MetricRow'
import { getCreaWebBaseUrl } from '@/lib/creaWeb'
import { getAuthUser } from '@/lib/getAuthUser'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { prefetchProjectShell } from '@/lib/projectShellCache'
import { color, space, type as typeScale } from '@/lib/theme'
import {
  cacheWorkspaceProjects,
  hydrateWorkspaceProjectsFromDisk,
  loadWorkspaceProjectsCache,
  persistWorkspaceProjectsToDisk,
  pickCurrentProject,
  readCachedWorkspaceProjects,
  type ProjectListing,
} from '@/lib/workspaceProjectsLoad'

function openListing(router: ReturnType<typeof useRouter>, item: ProjectListing) {
  if (item.kind === 'private') {
    prefetchProjectShell(item.id)
    router.push(`/project/${item.id}` as Href)
    return
  }
  if (item.workspaceProjectId) {
    prefetchProjectShell(item.workspaceProjectId)
    router.push(`/project/${item.workspaceProjectId}` as Href)
    return
  }
  router.push(`/(tabs)/jobs/${item.id}` as Href)
}

function sentenceStatus(label: string): string {
  const text = label.trim().toLowerCase()
  if (!text) return ''
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function PaidLine({ amount, budget }: { amount: string; budget?: string | null }) {
  return (
    <View style={styles.paidRow}>
      <Text style={styles.paidMeta}>
        <Text style={styles.paidStrong}>{amount}</Text>
        {' paid'}
      </Text>
      {budget && showBudget(budget) ? <Text style={styles.paidMeta}>{budget}</Text> : null}
    </View>
  )
}

function showBudget(line: string): boolean {
  const text = line.trim()
  return text.length > 0 && text !== '—'
}

type Props = {
  paidAmount?: string | null
  leadMetric?: MetricItem | null
  metrics?: readonly MetricItem[] | null
}

/** One in-progress project. Same card for freelancers and companies. */
export function OwnProjectsSection({ paidAmount, leadMetric, metrics }: Props) {
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  const [ready, setReady] = useState(false)
  const [listings, setListings] = useState<ProjectListing[]>([])
  const [canCreate, setCanCreate] = useState(false)
  const [viewerRole, setViewerRole] = useState<'freelancer' | 'company' | null>(null)

  const load = useCallback(async () => {
    const user = await getAuthUser()
    if (!user) return
    const cached = readCachedWorkspaceProjects(user.id)
    if (cached) {
      setHidden(false)
      setListings(cached.listings)
      setCanCreate(cached.canCreatePrivate)
      setViewerRole(cached.viewerRole === 'company' ? 'company' : 'freelancer')
      setReady(true)
    } else {
      await hydrateWorkspaceProjectsFromDisk(user.id)
      const disk = readCachedWorkspaceProjects(user.id)
      if (disk) {
        setHidden(false)
        setListings(disk.listings)
        setCanCreate(disk.canCreatePrivate)
        setViewerRole(disk.viewerRole === 'company' ? 'company' : 'freelancer')
        setReady(true)
      }
    }
    const loaded = await loadWorkspaceProjectsCache(user)
    if (!loaded) {
      setHidden(true)
      setReady(true)
      return
    }
    cacheWorkspaceProjects(user.id, loaded)
    void persistWorkspaceProjectsToDisk(user.id, loaded)
    setHidden(false)
    setListings(loaded.listings)
    setCanCreate(loaded.canCreatePrivate)
    setViewerRole(loaded.viewerRole === 'company' ? 'company' : 'freelancer')
    setReady(true)
  }, [])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load])
  )

  const metricBlock = (topline: boolean) =>
    metrics && metrics.length > 0 ? <MetricRow items={metrics} topline={topline} /> : null
  const leadBlock = leadMetric ? <MetricRow items={[leadMetric]} topline /> : null
  const hasMoney = Boolean(paidAmount || leadMetric || (metrics && metrics.length > 0))

  if (!ready || hidden) {
    if (!hasMoney) return null
    return (
      <GlassCard>
        <View style={styles.stack}>
          {paidAmount ? <PaidLine amount={paidAmount} /> : null}
          {leadBlock}
          {metricBlock(Boolean(paidAmount) && !leadMetric)}
        </View>
      </GlassCard>
    )
  }

  const openDemo = () => {
    const base = getCreaWebBaseUrl() || 'https://www.creaservices.de'
    void Linking.openURL(`${base}/demo/overview`).catch(() => {})
  }

  const current = pickCurrentProject(listings) ?? listings[0] ?? null

  if (!current) {
    const isCompany = viewerRole === 'company'
    const browseJobs = !isCompany && !canCreate
    return (
      <SetUpNextShootCard
        canCreate={canCreate}
        onCreate={() =>
          router.push({ pathname: '/(tabs)/workspace-projects', params: { create: '1' } } as Href)
        }
        lockedHint={
          isCompany
            ? 'An admin on this company account can set up the next project.'
            : undefined
        }
        secondaryLabel={browseJobs ? 'Browse jobs' : 'Explore demo project'}
        onSecondary={browseJobs ? () => router.push('/(tabs)/jobs' as Href) : openDemo}
        footer={
          hasMoney ? (
            <View style={styles.stack}>
              {leadBlock}
              {metricBlock(!leadMetric)}
            </View>
          ) : null
        }
      />
    )
  }

  const status = sentenceStatus(current.statusLabel)
  const kicker = status ? `Current project · ${status}` : 'Current project'

  return (
    <GlassCard>
      <View style={styles.stack}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={current.title}
          onPress={() => openListing(router, current)}
          style={styles.project}
        >
          <View style={styles.kickerRow}>
            <Text style={styles.kicker}>{kicker}</Text>
            <ArrowUpRight size={18} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          </View>
          <Text style={typeScale.hero}>{current.title}</Text>
          {current.subtitle ? <Text style={styles.subtitle}>{current.subtitle}</Text> : null}
        </Pressable>
        {paidAmount ? <PaidLine amount={paidAmount} budget={current.budgetLine} /> : null}
        {leadBlock}
        {metricBlock(!leadMetric)}
      </View>
    </GlassCard>
  )
}

const styles = StyleSheet.create({
  stack: {
    gap: space.section,
  },
  project: {
    gap: space.gap,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.rowY,
  },
  kicker: {
    ...typeScale.caption,
    color: color.textOnGlass,
    flex: 1,
  },
  subtitle: {
    ...typeScale.pillButton,
    fontWeight: '400',
    color: color.textOnGlass,
  },
  paidRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.rowY,
  },
  paidMeta: {
    ...typeScale.rowMeta,
    color: color.textOnGlass,
  },
  paidStrong: {
    ...typeScale.label,
    fontWeight: '600',
    color: color.text,
  },
})
