import { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { PlatformTrialBar } from '@/components/PlatformTrialBar'
import { platformTrialDaysLeft } from '@/lib/platformTrial'
import { isCompanyProfile, isFreelancerProfile } from '@/lib/profileRole'
import { clearBillingNotice, getBillingNotice } from '@/lib/billingNotice'
import { isStaffUnlimitedPro } from '@/lib/staffUnlimitedPro'
import { color, size, space, type as typeScale } from '@/lib/theme'

const TRIAL_NOTICE_COPY = new Set([
  'Web URL missing. Please set EXPO_PUBLIC_CREA_WEB_URL.',
  'Plan switch timed out. Check your connection and confirm creaservices.de is reachable.',
  'Network error while switching plan. Please try again.',
  'Please try again later.',
])

function trialNoticeCopy(message: string | null): string | null {
  const text = message?.trim() ?? ''
  return TRIAL_NOTICE_COPY.has(text) ? text : null
}

export function PlatformTrialBanners({
  userId,
  role,
  trialEndsAt,
  accountCreatedAt,
  hasStripeCustomer,
}: {
  userId?: string | null
  role: string | null
  trialEndsAt: string | null
  accountCreatedAt: string | null
  hasStripeCustomer: boolean
}) {
  const [billingNotice, setBillingNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const msg = await getBillingNotice()
      if (!cancelled) setBillingNotice(trialNoticeCopy(msg))
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const dismissNotice = useCallback(async () => {
    await clearBillingNotice()
    setBillingNotice(null)
  }, [])

  const isBillableRole =
    isFreelancerProfile(role ?? undefined) || isCompanyProfile(role ?? undefined)

  const showTrialBar =
    isBillableRole &&
    !isStaffUnlimitedPro(userId) &&
    !hasStripeCustomer &&
    platformTrialDaysLeft(trialEndsAt, accountCreatedAt) !== null

  if (!billingNotice && !showTrialBar) {
    return null
  }

  return (
    <View style={styles.stack}>
      {billingNotice ? (
        <View style={styles.warnBanner}>
          <Text style={styles.warnText}>{billingNotice}</Text>
          <TouchableOpacity onPress={() => void dismissNotice()} hitSlop={8}>
            <Text style={styles.dismiss}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {showTrialBar ? (
        <PlatformTrialBar trialEndsAt={trialEndsAt} accountCreatedAt={accountCreatedAt} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.group, marginBottom: space.section },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: space.group,
    minHeight: size.touch,
  },
  warnText: { ...typeScale.caption, flex: 1 },
  dismiss: { ...typeScale.caption, color: color.text, flexShrink: 0 },
})
