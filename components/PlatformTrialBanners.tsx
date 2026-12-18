import { useCallback, useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import { PlatformTrialBar } from '@/components/PlatformTrialBar'
import { platformTrialDaysLeft } from '@/lib/platformTrial'
import {
  isCeoProfile,
  isCompanyProfile,
  isFreelancerProfile,
} from '@/lib/profileRole'
import { clearBillingNotice, getBillingNotice } from '@/lib/billingNotice'
import { isStaffUnlimitedPro } from '@/lib/staffUnlimitedPro'
import { color, size, space, type as typeScale } from '@/lib/theme'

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
  const router = useRouter()
  const [billingNotice, setBillingNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const msg = await getBillingNotice()
      if (!cancelled) setBillingNotice(msg)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const dismissNotice = useCallback(async () => {
    await clearBillingNotice()
    setBillingNotice(null)
  }, [])

  const isCeo = isCeoProfile(role ?? undefined)
  const isBillableRole =
    isFreelancerProfile(role ?? undefined) || isCompanyProfile(role ?? undefined)

  const showTrialBar =
    isBillableRole &&
    !isStaffUnlimitedPro(userId) &&
    !hasStripeCustomer &&
    platformTrialDaysLeft(trialEndsAt, accountCreatedAt) !== null

  const showCeoTrialHint = isCeo && !isBillableRole

  if (!billingNotice && !showTrialBar && !showCeoTrialHint) {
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

      {showCeoTrialHint ? (
        <View style={styles.warnBanner}>
          <Text style={styles.warnText}>
            Only freelancer and company accounts support trial plans.
          </Text>
          <TouchableOpacity onPress={() => router.push('/(tabs)/profile')} hitSlop={8}>
            <Text style={styles.dismiss}>Profile</Text>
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
