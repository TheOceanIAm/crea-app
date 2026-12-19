import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ChevronLeft } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE } from '@/lib/iconTheme'
import { useCeoAccess } from '@/lib/useCeoAccess'
import { resolveProfileDisplayName } from '@/lib/resolveProfileDisplayName'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type UserRow = {
  id: string
  name: string
  role: string
  avatar_url: string | null
  headline: string
}

function parseUsersPayload(raw: unknown): { ok: boolean; users: UserRow[] } {
  if (!raw || typeof raw !== 'object') return { ok: false, users: [] }
  const o = raw as Record<string, unknown>
  const arr = Array.isArray(o.users) ? o.users : []
  return {
    ok: o.ok === true,
    users: arr.map((r) => {
      const x = r as Record<string, unknown>
      const av = x.avatar_url
      return {
        id: String(x.id ?? ''),
        name: resolveProfileDisplayName(typeof x.name === 'string' ? x.name : null, {
          fallback: String(x.role ?? '').toLowerCase() === 'company' ? 'Company' : 'Freelancer',
        }),
        role: String(x.role ?? ''),
        avatar_url: typeof av === 'string' ? av : null,
        headline: String(x.headline ?? ''),
      }
    }),
  }
}

export default function CeoUsersScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const { view } = useLocalSearchParams<{ view?: string }>()
  const recentView = view === 'recent'
  const { ready, allowed } = useCeoAccess()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<UserRow[]>([])
  const [hint, setHint] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(async (isRefresh?: boolean) => {
    if (!allowed) return
    if (isRefresh) setRefreshing(true)
    else setLoading(true)
    setHint(null)
    const { data, error } = await supabase.rpc('ceo_list_users', {
      p_search: debounced,
      p_limit: 150,
    })
    setLoading(false)
    setRefreshing(false)
    if (error) {
      setHint(error.message)
      setRows([])
      return
    }
    const parsed = parseUsersPayload(data)
    if (!parsed.ok) {
      setHint('CEO access required.')
      setRows([])
      return
    }
    setRows(parsed.users)
  }, [allowed, debounced])

  useEffect(() => {
    if (ready && allowed) load()
  }, [ready, allowed, load])

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  if (!allowed) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <TouchableOpacity style={styles.backRow} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
          <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.center}>
          <Text style={styles.deniedTitle}>Access denied</Text>
          <Text style={styles.deniedSub}>This area is for CEO accounts only.</Text>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <TouchableOpacity style={styles.backRow} onPress={() => returnToPreviousScreen(router)} hitSlop={12}>
        <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
        <Text style={styles.backText}>Dashboard</Text>
      </TouchableOpacity>

      <Text style={styles.kicker}>Platform</Text>
      <Text style={styles.title}>Users</Text>

      {recentView ? (
        <Text style={styles.contextHint}>
          Recent signups first (same order as “New users” on the dashboard). Open a row to view their public profile.
        </Text>
      ) : null}

      <TextInput
        style={styles.search}
        value={search}
        onChangeText={setSearch}
        placeholder="Search by name…"
        placeholderTextColor={color.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
      />

      {hint ? (
        <View style={styles.hintBox}>
          <Text style={styles.hintText}>{hint}</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.listPad}>
          <ActivityIndicator color={color.textOnGlass} />
        </View>
      ) : (
        <FlatList
          style={[styles.listFlex, { marginBottom: tabBarInset + space.group }]}
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={() => load(true)}
          ListEmptyComponent={
            <Text style={styles.empty}>No users match this search.</Text>
          }
          renderItem={({ item }) => {
            const uri = item.avatar_url?.trim() ?? ''
            const show = /^https?:\/\//i.test(uri)
            const initial = (item.name || '?').trim().charAt(0).toUpperCase() || '?'
            return (
              <TouchableOpacity
                style={styles.row}
                activeOpacity={0.7}
                onPress={() => router.push(`/profile/${item.id}` as Href)}
                accessibilityRole="button"
                accessibilityLabel={`Open public profile for ${item.name.trim() || 'user'}`}
              >
                {show ? (
                  <Image source={{ uri }} style={styles.avatar} />
                ) : (
                  <View style={styles.avatarPh}>
                    <Text style={styles.avatarLetter}>{initial}</Text>
                  </View>
                )}
                <View style={styles.rowBody}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.headline.trim() ? (
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {item.headline.trim()}
                    </Text>
                  ) : null}
                  <View style={styles.rolePill}>
                    <Text style={styles.rolePillText}>{item.role || '—'}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            )
          }}
        />
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.ground, paddingHorizontal: space.screenX },
  center: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center', padding: space.screenX },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch, alignSelf: 'flex-start' },
  backText: { ...typeScale.button, color: color.text },
  kicker: { ...typeScale.label, marginBottom: space.gap },
  title: { ...typeScale.screenTitle, marginBottom: space.section },
  contextHint: { ...typeScale.caption, marginBottom: space.group },
  listFlex: { flex: 1 },
  search: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    minHeight: size.field,
    ...typeScale.body,
    marginBottom: space.group,
  },
  hintBox: { marginBottom: space.group },
  hintText: typeScale.caption,
  listPad: { paddingVertical: space.section },
  listContent: { paddingBottom: space.sectionBreak },
  empty: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center', marginTop: space.section },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.group,
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    minHeight: size.touch,
  },
  avatar: { width: size.avatar, height: size.avatar, borderRadius: radius.pill, backgroundColor: color.avatarFill },
  avatarPh: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: typeScale.rowTitle,
  rowBody: { flex: 1, minWidth: 0 },
  rowName: typeScale.rowTitle,
  rowSub: { ...typeScale.caption, marginTop: space.gap },
  rolePill: { alignSelf: 'flex-start', marginTop: space.gap },
  rolePillText: typeScale.caption,
  deniedTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  deniedSub: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center' },
})
