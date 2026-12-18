import { useCallback } from 'react'
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native'
import { TouchableOpacity } from 'react-native-gesture-handler'
import { CalendarRange, ExternalLink } from 'lucide-react-native'
import { useRouter } from 'expo-router'
import type { Href } from 'expo-router'
import type { BookingDmPayloadV1, BookingReplyStatus } from '@/lib/bookingDm'
import { getBookingNavigationHref, navigateBookingContext } from '@/lib/bookingNavigation'
import { resolveBookingWorkspaceJobId } from '@/lib/bookingWorkspaceResolve'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

function formatShortRange(start: string, end: string): string {
  if (start === end) return start
  return `${start} → ${end}`
}

function formatWeekdayShort(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

type Props = {
  payload: BookingDmPayloadV1
  mine: boolean
  replyStatus: BookingReplyStatus | null
  bookingSenderId: string
  onAccept?: () => void
  onDecline?: () => void
  onLongPress?: () => void
  replyBusy?: boolean
}

export function BookingRequestCard({
  payload,
  mine,
  replyStatus,
  bookingSenderId,
  onAccept,
  onDecline,
  onLongPress,
  replyBusy,
}: Props) {
  const router = useRouter()
  const days = payload.selectedIsoDates?.length ? payload.selectedIsoDates : [payload.isoStartDate]
  const rangeLabel = formatShortRange(payload.isoStartDate, payload.isoEndDate)
  const showActions = !mine && !replyStatus && onAccept && onDecline
  const navOpts = { replyStatus, mine }

  const openContext = useCallback(async () => {
    const u = payload.openDeepLink.trim()
    if (!u) {
      Alert.alert('Could not open', 'This booking link is missing project details.')
      return
    }

    if (navigateBookingContext(router, u, navOpts)) return

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      Alert.alert('Sign in required', 'Log in to open the project workspace.')
      return
    }

    const jobId = await resolveBookingWorkspaceJobId({
      openDeepLink: u,
      projectTitle: payload.title,
      userId: user.id,
      bookingSenderId,
      mine,
    })

    if (jobId) {
      const openWorkspace = replyStatus === 'accepted' || mine
      const href = (openWorkspace ? `/project/${jobId}` : `/jobs/${jobId}`) as Href
      router.push(href)
      return
    }

    Alert.alert(
      'Could not open project',
      'Open the project from My Projects or ask the client to resend the booking invite.'
    )
  }, [payload.openDeepLink, payload.title, navOpts, router, bookingSenderId, mine, replyStatus])

  return (
    <TouchableOpacity
      activeOpacity={1}
      onLongPress={onLongPress}
      delayLongPress={380}
      style={[styles.card, mine ? styles.cardMine : styles.cardTheirs]}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.kicker}>Booking request</Text>
        <Text style={styles.title} numberOfLines={3}>
          {payload.title.trim() || 'Project'}
        </Text>
      </View>

      <View style={styles.rangeRow}>
        <CalendarRange size={16} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
        <Text style={styles.rangeText}>{rangeLabel}</Text>
        <Text style={styles.dayCount}>
          {days.length} day{days.length === 1 ? '' : 's'}
        </Text>
      </View>

      {days.length > 0 ? (
        <View style={styles.dateChips}>
          {days.map((iso) => (
            <View key={iso} style={styles.chip}>
              <Text style={styles.chipText}>{formatWeekdayShort(iso)}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {payload.userMessage?.trim() ? (
        <View style={styles.noteBox}>
          <Text style={styles.noteLabel}>Message</Text>
          <Text style={styles.noteBody}>{payload.userMessage.trim()}</Text>
        </View>
      ) : null}

      <TouchableOpacity
        onPress={() => void openContext()}
        activeOpacity={0.75}
        style={styles.linkBtn}
        accessibilityRole="link"
        accessibilityLabel="Open job or project workspace"
      >
        <ExternalLink size={16} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
        <Text style={styles.linkBtnText}>Open job / project</Text>
      </TouchableOpacity>

      {mine && !replyStatus ? (
        <View style={styles.statusPill}>
          <Text style={styles.statusPillText}>Awaiting response</Text>
        </View>
      ) : null}

      {replyStatus ? (
        <View
          style={[
            styles.resolvedPill,
            replyStatus === 'accepted' ? styles.resolvedAccepted : styles.resolvedDeclined,
          ]}
        >
          <Text style={styles.resolvedText}>
            {replyStatus === 'accepted' ? 'Accepted' : 'Declined'}
            {mine ? ' by freelancer' : ''}
          </Text>
        </View>
      ) : null}

      {showActions ? (
        <View style={styles.actions}>
          <TouchableOpacity
            onPress={onDecline}
            disabled={replyBusy}
            activeOpacity={0.85}
            style={[styles.declineBtn, replyBusy && styles.actionDisabled]}
          >
            {replyBusy ? (
              <ActivityIndicator color={color.text} size="small" />
            ) : (
              <Text style={styles.declineBtnText}>Decline</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onAccept}
            disabled={replyBusy}
            activeOpacity={0.85}
            style={[styles.acceptBtn, replyBusy && styles.actionDisabled]}
          >
            {replyBusy ? (
              <ActivityIndicator color={color.onAccent} size="small" />
            ) : (
              <Text style={styles.acceptBtnText}>Accept</Text>
            )}
          </TouchableOpacity>
        </View>
      ) : null}
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  card: {
    maxWidth: '92%',
    borderRadius: radius.control,
    padding: space.rowY,
    gap: space.rowY,
    backgroundColor: color.bubbleTheirs,
  },
  cardMine: { alignSelf: 'flex-end' },
  cardTheirs: { alignSelf: 'flex-start' },
  cardHeader: { gap: space.gap },
  kicker: typeScale.label,
  title: typeScale.subScreenTitle,
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, flexWrap: 'wrap' },
  rangeText: { ...typeScale.rowMeta, color: color.text, flex: 1, minWidth: 120 },
  dayCount: typeScale.caption,
  dateChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  chip: {
    paddingHorizontal: space.rowY,
    paddingVertical: space.gap,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  chipText: { ...typeScale.caption, color: color.text },
  noteBox: { borderRadius: radius.field, padding: space.rowY, backgroundColor: color.fieldFill, gap: space.gap },
  noteLabel: typeScale.label,
  noteBody: typeScale.body,
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    alignSelf: 'flex-start',
    minHeight: size.touch,
  },
  linkBtnText: { ...typeScale.pillButton, color: color.text },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.rowY,
    paddingVertical: space.gap,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  statusPillText: typeScale.caption,
  resolvedPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.rowY,
    paddingVertical: space.gap,
    borderRadius: radius.pill,
  },
  resolvedAccepted: { backgroundColor: color.goodFill },
  resolvedDeclined: { backgroundColor: color.warnFill },
  resolvedText: { ...typeScale.caption, color: color.text },
  actions: { flexDirection: 'row', gap: space.gap },
  declineBtn: {
    flex: 1,
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtnText: { ...typeScale.button, color: color.text },
  acceptBtn: {
    flex: 1,
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnText: { ...typeScale.button, color: color.onAccent },
  actionDisabled: { opacity: 0.55 },
})
