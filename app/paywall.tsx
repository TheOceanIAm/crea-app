import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  ImageBackground,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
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
import { SubscriptionLegalLinks } from '@/components/SubscriptionLegalLinks'
import {
  buildSubscriptionDisclosure,
  subscriptionLengthLabel,
  subscriptionProductTitle,
} from '@/lib/subscriptionDisclosure'
import {
  RC_PACKAGE_AGENCY,
  RC_PACKAGE_PRO,
  storeProductMatchesRole,
  type SubscriptionPlanKey,
} from '@/lib/revenuecat/config'
import { resolveAppRole } from '@/lib/profileRole'
import { PLATFORM_TRIAL_DAYS } from '@/lib/platformTrial'
import {
  COMPANY_PLAN_PRICE_EUR,
  FREELANCER_PLAN_PRICE_EUR,
  formatCatalogPrice,
} from '@/lib/planCatalogPrices'
import { fetchRoleOfferingPackages, filterPackagesForRole } from '@/lib/revenuecat/offeringsPackages'
import {
  offeringsEmptyMessage,
  offeringsLoadErrorMessage,
  purchasesUnavailableUserMessage,
} from '@/lib/revenuecat/purchasesEnvironment'
import {
  formatPackageDisplayPrice,
  packageCadence,
  shouldUseCatalogPriceFallback,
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

const HERO_HEIGHT = Math.min(420, Math.round(Dimensions.get('window').height * 0.46))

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

function catalogYearlyAmount(role: 'freelancer' | 'company'): number {
  return role === 'company' ? COMPANY_PLAN_PRICE_EUR.proYearly : FREELANCER_PLAN_PRICE_EUR.proYearly
}

function catalogMonthlyAmount(role: 'freelancer' | 'company'): number {
  return role === 'company' ? COMPANY_PLAN_PRICE_EUR.proMonthly : FREELANCER_PLAN_PRICE_EUR.proMonthly
}

function yearlyPerMonthLabel(
  yearlyPkg: PurchasesPackage,
  role: 'freelancer' | 'company'
): string | null {
  if (shouldUseCatalogPriceFallback(yearlyPkg.product)) {
    return `${formatCatalogPrice(catalogYearlyAmount(role) / 12)}/mo`
  }
  const perMonth = yearlyPkg.product.price / 12
  if (!Number.isFinite(perMonth) || perMonth <= 0) return null
  return `${formatCatalogPrice(perMonth)}/mo`
}

function yearlySavingsLabel(
  monthlyPkg: PurchasesPackage | undefined,
  yearlyPkg: PurchasesPackage,
  role: 'freelancer' | 'company'
): string | null {
  if (
    shouldUseCatalogPriceFallback(yearlyPkg.product) ||
    (monthlyPkg && shouldUseCatalogPriceFallback(monthlyPkg.product))
  ) {
    const save = catalogMonthlyAmount(role) * 12 - catalogYearlyAmount(role)
    if (save < 0.5) return null
    return `SAVE ${formatCatalogPrice(save)}/YR`
  }
  const monthly = monthlyPkg?.product.price
  const yearly = yearlyPkg.product.price
  if (monthly == null || !Number.isFinite(monthly) || !Number.isFinite(yearly)) return null
  const save = monthly * 12 - yearly
  if (save < 0.5) return null
  return `SAVE ${formatCatalogPrice(save)}/YR`
}

export default function PaywallScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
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
  const savingsLabel =
    yearlyPackage && role
      ? yearlySavingsLabel(monthlyPackage ?? undefined, yearlyPackage, storeRole)
      : null
  const busy = !!busyPackageId

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace('/login')
  }, [router])

  const renderPlanOption = (pkg: PurchasesPackage, cadence: 'monthly' | 'yearly') => {
    if (!role) return null
    const isSelected = selectedPackageId === pkg.identifier
    const isYearly = cadence === 'yearly'
    const priceMain = packagePriceMain(pkg, storeRole, cadence)
    const perMonthSub = isYearly ? yearlyPerMonthLabel(pkg, storeRole) : null
    const productTitle = subscriptionProductTitle(pkg, storeRole)
    const lengthLabel = subscriptionLengthLabel(cadence)

    return (
      <TouchableOpacity
        key={pkg.identifier}
        style={[styles.planCard, isSelected && styles.planCardSelected]}
        onPress={() => setSelectedPackageId(pkg.identifier)}
        disabled={busy}
        activeOpacity={0.9}
      >
        <View style={styles.planCardLeft}>
          <Text style={styles.planCardTitle}>{productTitle}</Text>
          <Text style={styles.planCardLength}>{lengthLabel}</Text>
          {isYearly && savingsLabel ? (
            <View style={styles.savePill}>
              <Text style={styles.savePillText}>{savingsLabel}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.planCardRight}>
          <Text style={styles.planCardPrice}>{priceMain}</Text>
          {perMonthSub ? <Text style={styles.planCardSubPrice}>{perMonthSub}</Text> : null}
        </View>
      </TouchableOpacity>
    )
  }

  const selectedDisclosure =
    selectedPackage && role ? buildSubscriptionDisclosure(selectedPackage, storeRole) : null

  return (
    <View style={styles.root}>
      <ImageBackground source={HEADER_IMAGE} style={[styles.hero, { height: HERO_HEIGHT }]} resizeMode="cover">
        <LinearGradient
          colors={['rgba(0,0,0,0.15)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.92)']}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.heroContent, { paddingTop: insets.top + 8 }]}>
          <View style={styles.heroTopRow}>
            <View style={styles.brandRow}>
              <Text style={styles.brandLogo}>CREA</Text>
              <View style={styles.proBadge}>
                <Text style={styles.proBadgeText}>Pro</Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={goBack}
              hitSlop={12}
              style={styles.closeBtn}
              accessibilityLabel="Close"
            >
              <X size={22} color={color.text} strokeWidth={ICON_STROKE} />
            </TouchableOpacity>
          </View>

          <Text style={styles.headline}>{copy.headline}</Text>

          <View style={styles.featureList}>
            {copy.features.map((line) => (
              <View key={line} style={styles.featureRow}>
                <Check size={18} color={color.good} strokeWidth={ICON_STROKE} />
                <Text style={styles.featureText}>{line}</Text>
              </View>
            ))}
          </View>
        </View>
      </ImageBackground>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        {sheetLoading ? (
          <View style={styles.sheetCentered}>
            <ActivityIndicator color={color.textOnGlass} />
            <Text style={styles.sheetMuted}>Loading plans from the App Store…</Text>
          </View>
        ) : displayError ? (
          <View style={styles.sheetCentered}>
            <Text style={styles.sheetError}>{displayError}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={() => void loadOfferings()}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.sheetScroll}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <Text style={styles.trialLine}>
              {copy.trialLead}{' '}
              <Text style={styles.trialStrong}>{PLATFORM_TRIAL_DAYS}-day free trial</Text>, then billed
              through Apple.
            </Text>

            {yearlyPackage ? renderPlanOption(yearlyPackage, 'yearly') : null}
            {monthlyPackage ? renderPlanOption(monthlyPackage, 'monthly') : null}

            {!yearlyPackage && !monthlyPackage
              ? availableOptions.map((pkg) => {
                  const cadence = packageCadence(pkg)
                  if (cadence === 'other') return null
                  return renderPlanOption(pkg, cadence)
                })
              : null}

            {selectedDisclosure ? (
              <View style={styles.disclosureBox}>
                <Text style={styles.disclosureTitle}>Auto-renewing subscription</Text>
                <Text style={styles.disclosureLine}>
                  <Text style={styles.disclosureLabel}>Title: </Text>
                  {selectedDisclosure.title}
                </Text>
                <Text style={styles.disclosureLine}>
                  <Text style={styles.disclosureLabel}>Length: </Text>
                  {selectedDisclosure.length}
                </Text>
                <Text style={styles.disclosureLine}>
                  <Text style={styles.disclosureLabel}>Price: </Text>
                  {selectedDisclosure.price}
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={[
                styles.ctaBtn,
                (!selectedPackage || currentPlan === 'pro' || busy) && styles.ctaBtnDisabled,
              ]}
              disabled={!selectedPackage || currentPlan === 'pro' || busy}
              onPress={() => selectedPackage && selectedPlan && void purchase(selectedPackage, selectedPlan.key)}
              activeOpacity={0.9}
            >
              <Text style={styles.ctaBtnText}>
                {currentPlan === 'pro' ? 'Active' : busy ? 'Processing…' : copy.cta}
              </Text>
            </TouchableOpacity>

            {currencyHint ? <Text style={styles.currencyHint}>{currencyHint}</Text> : null}

            <Text style={styles.legal}>
              Payment will be charged to your Apple ID account at confirmation of purchase. Subscription
              automatically renews unless canceled at least 24 hours before the end of the current period.
              Manage or cancel in Settings → Apple ID → Subscriptions.
            </Text>

            <View style={styles.legalLinks}>
              <SubscriptionLegalLinks
                layout="stack"
                variant="dark"
                onRestore={() => void restore()}
                restoring={restoring}
              />
            </View>

            {!isLoggedIn ? (
              <TouchableOpacity
                style={styles.loginBtn}
                onPress={() => router.push('/login')}
                activeOpacity={0.75}
              >
                <Text style={styles.loginLink}>Already have an account? Log in</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.ground },
  hero: { width: '100%', justifyContent: 'flex-end' },
  heroContent: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: space.screenX, paddingBottom: space.section },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.section,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  brandLogo: typeScale.screenTitle,
  proBadge: {
    backgroundColor: color.selectedFill,
    borderRadius: radius.pill,
    paddingHorizontal: space.gap,
    minHeight: 24,
    justifyContent: 'center',
  },
  proBadgeText: typeScale.tag,
  closeBtn: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: { ...typeScale.hero, marginBottom: space.section },
  featureList: { gap: space.group },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  featureText: { ...typeScale.rowTitle, flex: 1 },
  sheet: { flex: 1, backgroundColor: color.ground },
  sheetScroll: { paddingHorizontal: space.screenX, paddingTop: space.section, paddingBottom: space.section },
  sheetCentered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.screenX,
    gap: space.group,
  },
  sheetMuted: typeScale.rowMeta,
  sheetError: { ...typeScale.rowMeta, color: color.warn, textAlign: 'center' },
  retryBtn: {
    borderRadius: radius.pill,
    backgroundColor: color.accent,
    minHeight: size.touch,
    paddingHorizontal: space.cardPad,
    justifyContent: 'center',
  },
  retryBtnText: { ...typeScale.pillButton, color: color.onAccent },
  trialLine: { ...typeScale.caption, textAlign: 'center', marginBottom: space.section },
  trialStrong: { color: color.text, fontWeight: '600' },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.block,
    paddingHorizontal: space.cardPad,
    paddingVertical: space.rowY,
    marginBottom: space.group,
    backgroundColor: color.fieldFill,
    minHeight: size.touch,
  },
  planCardSelected: { backgroundColor: color.selectedFill },
  planCardLeft: { flex: 1, paddingRight: space.gap },
  planCardTitle: typeScale.rowTitle,
  planCardLength: { ...typeScale.caption, marginTop: space.gap },
  savePill: { alignSelf: 'flex-start', marginTop: space.gap },
  savePillText: { ...typeScale.caption, color: color.good },
  planCardRight: { alignItems: 'flex-end' },
  planCardPrice: typeScale.subScreenTitle,
  planCardSubPrice: { ...typeScale.caption, marginTop: space.gap },
  ctaBtn: {
    marginTop: space.gap,
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaBtnDisabled: { opacity: 0.45 },
  ctaBtnText: { ...typeScale.button, color: color.onAccent },
  disclosureBox: { marginTop: space.gap, marginBottom: space.gap, gap: space.gap },
  disclosureTitle: { ...typeScale.label, marginBottom: space.gap },
  disclosureLine: typeScale.caption,
  disclosureLabel: { ...typeScale.caption, color: color.text },
  currencyHint: { ...typeScale.caption, marginTop: space.group, textAlign: 'center' },
  legal: { ...typeScale.caption, marginTop: space.section, textAlign: 'center' },
  legalLinks: { marginTop: space.section, marginBottom: space.gap },
  loginBtn: {
    alignSelf: 'center',
    marginTop: space.section,
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.section,
  },
  loginLink: { ...typeScale.rowTitle, textAlign: 'center' },
})
