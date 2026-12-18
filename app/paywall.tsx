import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  ImageBackground,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import Purchases, {
  PURCHASES_ERROR_CODE,
  type PurchasesError,
  type PurchasesPackage,
} from 'react-native-purchases'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Check, X } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { useSubscription } from '@/hooks/useSubscription'
import { useRevenueCat } from '@/contexts/RevenueCatContext'
import { openPrivacy, openTerms } from '@/lib/creaLegal'
import { Button } from '@/components/ui/Button'
import { GlassCard } from '@/components/ui/GlassCard'
import { IconButton } from '@/components/ui/IconButton'
import { StatusTag } from '@/components/ui/StatusTag'
import { subscriptionProductTitle } from '@/lib/subscriptionDisclosure'
import {
  RC_PACKAGE_AGENCY,
  RC_PACKAGE_PRO,
  storeProductMatchesRole,
  type SubscriptionPlanKey,
} from '@/lib/revenuecat/config'
import { resolveAppRole } from '@/lib/profileRole'
import { PLATFORM_TRIAL_DAYS } from '@/lib/platformTrial'
import { fetchRoleOfferingPackages, filterPackagesForRole } from '@/lib/revenuecat/offeringsPackages'
import {
  offeringsEmptyMessage,
  offeringsLoadErrorMessage,
  purchasesUnavailableUserMessage,
} from '@/lib/revenuecat/purchasesEnvironment'
import {
  formatPackageDisplayPrice,
  packageCadence,
  storeCurrencyRegionHint,
} from '@/lib/revenuecat/storeProductPrice'
import { ICON_STROKE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

const HEADER_IMAGE = require('@/assets/header_image.jpg')

type PaywallRole = 'freelancer' | 'company'

const PAYWALL_COPY: Record<
  PaywallRole,
  { headline: string; features: readonly string[]; trialLead: string; cta: string }
> = {
  freelancer: {
    headline: 'Land the job that changes everything.',
    features: [
      'Apply to unlimited jobs',
      'Get instant job alerts',
      'Full Workspace, Sun Planner & Invoicing',
    ],
    trialLead: 'New subscribers:',
    cta: 'Get Pro',
  },
  company: {
    headline: 'Fill your roster and hire faster on every shoot.',
    features: [
      'Unlimited job listings & talent pool',
      '5 team seats included on Pro',
      'Applications, postings & hiring dashboard',
    ],
    trialLead: 'New company accounts:',
    cta: 'Get Company Pro',
  },
}

type PlanCard = {
  key: SubscriptionPlanKey
  packageKey: string
  title: string
}

const FREELANCER_PLANS: PlanCard[] = [{ key: 'pro', packageKey: RC_PACKAGE_PRO, title: 'Pro' }]
const COMPANY_PLANS: PlanCard[] = [{ key: 'pro', packageKey: RC_PACKAGE_AGENCY, title: 'Pro' }]

const GERMAN_TESTFLIGHT_NOTE =
  'In TestFlight zeigt die App manchmal USD; beim Bezahlen gilt der Preis aus dem Apple-Dialog (z. B. 8,99 € in Deutschland).'

function periodBesidePrice(cadence: 'monthly' | 'yearly'): string {
  return cadence === 'yearly' ? 'per year' : 'per month'
}

function renewsLine(cadence: 'monthly' | 'yearly'): string {
  return cadence === 'yearly' ? '1 year, renews automatically' : '1 month, renews automatically'
}

function paywallCurrencyNote(hint: string | null): string | null {
  if (hint === GERMAN_TESTFLIGHT_NOTE) return 'TestFlight may show USD. The price in the Apple dialog applies.'
  return hint
}

function isPurchaseCancelled(error: PurchasesError): boolean {
  return error.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
}

function packagePriceMain(
  pkg: PurchasesPackage,
  role: 'freelancer' | 'company',
  cadence: 'monthly' | 'yearly'
): string {
  const display = formatPackageDisplayPrice(pkg, role, cadence)
  return display.text.replace(/\/mo$|\/yr$/i, '').trim()
}

export default function PaywallScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { height: windowHeight } = useWindowDimensions()
  const heroHeight = Math.round(windowHeight * 0.42)
  const { refresh, currentPlan } = useSubscription()
  const { ready, configured, configError } = useRevenueCat()
  const [role, setRole] = useState<'freelancer' | 'company' | ''>('')
  const [packages, setPackages] = useState<PurchasesPackage[]>([])
  const [loadingOfferings, setLoadingOfferings] = useState(true)
  const [busyPackageId, setBusyPackageId] = useState<string | null>(null)
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isLoggedIn, setIsLoggedIn] = useState(false)

  const storeRole: PaywallRole = role === 'company' ? 'company' : 'freelancer'
  const planCards = useMemo(() => (role === 'company' ? COMPANY_PLANS : FREELANCER_PLANS), [role])
  const copy = PAYWALL_COPY[storeRole]

  const loadOfferings = useCallback(async () => {
    if (Platform.OS !== 'ios') {
      setLoadError('In-app subscriptions are only available on iOS.')
      setLoadingOfferings(false)
      return
    }
    if (!configured) {
      setLoadError(configError || purchasesUnavailableUserMessage())
      setLoadingOfferings(false)
      return
    }
    if (!(await Purchases.isConfigured())) {
      setLoadError(configError || purchasesUnavailableUserMessage())
      setLoadingOfferings(false)
      return
    }
    // Wait for account role — otherwise we cannot filter Freelancer vs Company packages.
    if (!role) return
    setLoadingOfferings(true)
    setLoadError(null)
    try {
      const { packages: rolePackages, error } = await fetchRoleOfferingPackages(storeRole, {
        retries: 5,
        retryDelayMs: 2000,
      })
      setPackages(rolePackages)
      if (error || !rolePackages.length) {
        setLoadError(error || offeringsEmptyMessage())
      }
    } catch (e) {
      setLoadError(offeringsLoadErrorMessage(e))
    } finally {
      setLoadingOfferings(false)
    }
  }, [configured, configError, role, storeRole])

  useEffect(() => {
    void (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) {
        setIsLoggedIn(false)
        // Logged-out paywall defaults to Freelancer products.
        setRole('freelancer')
        return
      }
      setIsLoggedIn(true)
      // Set role immediately from JWT so we never briefly expose Company packages
      // (Offering lists Company Yearly first — that became the Freelancer Apple sheet bug).
      const roleHint = resolveAppRole(user.user_metadata?.role, user)
      setRole(roleHint === 'company' ? 'company' : 'freelancer')
      const { data: pr } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', user.id)
        .maybeSingle()
      const r = resolveAppRole(pr?.role, user)
      setRole(r === 'company' ? 'company' : 'freelancer')
    })()
  }, [])

  useEffect(() => {
    if (!ready) return
    void loadOfferings()
  }, [ready, loadOfferings])

  const availableOptions = useMemo(() => {
    if (!role) return []
    // `packages` is already role-filtered from fetchRoleOfferingPackages; keep a safety pass.
    return filterPackagesForRole(packages, storeRole)
  }, [packages, role, storeRole])

  const displayError = loadError
  const sheetLoading = loadingOfferings || !role

  const yearlyPackage = useMemo(
    () => availableOptions.find((p) => packageCadence(p) === 'yearly') ?? null,
    [availableOptions]
  )
  const monthlyPackage = useMemo(
    () => availableOptions.find((p) => packageCadence(p) === 'monthly') ?? null,
    [availableOptions]
  )

  const usesCatalogPriceFallback = useMemo(() => {
    if (!role || !availableOptions.length) return false
    return availableOptions.some((pkg) => {
      const cadence = packageCadence(pkg)
      if (cadence === 'other') return false
      return formatPackageDisplayPrice(pkg, storeRole, cadence).usesCatalogFallback
    })
  }, [availableOptions, role, storeRole])

  const currencyHint = useMemo(() => {
    const sample = availableOptions[0]?.product
    if (!sample?.currencyCode) return null
    return storeCurrencyRegionHint(sample.currencyCode, { usesCatalogFallback: usesCatalogPriceFallback })
  }, [availableOptions, usesCatalogPriceFallback])

  useEffect(() => {
    if (!availableOptions.length) {
      setSelectedPackageId(null)
      return
    }
    const preferred =
      yearlyPackage?.identifier ?? monthlyPackage?.identifier ?? availableOptions[0]?.identifier ?? null
    if (!selectedPackageId || !availableOptions.some((pkg) => pkg.identifier === selectedPackageId)) {
      setSelectedPackageId(preferred)
    }
  }, [availableOptions, yearlyPackage, monthlyPackage, selectedPackageId])

  const purchase = async (pkg: PurchasesPackage, planKey: SubscriptionPlanKey) => {
    if (!configured) {
      Alert.alert('Unavailable', configError || 'Subscriptions are not available in this build.')
      return
    }
    if (!storeProductMatchesRole(pkg.product.identifier, storeRole)) {
      Alert.alert(
        'Unavailable',
        storeRole === 'company'
          ? 'Company Pro plans are not available from the App Store for this build. Try again later or contact support.'
          : 'Freelancer Pro plans are not available from the App Store for this build. Try again later or contact support.'
      )
      return
    }
    setBusyPackageId(pkg.identifier)
    try {
      await Purchases.purchasePackage(pkg)
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (user) {
        await refresh()
        router.replace('/(tabs)/dashboard')
      } else {
        router.replace({
          pathname: '/register',
          params: { fromPurchase: 'true', plan: planKey },
        })
      }
    } catch (e) {
      const err = e as PurchasesError
      if (isPurchaseCancelled(err)) return
      Alert.alert('Purchase failed', err.message || 'Something went wrong. Please try again.')
    } finally {
      setBusyPackageId(null)
    }
  }

  const restore = async () => {
    if (!configured) {
      Alert.alert('Unavailable', configError || 'Subscriptions are not available in this build.')
      return
    }
    setRestoring(true)
    try {
      await Purchases.restorePurchases()
      await refresh()
      const {
        data: { user },
      } = await supabase.auth.getUser()
      Alert.alert('Restored', 'Your purchases were restored.', [
        {
          text: 'OK',
          onPress: () => {
            if (user) router.replace('/(tabs)/dashboard')
            else router.replace('/register')
          },
        },
      ])
    } catch (e) {
      const err = e as PurchasesError
      Alert.alert('Restore failed', err.message || 'No purchases found for this Apple ID.')
    } finally {
      setRestoring(false)
    }
  }

  const selectedPackage = availableOptions.find((pkg) => pkg.identifier === selectedPackageId) ?? null
  const selectedPlan = planCards[0]
  const busy = !!busyPackageId
  const currencyNote = paywallCurrencyNote(currencyHint)
  const offeredPackages = useMemo(() => {
    const rows: { pkg: PurchasesPackage; cadence: 'monthly' | 'yearly' }[] = []
    if (yearlyPackage) rows.push({ pkg: yearlyPackage, cadence: 'yearly' })
    if (monthlyPackage) rows.push({ pkg: monthlyPackage, cadence: 'monthly' })
    if (!yearlyPackage && !monthlyPackage) {
      for (const pkg of availableOptions) {
        const cadence = packageCadence(pkg)
        if (cadence === 'other') continue
        rows.push({ pkg, cadence })
      }
    }
    return rows
  }, [yearlyPackage, monthlyPackage, availableOptions])
  const ctaLabel = currentPlan === 'pro' ? 'Active' : busy ? 'Processing…' : copy.cta
  const ctaDisabled = !selectedPackage || currentPlan === 'pro' || busy

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace('/login')
  }, [router])

  const singleOffer = offeredPackages.length === 1 ? offeredPackages[0] : null

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={{ paddingBottom: insets.bottom + space.section }}
      showsVerticalScrollIndicator={false}
    >
      <ImageBackground source={HEADER_IMAGE} style={{ height: heroHeight }} resizeMode="cover">
        <LinearGradient
          colors={['transparent', color.ground]}
          style={styles.heroFade}
          pointerEvents="none"
        />
        <View style={[styles.heroBar, { paddingTop: insets.top + space.gap }]}>
          <View style={styles.brandRow}>
            <Text style={typeScale.screenTitle}>CREA</Text>
            <StatusTag label="Pro" />
          </View>
          <IconButton
            accessibilityLabel="Close"
            onPress={goBack}
            icon={<X size={22} color={color.text} strokeWidth={ICON_STROKE} />}
          />
        </View>
      </ImageBackground>

      <View style={styles.body}>
        <Text style={styles.headline} numberOfLines={2}>
          {copy.headline}
        </Text>

        <View style={styles.featureList}>
          {copy.features.map((line) => (
            <View key={line} style={styles.featureRow}>
              <Check size={18} color={color.good} strokeWidth={ICON_STROKE} />
              <Text style={styles.featureText}>{line}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.trialLine}>
          {copy.trialLead}{' '}
          <Text style={styles.trialStrong}>{PLATFORM_TRIAL_DAYS}-day free trial</Text>, then billed through Apple.
        </Text>

        {sheetLoading ? (
          <View style={styles.statusBlock}>
            <ActivityIndicator color={color.textOnGlass} />
            <Text style={typeScale.rowMeta}>Loading plans from the App Store…</Text>
          </View>
        ) : displayError ? (
          <View style={styles.statusBlock}>
            <Text style={styles.sheetError}>{displayError}</Text>
            <Button label="Retry" onPress={() => void loadOfferings()} />
          </View>
        ) : (
          <>
            {singleOffer ? (
              <GlassCard>
                <Text style={typeScale.label}>{subscriptionProductTitle(singleOffer.pkg, storeRole)}</Text>
                <View style={styles.priceRow}>
                  <Text style={typeScale.heroLarge}>
                    {packagePriceMain(singleOffer.pkg, storeRole, singleOffer.cadence)}
                  </Text>
                  <Text style={styles.period}>{periodBesidePrice(singleOffer.cadence)}</Text>
                </View>
                <Text style={styles.renews}>{renewsLine(singleOffer.cadence)}</Text>
              </GlassCard>
            ) : offeredPackages.length > 1 ? (
              <GlassCard>
                {offeredPackages.map(({ pkg, cadence }) => {
                  const selected = selectedPackageId === pkg.identifier
                  return (
                    <TouchableOpacity
                      key={pkg.identifier}
                      style={[styles.planRow, selected && styles.planRowSelected]}
                      onPress={() => setSelectedPackageId(pkg.identifier)}
                      disabled={busy}
                      accessibilityRole="radio"
                      accessibilityState={{ selected, disabled: busy }}
                    >
                      <View style={[styles.radio, selected && styles.radioOn]}>
                        {selected ? <View style={styles.radioDot} /> : null}
                      </View>
                      <View style={styles.planRowCopy}>
                        <Text style={typeScale.rowTitle}>{subscriptionProductTitle(pkg, storeRole)}</Text>
                        <Text style={typeScale.caption}>{renewsLine(cadence)}</Text>
                      </View>
                      <Text style={styles.planRowPrice}>{packagePriceMain(pkg, storeRole, cadence)}</Text>
                    </TouchableOpacity>
                  )
                })}
              </GlassCard>
            ) : null}

            <Button
              label={ctaLabel}
              disabled={ctaDisabled}
              onPress={() => selectedPackage && selectedPlan && void purchase(selectedPackage, selectedPlan.key)}
              style={styles.cta}
            />
          </>
        )}

        {currencyNote ? <Text style={styles.currencyNote}>{currencyNote}</Text> : null}

        <Text style={styles.legal}>
          Payment will be charged to your Apple ID account at confirmation of purchase. Subscription
          automatically renews unless canceled at least 24 hours before the end of the current period.
          Manage or cancel in Settings → Apple ID → Subscriptions.
        </Text>

        <View style={styles.linkRow}>
          <TouchableOpacity
            style={styles.linkHit}
            onPress={openPrivacy}
            accessibilityRole="link"
            accessibilityLabel="Privacy Policy"
          >
            <Text style={styles.linkText}>Privacy Policy</Text>
          </TouchableOpacity>
          <Text style={styles.linkDot}>·</Text>
          <TouchableOpacity
            style={styles.linkHit}
            onPress={openTerms}
            accessibilityRole="link"
            accessibilityLabel="Terms of Use (EULA)"
          >
            <Text style={styles.linkText}>Terms of Use (EULA)</Text>
          </TouchableOpacity>
          <Text style={styles.linkDot}>·</Text>
          <TouchableOpacity
            style={styles.linkHit}
            onPress={() => void restore()}
            disabled={restoring}
            accessibilityRole="button"
            accessibilityLabel="Restore purchases"
          >
            <Text style={styles.linkText}>{restoring ? 'Restoring…' : 'Restore purchases'}</Text>
          </TouchableOpacity>
        </View>

        {!isLoggedIn ? (
          <TouchableOpacity
            style={styles.loginBtn}
            onPress={() => router.push('/login')}
            accessibilityRole="button"
          >
            <Text style={styles.loginLink}>Already have an account? Log in</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.ground },
  heroFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '50%' },
  heroBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.screenX,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  body: { paddingHorizontal: space.screenX, paddingTop: space.section, gap: space.section },
  headline: typeScale.screenTitle,
  featureList: { gap: space.group },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  featureText: { ...typeScale.body, flex: 1 },
  trialLine: { ...typeScale.caption, textAlign: 'center' },
  trialStrong: { color: color.text, fontWeight: '600' },
  statusBlock: { alignItems: 'center', gap: space.group },
  sheetError: { ...typeScale.rowMeta, color: color.warn, textAlign: 'center' },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.gap, marginTop: space.gap },
  period: typeScale.rowMeta,
  renews: { ...typeScale.caption, marginTop: space.gap },
  planRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    minHeight: size.touch,
    borderRadius: radius.field,
    paddingHorizontal: space.group,
    paddingVertical: space.gap,
  },
  planRowSelected: { backgroundColor: color.selectedFill },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.lineOnGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: { borderColor: color.accent },
  radioDot: { width: 10, height: 10, borderRadius: radius.pill, backgroundColor: color.accent },
  planRowCopy: { flex: 1 },
  planRowPrice: { ...typeScale.rowTitle, fontVariant: ['tabular-nums'] },
  cta: { alignSelf: 'stretch', width: '100%' },
  currencyNote: { ...typeScale.caption, textAlign: 'center' },
  legal: { ...typeScale.caption, textAlign: 'center', alignSelf: 'center', maxWidth: 320 },
  linkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
  },
  linkHit: { minHeight: size.touch, justifyContent: 'center', paddingHorizontal: space.gap },
  linkText: { ...typeScale.caption, color: color.textOnGlass, textDecorationLine: 'underline' },
  linkDot: typeScale.caption,
  loginBtn: { minHeight: size.touch, justifyContent: 'center', alignSelf: 'center' },
  loginLink: { ...typeScale.rowTitle, textAlign: 'center' },
})
