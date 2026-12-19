import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { Search, X } from 'lucide-react-native'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import {
  searchWorkspace,
  WORKSPACE_SEARCH_GROUPS,
  type WorkspaceSearchHit,
  type WorkspaceSearchTab,
} from '@/lib/workspaceSearch'

type Props = {
  projectId: string
  jobId: string | null
  title: string
  includeMessages: boolean
  onOpenTab: (tab: WorkspaceSearchTab) => void
  onOpenChange?: (open: boolean) => void
  leading?: ReactNode
  trailing?: ReactNode
}

export function ProjectWorkspaceSearch({
  projectId,
  jobId,
  title,
  includeMessages,
  onOpenTab,
  onOpenChange,
  leading,
  trailing,
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<WorkspaceSearchHit[]>([])
  const [loading, setLoading] = useState(false)
  const indexedJob = useRef<string | null>(null)
  const inputRef = useRef<TextInput | null>(null)

  const setSearchOpen = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
    if (!next) {
      setQuery('')
      setHits([])
    }
  }

  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => inputRef.current?.focus(), 50)
    return () => clearTimeout(t)
  }, [open])

  useEffect(() => {
    if (!open || !jobId || indexedJob.current === jobId) return
    indexedJob.current = jobId
    void fetchCreaApi('/api/job-attachments/index-pending', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobId }),
      timeoutMs: 20_000,
    })
  }, [open, jobId])

  useEffect(() => {
    if (!open) return
    const needle = query.trim()
    if (needle.length < 2) {
      setHits([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(() => {
      void searchWorkspace({
        projectId,
        jobId,
        query: needle,
        includeMessages,
      })
        .then((next) => {
          if (!cancelled) setHits(next)
        })
        .catch(() => {
          if (!cancelled) setHits([])
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 160)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [open, query, projectId, jobId, includeMessages])

  const groups = useMemo(
    () =>
      WORKSPACE_SEARCH_GROUPS.map((group) => ({
        ...group,
        hits: hits.filter((hit) => hit.kind === group.kind),
      })).filter((group) => group.hits.length > 0),
    [hits]
  )

  const showMenu = open && query.trim().length >= 2

  const openHit = (hit: WorkspaceSearchHit) => {
    setSearchOpen(false)
    onOpenTab(hit.tab)
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.topRow}>
        {leading}
        {open ? (
          <View style={styles.field}>
            <Search size={16} color={color.textMuted} strokeWidth={ICON_STROKE_LARGE} />
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={setQuery}
              placeholder="People, files, documents, chat"
              placeholderTextColor={color.textMuted}
              style={styles.input}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              blurOnSubmit={false}
            />
            {loading ? <ActivityIndicator color={color.text} size="small" /> : null}
          </View>
        ) : (
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
        )}
        <View style={styles.headerActions}>
          {open ? (
            <Pressable onPress={() => setSearchOpen(false)} hitSlop={8} accessibilityLabel="Close search">
              <X size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </Pressable>
          ) : (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => setSearchOpen(true)}
              hitSlop={8}
              accessibilityLabel="Search workspace"
            >
              <Search size={21} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
          )}
          {open ? null : trailing}
        </View>
      </View>
      {showMenu ? (
        <View style={styles.dropdown}>
          <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={styles.dropdownScroll}>
            {groups.length === 0 && !loading ? (
              <Text style={styles.empty}>No matches in this project.</Text>
            ) : (
              groups.map((group) => (
                <View key={group.kind}>
                  <Text style={styles.groupLabel}>{group.label}</Text>
                  {group.hits.map((hit) => (
                    <TouchableOpacity key={`${hit.kind}-${hit.id}`} style={styles.hit} onPress={() => openHit(hit)}>
                      <View style={styles.hitTop}>
                        <Text style={styles.hitTitle} numberOfLines={1}>
                          {hit.title}
                        </Text>
                        {hit.meta ? <Text style={styles.hitMeta}>{hit.meta}</Text> : null}
                      </View>
                      {hit.snippet ? (
                        <Text style={styles.hitSnippet} numberOfLines={1}>
                          {hit.snippet}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </View>
              ))
            )}
          </ScrollView>
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { zIndex: 30, paddingHorizontal: space.screenX, paddingTop: space.gap },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: size.touch },
  headerTitle: { ...typeScale.rowTitle, flex: 1, fontWeight: '600', color: color.text },
  headerActions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { width: 40, height: size.touch, justifyContent: 'center', alignItems: 'center' },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingHorizontal: space.rowY,
    minHeight: size.touch,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
  },
  input: { ...typeScale.body, flex: 1, color: color.text, paddingVertical: 0 },
  dropdown: {
    marginTop: space.gap,
    maxHeight: 320,
    borderRadius: radius.block,
    backgroundColor: color.fieldFill,
    overflow: 'hidden',
  },
  dropdownScroll: { maxHeight: 320 },
  empty: { ...typeScale.rowMeta, paddingHorizontal: space.rowY, paddingVertical: space.section },
  groupLabel: {
    ...typeScale.label,
    paddingHorizontal: space.rowY,
    paddingTop: space.rowY,
    paddingBottom: 2,
  },
  hit: { minHeight: size.touch, paddingHorizontal: space.rowY, paddingVertical: space.gap, justifyContent: 'center' },
  hitTop: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  hitTitle: { ...typeScale.rowTitle, flex: 1 },
  hitMeta: { ...typeScale.caption, color: color.textOnGlass },
  hitSnippet: { ...typeScale.caption, marginTop: 2 },
})
