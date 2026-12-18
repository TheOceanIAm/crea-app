import { useEffect, useState, type ReactNode } from 'react'
import { Linking, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native'
import { ChevronDown, Cloud, MapPin } from 'lucide-react-native'
import { ICON_STROKE } from '@/lib/iconTheme'
import { GlassCard } from '@/components/ui/GlassCard'
import { SafetyBlock } from '@/components/ui/SafetyBlock'
import { color, radius, space, type as typeScale } from '@/lib/theme'
import { CallSheetShootLocations, shootLocationsPreview } from '@/components/project/CallSheetShootLocations'
import {
  CALL_SHEET_PLACE_ORDER,
  DEFAULT_CALL_SHEET_SAFETY,
  callSheetDayLabel,
  formatCallSheetDate,
  type CallSheetContacts,
  type CallSheetDayTimes,
  type CallSheetDepartments,
  type CallSheetLocation,
  type CallSheetPlaces,
  type CallSheetSceneRow,
} from '@/lib/callSheet'
import { callSheetMapsUrl, callSheetShootLocationsEnabled } from '@/lib/callSheetLocations'
import { fetchCallSheetAtmosphere, type CallSheetAtmosphere } from '@/lib/openMeteoWeather'

type Props = {
  projectTitle: string
  shootDay: string
  projectLocation: string | null
  dayNumber: number | null
  dayCount: number | null
  wrapTime: string
  notes: string
  day: CallSheetDayTimes
  places: CallSheetPlaces
  special: string
  departments: CallSheetDepartments
  contacts: CallSheetContacts
  locations: CallSheetLocation[]
  scenes: CallSheetSceneRow[]
  editable: boolean
  weatherEnabled: boolean
  onChangeDay: (patch: Partial<CallSheetDayTimes>) => void
  onChangePlaces: (patch: Partial<CallSheetPlaces>) => void
  onChangeSpecial: (value: string) => void
  onChangeDepartments: (patch: Partial<CallSheetDepartments>) => void
  onChangeContacts: (patch: Partial<CallSheetContacts>) => void
  onChangeWrap: (value: string) => void
  onChangeNotes: (value: string) => void
  onChangeLocations: (rows: CallSheetLocation[]) => void
  onChangeScenes: (rows: CallSheetSceneRow[]) => void
  you?: { name: string; roleLabel: string; call: string; location: string } | null
  children?: ReactNode
}

function firstLine(value: string, empty = '—') {
  const t = value.trim()
  if (!t) return empty
  return t.split('\n')[0].trim() || empty
}

function Fold({
  title,
  preview,
  warn,
  defaultOpen = false,
  children,
}: {
  title: string
  preview?: string
  warn?: boolean
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <View style={[styles.fold, warn && styles.foldWarn]}>
      <TouchableOpacity style={styles.foldHead} onPress={() => setOpen((v) => !v)} activeOpacity={0.8}>
        <View style={styles.foldHeadText}>
          <Text style={[styles.foldTitle, warn && styles.foldTitleWarn]}>{title}</Text>
          {!open && preview ? (
            <Text style={styles.foldPreview} numberOfLines={1}>
              {preview}
            </Text>
          ) : null}
        </View>
        <ChevronDown
          size={18}
          color={warn ? color.warn : color.textOnGlass}
          strokeWidth={ICON_STROKE}
          style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
        />
      </TouchableOpacity>
      {open ? <View style={styles.foldBody}>{children}</View> : null}
    </View>
  )
}

function Field({
  label,
  value,
  placeholder,
  editable,
  onChange,
  multiline,
}: {
  label: string
  value: string
  placeholder: string
  editable: boolean
  onChange: (v: string) => void
  multiline?: boolean
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.inputTall]}
        value={value}
        placeholder={placeholder}
        placeholderTextColor={color.textDisabled}
        editable={editable}
        onChangeText={onChange}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
      />
    </View>
  )
}

export function CallSheetDayHeader({
  projectTitle,
  shootDay,
  projectLocation,
  dayNumber,
  dayCount,
  wrapTime,
  notes,
  day,
  places,
  special,
  departments,
  contacts,
  locations,
  scenes,
  editable,
  weatherEnabled,
  onChangeDay,
  onChangePlaces,
  onChangeSpecial,
  onChangeDepartments,
  onChangeContacts,
  onChangeWrap,
  onChangeNotes,
  onChangeLocations,
  onChangeScenes,
  you,
  children,
}: Props) {
  const [weather, setWeather] = useState<CallSheetAtmosphere | null>(null)
  const [weatherError, setWeatherError] = useState<string | null>(null)

  useEffect(() => {
    if (!weatherEnabled) {
      setWeather(null)
      setWeatherError(null)
      return
    }
    const loc = projectLocation?.trim()
    if (!loc) {
      setWeather(null)
      setWeatherError(null)
      return
    }
    let cancelled = false
    setWeatherError(null)
    void (async () => {
      try {
        const next = await fetchCallSheetAtmosphere({ locationQuery: loc, date: shootDay })
        if (cancelled) return
        setWeather(next)
        if (!next) setWeatherError('No forecast for this day.')
      } catch (e) {
        if (cancelled) return
        setWeather(null)
        setWeatherError(e instanceof Error ? e.message : 'Weather unavailable')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [weatherEnabled, projectLocation, shootDay])

  const dayLabel = callSheetDayLabel(dayNumber, dayCount)
  const hospitalEmpty = !places.hospital.trim()
  const filledPlaces = CALL_SHEET_PLACE_ORDER.filter((p) => places[p.key].trim()).length
  const weatherPreview = weather
    ? `${weather.high}° / ${weather.low}° · ${weather.summary}`
    : weatherError ?? 'Forecast'
  const notesPreview = firstLine(notes, 'Day notes')
  const medicSet = Boolean(contacts.medic_name?.trim() || contacts.medic_phone?.trim())
  const placesPreview = hospitalEmpty
    ? `${filledPlaces}/5 · Hospital missing`
    : `${filledPlaces}/5 set${medicSet ? ' · Medic' : ''}`
  const specialPreview = firstLine(special, 'None')
  const deptPreview =
    [departments.camera && 'Camera', departments.sound && 'Sound', departments.wardrobe && 'Wardrobe']
      .filter(Boolean)
      .join(' · ') || 'None'
  const contactsPreview =
    [contacts.upm && `UPM ${contacts.upm}`, contacts.first_ad && `1st ${contacts.first_ad}`, contacts.second_ad && `2nd ${contacts.second_ad}`]
      .filter(Boolean)
      .join(' · ') || 'None'

  const openHospital = () => {
    const url = callSheetMapsUrl(places.hospital, Platform.OS === 'android' ? 'android' : 'ios')
    if (url) void Linking.openURL(url)
  }

  return (
    <View style={styles.wrap}>
      <GlassCard>
        <Text style={styles.kicker}>
          {['Call sheet', dayLabel, formatCallSheetDate(shootDay)].filter(Boolean).join(' · ')}
        </Text>
        <View style={styles.callTop}>
          <View style={styles.callTopText}>
            <Text style={you?.call.trim() ? styles.yourCall : styles.yourCallEmpty}>
              {you?.call.trim() || 'No call time yet'}
            </Text>
            <Text style={styles.yourCallLabel}>Your call</Text>
            {you ? (
              <>
                <Text style={styles.youName} numberOfLines={1}>
                  {you.name || 'You'}
                  {you.roleLabel ? ` · ${you.roleLabel}` : ''}
                </Text>
                <Text style={styles.youLoc} numberOfLines={2}>
                  {you.location.trim() || 'Location still open'}
                </Text>
              </>
            ) : (
              <Text style={styles.project} numberOfLines={1}>
                {projectTitle}
              </Text>
            )}
          </View>
          <View style={styles.generalCall}>
            <TextInput
              style={styles.generalCallInput}
              value={day.general_call}
              placeholder="—"
              placeholderTextColor={color.textDisabled}
              editable={editable}
              onChangeText={(v) => onChangeDay({ general_call: v })}
              textAlign="right"
            />
            <Text style={styles.generalCallLabel}>General crew call</Text>
          </View>
        </View>
        <View style={styles.chipRow}>
          <Chip label="Breakfast" value={day.breakfast} placeholder="–" editable={editable} onChange={(v) => onChangeDay({ breakfast: v })} />
          <Chip label="Shoot" value={day.shoot_call} placeholder="–" editable={editable} onChange={(v) => onChangeDay({ shoot_call: v })} />
          <Chip label="Lunch" value={day.lunch} placeholder="–" editable={editable} onChange={(v) => onChangeDay({ lunch: v })} />
          <Chip label="Wrap" value={wrapTime} placeholder="–" editable={editable} onChange={onChangeWrap} />
        </View>
      </GlassCard>

      {children}

      <Fold title="Notes" preview={notesPreview} defaultOpen={Boolean(notes.trim())}>
        <TextInput
          style={[styles.input, styles.notesInput]}
          value={notes}
          placeholder="Schedule, travel, what happened, what's next…"
          placeholderTextColor={color.textDisabled}
          editable={editable}
          onChangeText={onChangeNotes}
          multiline
          textAlignVertical="top"
        />
      </Fold>

      {callSheetShootLocationsEnabled() ? (
        <Fold title="Shoot locations" preview={shootLocationsPreview(locations)} defaultOpen={locations.length > 0}>
          <CallSheetShootLocations
            locations={locations}
            scenes={scenes}
            editable={editable}
            onChangeLocations={onChangeLocations}
            onChangeScenes={onChangeScenes}
          />
        </Fold>
      ) : null}

      <Fold title="Key locations" preview={placesPreview} warn={hospitalEmpty} defaultOpen={hospitalEmpty}>
        <View style={styles.placesHead}>
          <MapPin size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
          <Text style={styles.placesTitle}>Parking, basecamp, HMU, wardrobe, hospital</Text>
        </View>
        <View style={styles.placesGrid}>
          {CALL_SHEET_PLACE_ORDER.filter((place) => place.key !== 'hospital').map((place) => (
            <View key={place.key} style={styles.placeCard}>
              <Text style={styles.placeLabel}>{place.label}</Text>
              <TextInput
                style={styles.placeInput}
                value={places[place.key]}
                placeholder="Address / stage"
                placeholderTextColor={color.textDisabled}
                editable={editable}
                onChangeText={(v) => onChangePlaces({ [place.key]: v })}
                multiline
                textAlignVertical="top"
              />
            </View>
          ))}
        </View>
      </Fold>

      {weatherEnabled ? (
        <Fold title="Weather" preview={weatherPreview}>
          <View style={styles.sideHead}>
            <Cloud size={16} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.sideKicker}>Live forecast</Text>
          </View>
          {weather ? (
            <>
              <Text style={styles.weatherTemp}>
                {weather.high}° / {weather.low}°
              </Text>
              <Text style={styles.weatherSummary}>{weather.summary}</Text>
              <Text style={styles.weatherSun}>
                {weather.sunrise ? `Sunrise ${weather.sunrise}` : 'Sunrise —'}
                {'  ·  '}
                {weather.sunset ? `Sunset ${weather.sunset}` : 'Sunset —'}
              </Text>
              {weather.precipProbMax != null ? (
                <Text style={styles.weatherSun}>Rain {weather.precipProbMax}%</Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.muted}>{weatherError ?? 'Loading forecast…'}</Text>
          )}
        </Fold>
      ) : null}

      <SafetyBlock>
        <TextInput
          style={styles.input}
          value={day.safety_meeting}
          placeholder="Meeting 6:45 · Basecamp"
          placeholderTextColor={color.textDisabled}
          editable={editable}
          onChangeText={(v) => onChangeDay({ safety_meeting: v })}
        />
        <TextInput
          style={[styles.input, styles.inputTall]}
          value={day.safety_note}
          placeholder={DEFAULT_CALL_SHEET_SAFETY}
          placeholderTextColor={color.textDisabled}
          editable={editable}
          onChangeText={(v) => onChangeDay({ safety_note: v })}
          multiline
          textAlignVertical="top"
        />
        <Field
          label="Set medic"
          value={contacts.medic_name ?? ''}
          placeholder="Name"
          editable={editable}
          onChange={(v) => onChangeContacts({ medic_name: v })}
        />
        <Field
          label="Medic phone"
          value={contacts.medic_phone ?? ''}
          placeholder="Phone"
          editable={editable}
          onChange={(v) => onChangeContacts({ medic_phone: v })}
        />
        <Text style={styles.placeLabel}>Nearest ER</Text>
        <TextInput
          style={styles.placeInput}
          value={places.hospital}
          placeholder="Nearest ER — required"
          placeholderTextColor={color.textDisabled}
          editable={editable}
          onChangeText={(v) => onChangePlaces({ hospital: v })}
          multiline
          textAlignVertical="top"
        />
        {places.hospital.trim() ? (
          <TouchableOpacity onPress={openHospital} accessibilityRole="link">
            <Text style={styles.mapsLink}>Apple Maps</Text>
          </TouchableOpacity>
        ) : hospitalEmpty ? (
          <Text style={styles.hospitalHint}>Add the nearest hospital — this is the first thing crew look for.</Text>
        ) : null}
      </SafetyBlock>

      <Fold title="Special instructions" preview={specialPreview}>
        <Field
          label="Set rules"
          value={special}
          placeholder="Closed-toe shoes, rain cover, set rules…"
          editable={editable}
          onChange={onChangeSpecial}
          multiline
        />
      </Fold>

      <Fold title="Department notes" preview={deptPreview}>
        <Field
          label="Camera"
          value={departments.camera}
          placeholder="Handheld package"
          editable={editable}
          onChange={(v) => onChangeDepartments({ camera: v })}
        />
        <Field
          label="Sound"
          value={departments.sound}
          placeholder="Wireless mics"
          editable={editable}
          onChange={(v) => onChangeDepartments({ sound: v })}
        />
        <Field
          label="Wardrobe note"
          value={departments.wardrobe}
          placeholder="Hero jacket backup"
          editable={editable}
          onChange={(v) => onChangeDepartments({ wardrobe: v })}
        />
      </Fold>

      <Fold title="Production contacts" preview={contactsPreview}>
        <Field label="UPM" value={contacts.upm} placeholder="Name" editable={editable} onChange={(v) => onChangeContacts({ upm: v })} />
        <Field
          label="1st AD"
          value={contacts.first_ad}
          placeholder="Name"
          editable={editable}
          onChange={(v) => onChangeContacts({ first_ad: v })}
        />
        <Field
          label="2nd AD"
          value={contacts.second_ad}
          placeholder="Name"
          editable={editable}
          onChange={(v) => onChangeContacts({ second_ad: v })}
        />
      </Fold>
    </View>
  )
}

function Chip({
  label,
  value,
  placeholder,
  editable,
  onChange,
}: {
  label: string
  value: string
  placeholder: string
  editable: boolean
  onChange: (v: string) => void
}) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipLabel}>{label}</Text>
      <TextInput
        style={[styles.chipInput, value.trim() ? null : styles.chipInputEmpty]}
        value={value}
        placeholder={placeholder}
        placeholderTextColor={color.textDisabled}
        editable={editable}
        onChangeText={onChange}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 8 },
  callCard: {
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.fieldFill,
    padding: 16,
    marginBottom: space.group,
  },
  callTop: { flexDirection: 'row', gap: space.rowY, alignItems: 'flex-end', marginTop: space.gap },
  callTopText: { flex: 1, minWidth: 0 },
  yourCall: { ...typeScale.heroTime },
  yourCallEmpty: { ...typeScale.rowTitle, color: color.textOnGlass },
  yourCallLabel: { ...typeScale.rowMeta, color: color.textOnGlass },
  generalCall: { alignItems: 'flex-end', maxWidth: '46%' },
  generalCallInput: { ...typeScale.metric, textAlign: 'right', minWidth: 72, padding: 0 },
  generalCallLabel: { ...typeScale.caption, color: color.textOnGlass, textAlign: 'right' },
  mapsLink: { ...typeScale.rowTitle, color: color.text, marginTop: space.gap },

  kicker: {
    ...typeScale.caption,
    color: color.textOnGlass,
    marginBottom: 6,
  },
  project: { ...typeScale.metric, fontWeight: '800', marginBottom: 4 },
  dateLine: { ...typeScale.caption, fontWeight: '600' },
  dayOf: {
    marginTop: 6,
    ...typeScale.caption,
    fontWeight: '800',
    color: color.text,
  },
  callTimeBox: {
    minWidth: 118,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: 8,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  callTimeInput: {
    color: color.ground,
    ...typeScale.metric,
    fontWeight: '900',
    minWidth: 96,
    padding: 0,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.gap,
    marginTop: space.section,
    paddingTop: space.section,
    borderTopWidth: 1,
    borderTopColor: color.lineOnGlass,
  },
  youCard: {
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.fieldFill,
    padding: 16,
    marginBottom: space.group,
  },
  youKicker: {
    ...typeScale.caption,
    fontWeight: '900',
    color: color.text,
    marginBottom: 10,
  },
  youRow: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  youTimeBox: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 118,
  },
  youTime: { ...typeScale.subScreenTitle, fontWeight: '900' },
  youMeta: { flex: 1, minWidth: 0 },
  youName: { ...typeScale.body, fontWeight: '800', marginBottom: 4 },
  youLocRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  youLoc: { ...typeScale.rowMeta, flex: 1, fontWeight: '600', lineHeight: 18 },
  chip: { flexGrow: 1, flexBasis: '22%' },
  chipLabel: {
    ...typeScale.caption,
    fontWeight: '800',
    color: color.textOnGlass,
    marginBottom: 2,
  },
  chipInput: { ...typeScale.rowTitle, fontWeight: '700', padding: 0 },
  chipInputEmpty: { ...typeScale.caption, fontWeight: '400', color: color.textDisabled },
  fold: { marginBottom: space.section },
  foldWarn: {},
  foldHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  foldHeadText: { flex: 1, minWidth: 0 },
  foldTitle: {
    ...typeScale.caption,
    fontWeight: '800',
    color: color.textOnGlass,
  },
  foldTitleWarn: { color: color.text },
  foldPreview: {
    marginTop: 4,
    ...typeScale.rowMeta,
    fontWeight: '600',
    color: color.textOnGlass,
  },
  foldBody: { paddingHorizontal: 14, paddingBottom: 14 },
  sideHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  sideKicker: {
    ...typeScale.caption,
    fontWeight: '800',
    color: color.textOnGlass,
  },
  weatherTemp: { ...typeScale.subScreenTitle, fontWeight: '900', marginBottom: 4 },
  weatherSummary: { ...typeScale.rowMeta, marginBottom: 6 },
  weatherSun: { ...typeScale.caption, lineHeight: 16 },
  muted: { ...typeScale.caption, lineHeight: 17 },
  placesHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  placesTitle: {
    ...typeScale.caption,
    fontWeight: '700',
    color: color.textOnGlass,
    flex: 1,
  },
  placesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  placeCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: color.ground,
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: color.line,
    padding: 10,
    minHeight: 88,
  },
  placeCardWarn: {
    borderColor: color.line,
    backgroundColor: color.fieldFill,
  },
  placeLabel: {
    ...typeScale.caption,
    fontWeight: '800',
    color: color.textOnGlass,
    marginBottom: 6,
  },
  placeLabelWarn: { color: color.text },
  placeInput: {
    color: color.text,
    ...typeScale.rowMeta,
    fontWeight: '600',
    minHeight: 44,
    padding: 0,
  },
  hospitalHint: {
    ...typeScale.caption,
    color: color.text,
    marginTop: 4,
    lineHeight: 17,
  },
  field: { marginBottom: space.group, flex: 1, minWidth: 0 },
  fieldLabel: {
    ...typeScale.caption,
    fontWeight: '700',
    color: color.textOnGlass,
    marginBottom: 6,
  },
  input: {
    backgroundColor: color.ground,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: color.line,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: color.text,
    ...typeScale.rowTitle,
    fontWeight: '600',
  },
  inputTall: { minHeight: 72, paddingTop: 11 },
  notesInput: { minHeight: 140, paddingTop: 11 },
})