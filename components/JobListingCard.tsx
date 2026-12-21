import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { ChevronRight, Download } from 'lucide-react-native'
import { formatBudgetDisplay } from '@/lib/budgetFormatting'
import { ICON_STROKE } from '@/lib/iconTheme'
import { formatJobListingDate, shortJobPlace } from '@/lib/jobListingMeta'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { parseWorkLocation, workLocationTitle } from '@/lib/workLocationDisplay'

const LOGO = 32
/** Stored marks sit inside a 512 px square with a 30 px inset. Scale crops that ring so the mark fills the circle. */
const LOGO_FILL_SCALE = 512 / 452

type SecondaryAction = {
  label: string
  onPress: () => void
  disabled?: boolean
  accessibilityLabel?: string
}

type Props = {
  companyName: string
  companyLogoUrl?: string | null
  title: string
  location?: string | null
  locationType?: string | null
  /** Role or category, shown in the detail line. */
  role?: string | null
  startDate?: string | null
  budgetType?: string | null
  budgetAmount?: number | null
  budgetCurrency?: string | null
  /** When set, replaces the derived rate. Empty means the rate is unknown. */
  rateLabel?: string | null
  /** When set, replaces the derived employment · role · location line. */
  detail?: string | null
  /** When set, replaces the derived date on the last line. */
  timing?: string | null
  /** Right-hand text action. Omitted rows still open from the row itself. */
  actionLabel?: string
  onPress: () => void
  secondaryAction?: SecondaryAction | null
}

function companyInitial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

function derivedRate(budgetType?: string | null, budgetAmount?: number | null, budgetCurrency?: string | null) {
  const label = formatBudgetDisplay({
    budget_type: budgetType || '',
    budget_amount: budgetAmount ?? null,
    budget_currency: budgetCurrency,
  })
  if (!label || label === '—' || label === 'Rate TBD' || label === 'Budget TBD') {
    return { text: 'Rate TBD', unknown: true }
  }
  return { text: label, unknown: false }
}

function derivedDetail(location?: string | null, locationType?: string | null, role?: string | null) {
  const kind = parseWorkLocation(locationType)
  const employment = kind === 'unknown' ? null : workLocationTitle(kind)
  const place = shortJobPlace(location)
  return [employment, role?.trim() || null, place].filter(Boolean).join(' · ')
}

/** Compact job row. The whole row uses `onPress`. */
export function JobListingCard({
  companyName,
  companyLogoUrl,
  title,
  location,
  locationType,
  role,
  startDate,
  budgetType,
  budgetAmount,
  budgetCurrency,
  rateLabel,
  detail,
  timing,
  actionLabel,
  onPress,
  secondaryAction,
}: Props) {
  const rate =
    rateLabel !== undefined
      ? { text: rateLabel?.trim() || 'Rate TBD', unknown: !rateLabel?.trim() }
      : derivedRate(budgetType, budgetAmount, budgetCurrency)
  const detailLine = (detail !== undefined ? detail : derivedDetail(location, locationType, role))?.trim() || ''
  const timingLine = (timing !== undefined ? timing : formatJobListingDate(startDate))?.trim() || ''
  const logo = companyLogoUrl?.trim()

  return (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={0.86}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={styles.companyRow}>
        {logo ? (
          <View style={styles.logoClip}>
            <Image source={{ uri: logo }} style={styles.logo} resizeMode="cover" />
          </View>
        ) : (
          <View style={styles.logoFallback}>
            <Text style={styles.logoLetter}>{companyInitial(companyName)}</Text>
          </View>
        )}
        <Text style={styles.companyName} numberOfLines={1}>
          {companyName}
        </Text>
      </View>
      <View style={styles.titleRow}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <Text style={rate.unknown ? styles.rateUnknown : styles.rate} numberOfLines={1}>
          {rate.text}
        </Text>
      </View>
      {detailLine ? (
        <Text style={styles.detail} numberOfLines={2}>
          {detailLine}
        </Text>
      ) : null}
      <View style={styles.actionRow}>
        <Text style={styles.timing} numberOfLines={1}>
          {timingLine}
        </Text>
        <View style={styles.actions}>
          {secondaryAction ? (
            <TouchableOpacity
              style={styles.action}
              onPress={secondaryAction.onPress}
              disabled={secondaryAction.disabled}
              accessibilityRole="button"
              accessibilityLabel={secondaryAction.accessibilityLabel ?? secondaryAction.label}
            >
              <Download size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
              <Text style={[styles.secondaryText, secondaryAction.disabled && styles.actionDisabled]}>
                {secondaryAction.label}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.action}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={actionLabel || title}
          >
            {actionLabel ? <Text style={styles.actionText}>{actionLabel}</Text> : null}
            <ChevronRight size={16} color={color.text} strokeWidth={ICON_STROKE} />
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  )
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: space.rowY,
    gap: space.gap,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  companyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
  },
  logoClip: {
    width: LOGO,
    height: LOGO,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    overflow: 'hidden',
  },
  logo: {
    width: LOGO,
    height: LOGO,
    transform: [{ scale: LOGO_FILL_SCALE }],
  },
  logoFallback: {
    width: LOGO,
    height: LOGO,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoLetter: typeScale.rowMeta,
  companyName: { ...typeScale.rowMeta, flex: 1 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.group,
  },
  title: { ...typeScale.rowTitle, flex: 1 },
  rate: { ...typeScale.rowMeta, flexShrink: 0, maxWidth: '46%' },
  rateUnknown: { ...typeScale.rowMeta, flexShrink: 0, color: color.textDisabled },
  detail: typeScale.rowMeta,
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
  },
  timing: { ...typeScale.rowMeta, flex: 1 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.group,
  },
  action: {
    minHeight: size.touch,
    minWidth: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.gap / 2,
  },
  actionText: { ...typeScale.pillButton, color: color.text },
  secondaryText: { ...typeScale.pillButton, color: color.textOnGlass },
  actionDisabled: { opacity: 0.45 },
})
