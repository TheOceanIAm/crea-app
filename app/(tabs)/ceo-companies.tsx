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
import { useRouter, type Href } from 'expo-router'
import { returnToPreviousScreen } from '@/lib/screenReturn'
import { ChevronLeft } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE } from '@/lib/iconTheme'
import { useCeoAccess } from '@/lib/useCeoAccess'
import { resolveProfileDisplayName } from '@/lib/resolveProfileDisplayName'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type CompanyRow = {
  id: string
  name: string
  role: string
  avatar_url: string | null
  headline: string
  location: string
}

function parseCompaniesPayload(raw: unknown): { ok: boolean; companies: CompanyRow[] } {
  if (!raw || typeof raw !== 'object') return { ok: false, companies: [] }
  const o = raw as Record<string, unknown>
  const arr = Array.isArray(o.companies) ? o.companies : []
  return {
    ok: o.ok === true,
    companies: arr.map((r) => {
      const x = r as Record<string, unknown>
      const av = x.avatar_url
      return {
        id: String(x.id ?? ''),
        name: resolveProfileDisplayName(typeof x.name === 'string' ? x.name : null, {
          fallback: 'Company',
        }),
        role: String(x.role ?? ''),
        avatar_url: typeof av === 'string' ? av : null,
        headline: String(x.headline ?? ''),
        location: String(x.location ?? ''),
      }
    }),
  }
}

export default function CeoCompaniesScreen() {
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const { ready, allowed } = useCeoAccess()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [loading, setLoading] = useState(true)
  const [rows, setRows] = useState<CompanyRow[]>([])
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
    const { data, error } = await supabase.rpc('ceo_list_companies', {
      p_search: debounced,
      p_limit: 2000,
    })
    setLoading(false)
    setRefreshing(false)
    if (error) {
      setHint(error.message)
      setRows([])
      return
    }
    const parsed = parseCompaniesPayload(data)
    if (!parsed.ok) {
      setHint('CEO access required.')
      setRows([])
      return
    }
    setRows(parsed.companies)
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
      <Text style={styles.title}>Companies</Text>

      <TextInput
        style={styles.search}
        value={search}
        onChangeText={setSearch}
        placeholder="Search company, headline, location…"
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
          onRefresh={() => load(true)}
          refreshing={refreshing}
          ListEmptyComponent={
            <Text style={styles.empty}>No companies match this search.</Text>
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
                accessibilityLabel={`Open public profile for ${item.name.trim() || 'company'}`}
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
                  {item.location.trim() ? (
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {item.location.trim()}
                    </Text>
                  ) : null}
                  {item.headline.trim() ? (
                    <Text style={styles.rowSub} numberOfLines={2}>
                      {item.headline.trim()}
                    </Text>
                  ) : null}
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
  listFlex: { flex: 1 },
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
  deniedTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  deniedSub: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center' },
})
