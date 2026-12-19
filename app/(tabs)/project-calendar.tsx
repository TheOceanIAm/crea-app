import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Linking,
  Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { KeyboardAwareScrollView } from '@/components/KeyboardAwareScrollView'
import { useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { ChevronLeft } from 'lucide-react-native'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ICON_STROKE } from '@/lib/iconTheme'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type FeedResponse = {
  connected?: boolean
  httpsUrl?: string
  webcalUrl?: string
  googleUrl?: string
  error?: string
}

export default function ProjectCalendarScreen() {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feed, setFeed] = useState<FeedResponse | null>(null)

  const load = useCallback(async () => {
    const res = await fetchCreaApi<FeedResponse>('/api/app/calendar/feed')
    if (res.error || !res.data) {
      setError(res.error === 'no_session' ? 'Sign in again to connect a calendar.' : res.error || 'Could not load the calendar link.')
      setFeed(null)
      return
    }
    setError(null)
    setFeed(res.data)
  }, [])

  useEffect(() => {
    void load().finally(() => setLoading(false))
  }, [load])

  async function connect(rotate = false) {
    setBusy(true)
    const res = await fetchCreaApi<FeedResponse>('/api/app/calendar/feed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rotate }),
    })
    setBusy(false)
    if (res.error || !res.data?.httpsUrl) {
      setError(res.error || 'Could not create the calendar link.')
      return
    }
    setError(null)
    setFeed(res.data)
  }

  async function disconnect() {
    setBusy(true)
    const res = await fetchCreaApi<FeedResponse>('/api/app/calendar/feed', { method: 'DELETE' })
    setBusy(false)
    if (res.error) {
      setError(res.error)
      return
    }
    setError(null)
    setFeed({ connected: false })
  }

  const connected = Boolean(feed?.connected && feed.httpsUrl && feed.webcalUrl && feed.googleUrl)

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => returnToPreviousScreen(router, '/(tabs)/profile')}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
          <Text style={styles.backLabel}>Settings</Text>
        </TouchableOpacity>
      </View>
      <KeyboardAwareScrollView style={styles.scroll} contentContainerStyle={styles.content} extraBottomPadding={32}>
        <Text style={styles.kicker}>Calendar</Text>
        <Text style={styles.title}>Booked days, in your calendar.</Text>
        <Text style={styles.subtitle}>
          When you are booked, those days show as the project title with a link to the project. If you own the job, the production window shows up the same way.
        </Text>

        {loading ? <ActivityIndicator color={color.text} style={styles.spinner} /> : null}

        {error ? <Text style={styles.error}>{error}</Text> : null}

        {!loading && !connected ? (
          <TouchableOpacity style={styles.primary} disabled={busy} onPress={() => void connect(false)}>
            <Text style={styles.primaryText}>{busy ? 'Connecting…' : 'Connect calendar'}</Text>
          </TouchableOpacity>
        ) : null}

        {!loading && connected ? (
          <View style={styles.card}>
            <Text style={styles.linkLabel}>Calendar link</Text>
            <Text style={styles.link} selectable>
              {feed?.httpsUrl}
            </Text>
            <TouchableOpacity
              style={styles.secondary}
              onPress={() => {
                void Clipboard.setStringAsync(feed?.httpsUrl ?? '')
                Alert.alert('Copied', 'Paste this link into Apple Calendar or Google Calendar.')
              }}
            >
              <Text style={styles.secondaryText}>Copy link</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.primaryInCard} onPress={() => void Linking.openURL(feed?.webcalUrl ?? '')}>
              <Text style={styles.primaryText}>Add to Apple Calendar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondary} onPress={() => void Linking.openURL(feed?.googleUrl ?? '')}>
              <Text style={styles.secondaryText}>Add to Google Calendar</Text>
            </TouchableOpacity>
            <Text style={styles.hint}>
              New bookings show up the next time Apple or Google refreshes the calendar.
            </Text>
            <View style={styles.row}>
              <TouchableOpacity disabled={busy} onPress={() => void connect(true)}>
                <Text style={styles.quiet}>New link</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={busy} onPress={() => void disconnect()}>
                <Text style={styles.danger}>Disconnect</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </KeyboardAwareScrollView>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  topBar: { paddingHorizontal: space.group, paddingBottom: space.gap },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    alignSelf: 'flex-start',
    minHeight: size.touch,
    paddingHorizontal: space.gap,
  },
  backLabel: typeScale.rowTitle,
  scroll: { flex: 1 },
  content: { paddingBottom: space.sectionBreak },
  spinner: { marginTop: space.section },
  kicker: { ...typeScale.label, marginBottom: space.group, paddingHorizontal: space.screenX },
  title: { ...typeScale.screenTitle, marginBottom: space.group, paddingHorizontal: space.screenX },
  subtitle: { ...typeScale.caption, marginBottom: space.section, paddingHorizontal: space.screenX },
  error: { ...typeScale.rowMeta, color: color.warn, paddingHorizontal: space.screenX, marginBottom: space.group },
  card: { marginHorizontal: space.screenX, gap: space.group },
  linkLabel: typeScale.label,
  link: typeScale.caption,
  primary: {
    alignSelf: 'flex-start',
    marginHorizontal: space.screenX,
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  primaryInCard: {
    alignSelf: 'flex-start',
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  primaryText: { ...typeScale.button, color: color.onAccent },
  secondary: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    minHeight: size.button,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  secondaryText: { ...typeScale.button, color: color.text },
  hint: typeScale.caption,
  row: { flexDirection: 'row', gap: space.section, marginTop: space.gap },
  quiet: typeScale.rowTitle,
  danger: { ...typeScale.rowTitle, color: color.warn },
})
