import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { CreaShimmerBox } from '@/components/CreaLoading'
import { color, radius, size, space } from '@/lib/theme'

/** @deprecated Prefer CreaShimmerBox */
export function SkeletonBox({ style }: { style?: StyleProp<ViewStyle> }) {
  return <CreaShimmerBox style={style} />
}

/** Generic row placeholders for list tabs (jobs, workspace, alerts, …). */
export function ScreenListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <View style={styles.listShell} accessibilityLabel="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.listRow}>
          <CreaShimmerBox style={styles.listAvatar} />
          <View style={styles.listTextCol}>
            <CreaShimmerBox style={styles.lineLg} />
            <CreaShimmerBox style={styles.lineSm} />
            <CreaShimmerBox style={styles.lineMd} />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Dashboard hero + compact stat placeholders. */
export function DashboardSkeleton() {
  return (
    <View style={styles.dashboardRoot} accessibilityLabel="Loading dashboard">
      <View style={styles.dashHero}>
        <CreaShimmerBox style={styles.dashAvatar} />
        <View style={{ flex: 1 }}>
          <CreaShimmerBox style={[styles.lineLg, { width: '38%' }]} />
          <View style={{ height: 12 }} />
          <CreaShimmerBox style={[styles.lineSm, { width: '72%' }]} />
          <CreaShimmerBox style={[styles.lineXs, { width: '54%', marginTop: 10 }]} />
        </View>
      </View>
      <View style={styles.dashStats}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.dashStatCard}>
            <CreaShimmerBox style={[styles.lineXs, { width: '55%' }]} />
            <View style={{ height: 14 }} />
            <CreaShimmerBox style={[styles.lineLg, { width: '40%' }]} />
          </View>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  listShell: { paddingTop: space.gap, gap: space.group },
  listRow: {
    flexDirection: 'row',
    gap: space.group,
    alignItems: 'flex-start',
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  listAvatar: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
  },
  listTextCol: { flex: 1, gap: space.gap },
  lineLg: { height: 16, borderRadius: radius.pill, width: '78%' },
  lineMd: { height: 12, borderRadius: radius.pill, width: '52%' },
  lineSm: { height: 12, borderRadius: radius.pill, width: '90%' },
  lineXs: { height: 10, borderRadius: radius.pill, width: '36%' },

  dashboardRoot: { flex: 1, paddingHorizontal: space.screenX },
  dashHero: { flexDirection: 'row', gap: space.section, alignItems: 'flex-start', marginTop: space.gap },
  dashAvatar: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
  },
  dashStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.group,
    marginTop: space.section,
  },
  dashStatCard: {
    flex: 1,
    minWidth: 100,
    maxWidth: 180,
    gap: space.gap,
    paddingVertical: space.rowY,
  },
})
