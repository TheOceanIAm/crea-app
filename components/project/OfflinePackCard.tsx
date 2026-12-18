import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Download, WifiOff } from 'lucide-react-native'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { formatOfflinePackStamp } from '@/lib/offlinePack'
import { useOfflinePack } from '@/lib/useOfflinePack'

type Props = {
  projectId: string
  projectTitle: string
  jobId?: string | null
  shootDates?: string[]
  projectLocation?: string | null
}

export function OfflinePackCard({ projectId, projectTitle, jobId, shootDates, projectLocation }: Props) {
  const { meta, busy, silentUpdating, freshness, pendingStatuses, preferPack, download, remove, viewCopy, backToLive } =
    useOfflinePack(projectId, projectTitle, jobId, shootDates, projectLocation)

  const dayCount = meta?.shootDates.length ?? 0
  const dayLabel = dayCount === 1 ? '1 shoot day' : `${dayCount} shoot days`
  const pdfLabel =
    meta?.pdfDays && meta.pdfDays > 0 ? ` · ${meta.pdfDays} PDF${meta.pdfDays === 1 ? '' : 's'}` : ''
  const filesLabel =
    meta?.fileCount && meta.fileCount > 0
      ? ` · ${meta.fileCount} file${meta.fileCount === 1 ? '' : 's'}`
      : ''
  const changeLabel =
    freshness && freshness.changes > 0
      ? `${freshness.changes} change${freshness.changes === 1 ? '' : 's'} online`
      : null
  const soonLabel =
    freshness?.shootSoonLabel === 'today'
      ? 'Shoot day today — update before set'
      : freshness?.shootSoonLabel === 'tomorrow'
        ? 'Shoot day tomorrow — update before set'
        : null

  let sub = 'Shot list, call sheet, crew, milestones, budget and files — use on set without Wi‑Fi.'
  if (meta) {
    const stamp = `${formatOfflinePackStamp(meta.downloadedAt)} · ${dayLabel}${pdfLabel}${filesLabel}`
    if (silentUpdating) sub = `Updating… · ${stamp}`
    else if (soonLabel && changeLabel) sub = `${soonLabel} · ${changeLabel}`
    else if (soonLabel) sub = `${soonLabel} · pack is current`
    else if (changeLabel) sub = `${stamp} · ${changeLabel}`
    else sub = `${stamp} · up to date`
    if (pendingStatuses > 0) {
      sub += ` · ${pendingStatuses} shot status${pendingStatuses === 1 ? '' : 'es'} waiting to sync`
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.iconWrap}>
          {meta ? (
            <WifiOff size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          ) : (
            <Download size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
          )}
        </View>
        <View style={styles.headText}>
          <Text style={styles.title}>
            {meta ? (changeLabel ? 'Offline copy is behind' : 'Available offline') : 'Download for set'}
          </Text>
          <Text style={styles.sub}>{sub}</Text>
        </View>
      </View>

      <View style={styles.actions}>
        {meta ? (
          <>
            <TouchableOpacity
              style={[styles.btn, changeLabel ? styles.btnAccent : styles.btnGhost, busy && styles.dim]}
              onPress={() => void download()}
              disabled={busy}
              activeOpacity={0.88}
            >
              {busy ? (
                <ActivityIndicator color={changeLabel ? color.onAccent : color.text} size="small" />
              ) : (
                <Text style={changeLabel ? styles.btnAccentText : styles.btnGhostText}>
                  {changeLabel ? 'Update now' : 'Update'}
                </Text>
              )}
            </TouchableOpacity>
            {preferPack ? (
              <TouchableOpacity style={[styles.btn, styles.btnAccent]} onPress={backToLive} activeOpacity={0.88}>
                <Text style={styles.btnAccentText}>Back to live</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[styles.btn, styles.btnAccent]} onPress={viewCopy} activeOpacity={0.88}>
                <Text style={styles.btnAccentText}>View copy</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={remove} disabled={busy} activeOpacity={0.88}>
              <Text style={styles.btnDangerText}>Remove</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            style={[styles.btn, styles.btnAccent, busy && styles.dim]}
            onPress={() => void download()}
            disabled={busy}
            activeOpacity={0.88}
          >
            {busy ? (
              <ActivityIndicator color={color.onAccent} size="small" />
            ) : (
              <Text style={styles.btnAccentText}>Download</Text>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  card: { marginBottom: space.section, gap: space.rowY },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.rowY },
  iconWrap: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.tile,
    backgroundColor: color.glassFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: { flex: 1, gap: 3 },
  title: { ...typeScale.rowTitle },
  sub: { ...typeScale.rowMeta },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  btn: {
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnAccent: { backgroundColor: color.accent },
  btnGhost: { backgroundColor: color.fieldFill },
  btnAccentText: { ...typeScale.pillButton, color: color.onAccent },
  btnGhostText: { ...typeScale.pillButton, color: color.text },
  btnDangerText: { ...typeScale.pillButton, color: color.warn },
  dim: { opacity: 0.55 },
})
