import { StyleSheet, Text, View } from 'react-native'
import { formatOfflinePackStamp } from '@/lib/offlinePack'
import { color, space, type as typeScale } from '@/lib/theme'

export function OfflinePackBanner({
  downloadedAt,
  pendingStatuses = 0,
}: {
  downloadedAt?: string | null
  pendingStatuses?: number
}) {
  const stamp = downloadedAt ? formatOfflinePackStamp(downloadedAt) : null
  const pending =
    pendingStatuses > 0
      ? ` ${pendingStatuses} shot status${pendingStatuses === 1 ? '' : 'es'} will sync when you are back online.`
      : ''
  return (
    <View style={styles.banner}>
      <Text style={styles.title}>Offline copy</Text>
      <Text style={styles.body}>
        {stamp ? `Downloaded ${stamp}. ` : ''}
        Shot status can still be cycled on set. Budget, files, and other edits are view-only until you reconnect.{pending}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  banner: { marginBottom: space.section, gap: space.gap / 2 },
  title: { ...typeScale.label },
  body: { ...typeScale.caption, color: color.text },
})
