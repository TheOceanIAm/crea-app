import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextStyle,
  View,
} from 'react-native'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type LocationAutocompleteInputProps = {
  value: string
  onChangeText: (value: string) => void
  placeholder?: string
  inputStyle?: StyleProp<TextStyle>
}

type OpenMeteoResult = {
  name?: string
  admin1?: string
  country?: string
}

function formatSuggestion(item: OpenMeteoResult): string | null {
  const name = String(item.name ?? '').trim()
  const admin1 = String(item.admin1 ?? '').trim()
  const country = String(item.country ?? '').trim()
  if (!name) return null
  if (admin1 && country) return `${name}, ${admin1}, ${country}`
  if (country) return `${name}, ${country}`
  return name
}

export function LocationAutocompleteInput({
  value,
  onChangeText,
  placeholder = 'Start typing a city...',
  inputStyle,
}: LocationAutocompleteInputProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const requestIdRef = useRef(0)

  useEffect(() => {
    const query = value.trim()
    if (query.length < 2) {
      setSuggestions([])
      setLoading(false)
      return
    }

    const reqId = requestIdRef.current + 1
    requestIdRef.current = reqId
    const timer = setTimeout(async () => {
      setLoading(true)
      try {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`
        const res = await fetch(url)
        const json = (await res.json()) as { results?: OpenMeteoResult[] }
        if (requestIdRef.current !== reqId) return
        const next = Array.isArray(json.results)
          ? json.results
              .map(formatSuggestion)
              .filter((x): x is string => !!x)
              .filter((x, i, arr) => arr.indexOf(x) === i)
              .slice(0, 6)
          : []
        setSuggestions(next)
      } catch {
        if (requestIdRef.current === reqId) setSuggestions([])
      } finally {
        if (requestIdRef.current === reqId) setLoading(false)
      }
    }, 320)

    return () => clearTimeout(timer)
  }, [value])

  const showList = open && (loading || suggestions.length > 0)
  const mergedInputStyle = useMemo(() => [styles.input, inputStyle], [inputStyle])

  return (
    <View>
      <TextInput
        style={mergedInputStyle}
        value={value}
        onChangeText={(next) => {
          onChangeText(next)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        placeholderTextColor={color.textMuted}
      />
      {showList ? (
        <View style={styles.dropdown}>
          {loading && suggestions.length === 0 ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={color.textOnGlass} size="small" />
              <Text style={styles.loadingText}>Searching locations...</Text>
            </View>
          ) : null}
          {suggestions.map((item) => (
            <Pressable
              key={item}
              style={styles.item}
              onPress={() => {
                onChangeText(item)
                setOpen(false)
                setSuggestions([])
              }}
            >
              <Text style={styles.itemText}>{item}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    minHeight: size.field,
    ...typeScale.body,
  },
  dropdown: {
    marginTop: space.gap,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    overflow: 'hidden',
    marginBottom: space.section,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingHorizontal: space.rowY,
    minHeight: size.touch,
  },
  loadingText: typeScale.caption,
  item: {
    paddingHorizontal: space.rowY,
    minHeight: size.touch,
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  itemText: typeScale.body,
})
