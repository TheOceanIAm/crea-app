import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { formatJobListingMeta } from '@/lib/jobListingMeta'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  companyName: string
  companyLogoUrl?: string | null
  title: string
  location?: string | null
  locationType?: string | null
  startDate?: string | null
  budgetType?: string | null
  budgetAmount?: number | null
  budgetCurrency?: string | null
  onPress: () => void
}

function companyInitial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

/** Compact job posting. The whole card opens the job. */
export function JobListingCard({
  companyName,
  companyLogoUrl,
  title,
  location,
  locationType,
  startDate,
  budgetType,
  budgetAmount,
  budgetCurrency,
  onPress,
}: Props) {
  const meta = formatJobListingMeta({
    location,
    locationType,
    startDate,
    budgetType,
    budgetAmount,
    budgetCurrency,
  })
  const logo = companyLogoUrl?.trim()

  return (
    <TouchableOpacity style={styles.card} activeOpacity={0.86} onPress={onPress}>
      <View style={styles.companyRow}>
        {logo ? (
          <Image source={{ uri: logo }} style={styles.logo} />
        ) : (
          <View style={styles.logoFallback}>
            <Text style={styles.logoLetter}>{companyInitial(companyName)}</Text>
          </View>
        )}
        <Text style={styles.companyName} numberOfLines={1}>
          {companyName}
        </Text>
      </View>
      <Text style={styles.title} numberOfLines={2}>
        {title}
      </Text>
      {meta ? <Text style={styles.meta}>{meta}</Text> : null}
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  companyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  logo: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
  },
  logoFallback: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetter: typeScale.rowTitle,
  companyName: { ...typeScale.rowMeta, flex: 1 },
  title: { ...typeScale.rowTitle, marginTop: space.gap },
  meta: { ...typeScale.caption, marginTop: space.gap },
})
