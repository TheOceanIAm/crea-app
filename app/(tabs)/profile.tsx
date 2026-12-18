import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  Switch,
  Platform,
  Linking,
  Image,
} from 'react-native'
import { KeyboardAwareScrollView } from '@/components/KeyboardAwareScrollView'
import * as Device from 'expo-device'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { router, type Href } from 'expo-router'
import { setScreenReturn } from '@/lib/screenReturn'
import { PreviousScreenButton } from '@/components/PreviousScreenButton'
import type { LucideIcon } from 'lucide-react-native'
import {
  Bell,
  CalendarDays,
  ChevronRight,
  CircleDollarSign,
  CreditCard,
  Eye,
  FileText,
  Hammer,
  Link2,
  MessageCircle,
  Plus,
  Receipt,
  Settings,
  Trash2,
  UserRound,
  Share2,
} from 'lucide-react-native'
import { GlassCard } from '@/components/ui/GlassCard'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { ShareSheetModal } from '@/components/ShareSheetModal'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { SubscriptionLegalLinks } from '@/components/SubscriptionLegalLinks'
import { LocationAutocompleteInput } from '@/components/LocationAutocompleteInput'
import { PasswordField } from '@/components/PasswordField'
import { supabase } from '@/lib/supabase'
import { getAuthUser } from '@/lib/getAuthUser'
import { userFacingErrorMessage } from '@/lib/userFacingError'
import { readCachedDashboardOverview } from '@/lib/dashboardOverview'
import { deleteAccountViaApi } from '@/lib/deleteAccountApi'
import {
  openCreaWebsiteInBrowser,
  getCreaMarketingSiteUrl,
  getLoggedOutEntryRoute,
} from '@/lib/iosAppStoreCompliance'
import { useSubscription } from '@/hooks/useSubscription'
import { ICON_STROKE, ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { pickAndUploadProfileAvatar } from '@/lib/uploadProfileAvatar'
import { isCeoProfile, isCompanyProfile, isFreelancerProfile, resolveAppRole } from '@/lib/profileRole'
import { profileShareUrl } from '@/lib/shareLinks'
import { EQUIPMENT_PRESETS, SKILL_PRESETS } from '@/lib/profileSettingsPresets'
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationDigest,
  type NotificationSettings,
  type PortfolioProject,
  parseNotificationSettings,
  parsePortfolioProjects,
} from '@/lib/profileSettingsExtras'
import { loadPortfolioProjectsForSettings } from '@/lib/freelancerPortfolioTable'
import { resolveCanonicalFreelancerHeadline } from '@/lib/freelancerHeadlineSync'
import { postSyncFreelancerProfileToWeb } from '@/lib/syncFreelancerProfileApi'
import {
  mirrorProfilesToFreelancerProfiles,
  syncFreelancerCoreProfileToWeb,
  syncFreelancerInvoiceFieldsToWeb,
} from '@/lib/syncFreelancerProfileToWeb'
import { registerForExpoPushTokenAsync } from '@/lib/pushNotifications'
import { CreaProfileTabSkeleton } from '@/components/CreaLoading'
import { useUnreadDmCount } from '@/hooks/useUnreadDmCount'
import { isFreelancerPro } from '@/lib/freelancerPlan'
import { loadProToolsPlan } from '@/lib/proEntitlement'
import {
  freelancerPlanDescription,
  freelancerPlanLabel,
  companyStripePlanDescription,
  companyStripePlanLabel,
  normalizeFreelancerPlanKey,
  normalizeCompanyStripePlan,
  type NormalizedFreelancerPlan,
  type CompanyStripePlan,
} from '@/lib/billingDisplay'
import type { CompanySubscriptionPlanDb } from '@/lib/companyPlanFromSession'
import {
  companyPlanPriceLinePerMonth,
  companyPlanPriceLinePerYear,
  companySeatAddonPriceLine,
  freelancerProPriceLineMonthly,
  freelancerProPriceLineYearly,
} from '@/lib/planCatalogPrices'
import { openCompanySeatManagementOnWeb } from '@/lib/companySeatBilling'
import { useAppStorePlanPrices } from '@/hooks/useAppStorePlanPrices'
import { storeCurrencyRegionHint } from '@/lib/revenuecat/storeProductPrice'
import { formatCatalogPrice } from '@/lib/planCatalogPrices'
import { postTrialPlan } from '@/lib/trialPlanApi'
import { setBillingNotice } from '@/lib/billingNotice'
import { openCreaServicesStripeUrl } from '@/lib/stripeWebCheckout'
import {
  fetchFreelancerStripeConnectFromSupabase,
  fetchFreelancerStripeConnectStatus,
  mergeFreelancerStripeConnectStatus,
  openFreelancerStripeConnectOnboarding,
  type FreelancerStripeConnectStatus,
} from '@/lib/freelancerStripeConnect'
import {
  computeCompanyProfileCompletion,
  computeFreelancerProfileCompletion,
  computeFreelancerBillingReadiness,
  computeCompanyBillingReadiness,
  type CompanyProfileCompletionRow,
} from '@/lib/profile-completion'
import { PlatformTrialBar } from '@/components/PlatformTrialBar'
import {
  isWithinPlatformTrialPeriod,
  PLATFORM_TRIAL_DAYS,
  platformTrialDaysLeft,
} from '@/lib/platformTrial'
import { isStaffUnlimitedPro } from '@/lib/staffUnlimitedPro'
import {
  cacheSettingsProfile,
  hydrateSettingsProfileFromDisk,
  persistSettingsProfileToDisk,
  readCachedSettingsProfile,
  type SettingsProfileCache,
} from '@/lib/settingsProfileCache'
import { peekWarmedOverview } from '@/lib/warmAppCaches'

const SUPPORT_EMAIL = 'support@creaservices.com'
const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('CREA App Support')}`
const PROFILE_MENU_EXTRA_BOTTOM = 28
const PROFILE_PLAN_EXTRA_BOTTOM = 48

type MenuId =
  | 'profile'
  | 'preview'
  | 'portfolio'
  | 'rates'
  | 'availability'
  | 'calendar'
  | 'billing'
  | 'plan'
  | 'notifications'
  | 'account'

type MenuItem = {
  id: MenuId
  label: string
  icon: LucideIcon
  href?: Href
}

const MENU_ITEMS: MenuItem[] = [
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'preview', label: 'Preview', icon: Eye, href: '/(tabs)/profile-preview' },
  { id: 'portfolio', label: 'Portfolio', icon: Link2 },
  { id: 'rates', label: 'Rates', icon: CircleDollarSign },
  {
    id: 'availability',
    label: 'Availability',
    icon: CalendarDays,
    href: '/(tabs)/availability',
  },
  {
    id: 'calendar',
    label: 'Calendar',
    icon: CalendarDays,
    href: '/(tabs)/project-calendar',
  },
  { id: 'billing', label: 'Invoice & bank', icon: Receipt },
  { id: 'plan', label: 'Plan', icon: CreditCard },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'account', label: 'Account', icon: Settings },
]

const CEO_HIDDEN_MENU_IDS: MenuId[] = ['portfolio', 'rates', 'availability', 'calendar', 'billing', 'plan']
/** Rates, availability & links are freelancer-focused; companies edit website/social under Profile. */
const COMPANY_HIDDEN_MENU_IDS: MenuId[] = ['portfolio', 'rates', 'availability']

function roleLabel(role: string) {
  if (role === 'company') return 'Company'
  if (role === 'freelancer') return 'Freelancer'
  if (role === 'ceo') return 'CEO'
  return role || '—'
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string
  selected: boolean
  onPress: () => void
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  )
}

function PlanRow({
  title,
  price,
  desc,
  cta,
  current,
  disabled,
  onPress,
}: {
  title: string
  price: string
  desc: string
  cta: string
  current?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <TouchableOpacity
      style={[styles.planRowCard, current && styles.planRowCardCurrent]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.75}
    >
      <View style={styles.planRowTop}>
        <View style={styles.planRowTitleCol}>
          <View style={styles.planRowTitleRow}>
            <Text style={styles.planRowTitle}>{title}</Text>
            {current ? (
              <View style={styles.currentTag}>
                <Text style={styles.currentTagText}>CURRENT</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.planRowPrice}>{price}</Text>
          <Text style={styles.planRowDesc}>{desc}</Text>
        </View>
        <View style={[styles.planRowCta, disabled && styles.planRowCtaDisabled]}>
          <Text style={[styles.planRowCtaText, disabled && styles.planRowCtaTextDisabled]}>{cta}</Text>
        </View>
      </View>
    </TouchableOpacity>
  )
}

function CompanySeatWebPanel() {
  return (
    <View style={styles.seatWebPanel}>
      <Text style={styles.seatWebTitle}>Team seats</Text>
      <Text style={styles.seatWebText}>
        Pro includes 5 seats. Additional seats ({companySeatAddonPriceLine()}) are purchased on creaservices.de
        via Stripe — not in the App Store.
      </Text>
      <TouchableOpacity
        style={styles.secondaryBtn}
        onPress={() => void openCompanySeatManagementOnWeb()}
        activeOpacity={0.85}
      >
        <Text style={styles.secondaryBtnText}>Manage seats on web</Text>
      </TouchableOpacity>
    </View>
  )
}

function CurrentPlanSummary({
  company,
  freelancerPlan,
  companyPlan,
}: {
  company: boolean
  freelancerPlan: NormalizedFreelancerPlan
  companyPlan: CompanyStripePlan
}) {
  const name = company ? companyStripePlanLabel(companyPlan ?? 'free') : freelancerPlanLabel(freelancerPlan)
  const desc = company
    ? companyStripePlanDescription(companyPlan ?? 'free')
    : freelancerPlanDescription(freelancerPlan)

  return (
    <View style={styles.currentPlanBox}>
      <Text style={styles.currentPlanLabel}>Current plan</Text>
      <Text style={styles.currentPlanName}>{name}</Text>
      <Text style={styles.currentPlanDesc}>{desc}</Text>
    </View>
  )
}

function readInitialSettingsBoot(): {
  loading: boolean
  userId: string | null
  cache: SettingsProfileCache | null
} {
  const uid = peekWarmedOverview()?.userId ?? null
  if (!uid) return { loading: true, userId: null, cache: null }
  const cache = readCachedSettingsProfile(uid)
  if (!cache) return { loading: true, userId: uid, cache: null }
  return { loading: false, userId: uid, cache }
}

export default function ProfileScreen() {
  const boot = useRef(readInitialSettingsBoot()).current
  const [loading, setLoading] = useState(boot.loading)
  const [activeMenu, setActiveMenu] = useState<MenuId>('profile')
  const [email, setEmail] = useState(boot.cache?.email ?? '')
  const [role, setRole] = useState(boot.cache?.role ?? '')
  const [loadError, setLoadError] = useState<string | null>(null)

  const [editName, setEditName] = useState(boot.cache?.editName ?? '')
  const [headline, setHeadline] = useState(boot.cache?.headline ?? '')
  const [location, setLocation] = useState(boot.cache?.location ?? '')
  const [bio, setBio] = useState(boot.cache?.bio ?? '')
  const [avatarUrl, setAvatarUrl] = useState(boot.cache?.avatarUrl ?? '')
  const [avatarUrlOpen, setAvatarUrlOpen] = useState(false)
  const [skillsList, setSkillsList] = useState<string[]>(boot.cache?.skillsList ?? [])
  const [equipmentList, setEquipmentList] = useState<string[]>(boot.cache?.equipmentList ?? [])
  const [customSkill, setCustomSkill] = useState('')
  const [customEquip, setCustomEquip] = useState('')

  const [savingProfile, setSavingProfile] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  const [portfolioWebsite, setPortfolioWebsite] = useState(boot.cache?.portfolioWebsite ?? '')
  const [portfolioInstagram, setPortfolioInstagram] = useState(boot.cache?.portfolioInstagram ?? '')
  const [portfolioLinkedin, setPortfolioLinkedin] = useState(boot.cache?.portfolioLinkedin ?? '')
  const [portfolioVimeo, setPortfolioVimeo] = useState(boot.cache?.portfolioVimeo ?? '')
  const [portfolioBehance, setPortfolioBehance] = useState(boot.cache?.portfolioBehance ?? '')
  const [portfolioProjects, setPortfolioProjects] = useState<PortfolioProject[]>(
    boot.cache?.portfolioProjects ?? []
  )
  const [projTitle, setProjTitle] = useState('')
  const [projClient, setProjClient] = useState('')
  const [projLink, setProjLink] = useState('')
  const [savingPortfolio, setSavingPortfolio] = useState(false)

  const [bankHolder, setBankHolder] = useState(boot.cache?.bankHolder ?? '')
  const [bankIban, setBankIban] = useState(boot.cache?.bankIban ?? '')
  const [bankBic, setBankBic] = useState(boot.cache?.bankBic ?? '')
  const [paypalEmail, setPaypalEmail] = useState(boot.cache?.paypalEmail ?? '')
  const [invoiceAddress, setInvoiceAddress] = useState(boot.cache?.invoiceAddress ?? '')
  const [taxNumber, setTaxNumber] = useState(boot.cache?.taxNumber ?? '')
  const [vatRegistered, setVatRegistered] = useState(boot.cache?.vatRegistered ?? false)
  const [savingInvoice, setSavingInvoice] = useState(false)

  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false)

  const [notif, setNotif] = useState<NotificationSettings>(
    boot.cache?.notif ?? { ...DEFAULT_NOTIFICATION_SETTINGS }
  )
  const [savingNotif, setSavingNotif] = useState(false)
  const [registeringPush, setRegisteringPush] = useState(false)

  const [connectStatusLoading, setConnectStatusLoading] = useState(false)
  const [connectStatusError, setConnectStatusError] = useState<string | null>(null)
  const [connectStatus, setConnectStatus] = useState<FreelancerStripeConnectStatus | null>(null)
  const [connectBusy, setConnectBusy] = useState(false)

  const [subscriptionTier, setSubscriptionTier] = useState<'free' | 'pro'>(
    boot.cache?.subscriptionTier ?? 'free'
  )
  /** ISO from `profiles.trial_ends_at` — platform exploration end (same as web). */
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(boot.cache?.trialEndsAt ?? null)
  const [accountCreatedAt, setAccountCreatedAt] = useState<string | null>(null)
  const [switchingTrialPlan, setSwitchingTrialPlan] = useState(false)
  const [stripeCheckoutBusy, setStripeCheckoutBusy] = useState(false)
  const [stripeCustomerId, setStripeCustomerId] = useState<string | null>(null)

  const [dayRate, setDayRate] = useState(boot.cache?.dayRate ?? '')
  const [halfDayRate, setHalfDayRate] = useState(boot.cache?.halfDayRate ?? '')
  const [ratesCurrency, setRatesCurrency] = useState(boot.cache?.ratesCurrency ?? 'EUR')
  const [ratesNotes, setRatesNotes] = useState(boot.cache?.ratesNotes ?? '')
  const [savingRates, setSavingRates] = useState(false)

  const [authUserId, setAuthUserId] = useState<string | null>(boot.userId)
  const [shareProfileOpen, setShareProfileOpen] = useState(false)
  /** Extra company_profiles columns for completion (industry, size, YouTube, etc.). */
  const [companyCpExtras, setCompanyCpExtras] = useState<CompanyProfileCompletionRow | null>(
    boot.cache?.companyCpExtras ?? null
  )
  const profileLoadedAtRef = useRef(boot.cache ? Date.now() : 0)
  const PROFILE_STALE_MS = 45_000

  const applySettingsCache = useCallback((c: SettingsProfileCache) => {
    setEmail(c.email)
    setEditName(c.editName)
    setRole(c.role)
    setHeadline(c.headline)
    setLocation(c.location)
    setBio(c.bio)
    setAvatarUrl(c.avatarUrl)
    setSkillsList(c.skillsList)
    setEquipmentList(c.equipmentList)
    setPortfolioWebsite(c.portfolioWebsite)
    setPortfolioInstagram(c.portfolioInstagram)
    setPortfolioLinkedin(c.portfolioLinkedin)
    setPortfolioVimeo(c.portfolioVimeo)
    setPortfolioBehance(c.portfolioBehance)
    setPortfolioProjects(c.portfolioProjects)
    setBankHolder(c.bankHolder)
    setBankIban(c.bankIban)
    setBankBic(c.bankBic)
    setPaypalEmail(c.paypalEmail)
    setInvoiceAddress(c.invoiceAddress)
    setTaxNumber(c.taxNumber)
    setVatRegistered(c.vatRegistered)
    setNotif(c.notif)
    setSubscriptionTier(c.subscriptionTier)
    setTrialEndsAt(c.trialEndsAt)
    setDayRate(c.dayRate)
    setHalfDayRate(c.halfDayRate)
    setRatesCurrency(c.ratesCurrency)
    setRatesNotes(c.ratesNotes)
    setCompanyCpExtras(c.companyCpExtras)
  }, [])

  const freelancer = isFreelancerProfile(role)
  const ceo = isCeoProfile(role)
  const company = isCompanyProfile(role)
  const { unreadDmCount } = useUnreadDmCount(authUserId, Boolean(authUserId))
  const { isSubscribed: iosStoreSubscribed, currentPlan: iosStorePlan } = useSubscription()
  const inPlatformTrial = useMemo(
    () => isWithinPlatformTrialPeriod(trialEndsAt, accountCreatedAt),
    [trialEndsAt, accountCreatedAt]
  )

  const normalizedFreelancerPlan = useMemo(
    (): NormalizedFreelancerPlan =>
      freelancer ? normalizeFreelancerPlanKey(subscriptionTier) : 'free',
    [freelancer, subscriptionTier]
  )

  const normalizedCompanyPlan = useMemo((): CompanyStripePlan => {
    if (!company) return null
    return normalizeCompanyStripePlan(subscriptionTier) ?? 'free'
  }, [company, subscriptionTier])

  const iosDisplayFreelancerPlan = useMemo((): NormalizedFreelancerPlan => {
    if (iosStoreSubscribed && iosStorePlan !== 'free') {
      return normalizeFreelancerPlanKey(iosStorePlan)
    }
    return normalizedFreelancerPlan
  }, [iosStoreSubscribed, iosStorePlan, normalizedFreelancerPlan])

  const iosDisplayCompanyPlan = useMemo((): CompanySubscriptionPlanDb => {
    if (iosStoreSubscribed && iosStorePlan !== 'free') {
      return normalizeCompanyStripePlan(iosStorePlan) ?? 'free'
    }
    return normalizedCompanyPlan ?? 'free'
  }, [iosStoreSubscribed, iosStorePlan, normalizedCompanyPlan])

  const iosPlanStoreRole: 'freelancer' | 'company' | '' = company
    ? 'company'
    : freelancer
      ? 'freelancer'
      : ''
  const {
    displayPrice: iosStorePriceLine,
    usesCatalogFallback: iosUsesCatalogFallback,
    reload: reloadIosStorePrices,
  } = useAppStorePlanPrices(Platform.OS === 'ios' ? iosPlanStoreRole : '')

  const iosStorePriceHint = useMemo(
    () =>
      iosUsesCatalogFallback
        ? storeCurrencyRegionHint('USD', { usesCatalogFallback: true })
        : null,
    [iosUsesCatalogFallback]
  )

  const profileStrengthPct = useMemo(() => {
    if (ceo) return null
    if (freelancer) {
      const dr = dayRate.trim() === '' ? null : Number.parseFloat(dayRate.replace(',', '.'))
      const rate = dr != null && Number.isFinite(dr) && dr > 0 ? dr : null
      return computeFreelancerProfileCompletion({
        avatar_url: avatarUrl,
        headline,
        location,
        bio,
        skills: skillsList,
        day_rate_amount: rate,
        portfolio_website: portfolioWebsite,
        portfolio_projects: portfolioProjects,
      }).pct
    }
    if (company) {
      const webPrimary = portfolioWebsite.trim()
      const cpMerged: CompanyProfileCompletionRow = {
        company_name: editName,
        logo_url: companyCpExtras?.logo_url ?? avatarUrl ?? undefined,
        website: webPrimary || companyCpExtras?.website?.trim() || undefined,
        industry: companyCpExtras?.industry,
        size: companyCpExtras?.size,
        location,
        bio,
        instagram: portfolioInstagram.trim() || companyCpExtras?.instagram,
        linkedin: portfolioLinkedin.trim() || companyCpExtras?.linkedin,
        vimeo: portfolioVimeo.trim() || companyCpExtras?.vimeo,
        behance: portfolioBehance.trim() || companyCpExtras?.behance,
        youtube: companyCpExtras?.youtube,
        twitter_x: companyCpExtras?.twitter_x,
      }
      return computeCompanyProfileCompletion(editName, avatarUrl, cpMerged).pct
    }
    return null
  }, [
    ceo,
    freelancer,
    company,
    dayRate,
    avatarUrl,
    headline,
    location,
    bio,
    skillsList,
    portfolioWebsite,
    portfolioProjects,
    editName,
    portfolioInstagram,
    portfolioLinkedin,
    portfolioVimeo,
    portfolioBehance,
    companyCpExtras,
  ])

  const billingReadinessPct = useMemo(() => {
    if (ceo) return null
    if (freelancer) {
      return computeFreelancerBillingReadiness({
        invoice_address: invoiceAddress,
        bank_iban: bankIban,
        bank_account_holder: bankHolder,
        paypal_email: paypalEmail,
        bank_bic: bankBic,
        tax_number: taxNumber,
      }).pct
    }
    if (company) {
      return computeCompanyBillingReadiness({
        billing_address: companyCpExtras?.billing_address ?? null,
        billing_email: companyCpExtras?.billing_email ?? null,
        account_email: email,
        vat_id: companyCpExtras?.vat_id ?? null,
      }).pct
    }
    return null
  }, [
    ceo,
    freelancer,
    company,
    invoiceAddress,
    bankIban,
    bankHolder,
    paypalEmail,
    bankBic,
    taxNumber,
    companyCpExtras,
    email,
  ])

  const loadStripeConnectStatus = useCallback(async () => {
    if (!freelancer) return
    setConnectStatusLoading(true)
    setConnectStatusError(null)

    const fromDb = await fetchFreelancerStripeConnectFromSupabase()

    const r = await fetchFreelancerStripeConnectStatus()
    setConnectStatusLoading(false)
    if (r.ok === true) {
      setConnectStatus(mergeFreelancerStripeConnectStatus(r.status, fromDb))
      setConnectStatusError(null)
      return
    }

    setConnectStatus(fromDb)
    setConnectStatusError(r.errorMessage)
  }, [freelancer])

  const visibleMenuItems = useMemo(() => {
    if (ceo) return MENU_ITEMS.filter((item) => !CEO_HIDDEN_MENU_IDS.includes(item.id))
    if (company) return MENU_ITEMS.filter((item) => !COMPANY_HIDDEN_MENU_IDS.includes(item.id))
    return MENU_ITEMS
  }, [ceo, company])

  useEffect(() => {
    const hidden = ceo ? CEO_HIDDEN_MENU_IDS : company ? COMPANY_HIDDEN_MENU_IDS : []
    if (hidden.length && hidden.includes(activeMenu)) setActiveMenu('profile')
  }, [ceo, company, activeMenu])

  const load = useCallback(async (opts?: { force?: boolean }) => {
    if (
      !opts?.force &&
      profileLoadedAtRef.current > 0 &&
      Date.now() - profileLoadedAtRef.current < PROFILE_STALE_MS
    ) {
      return
    }
    setLoadError(null)
    const user = await getAuthUser()
    if (!user) {
      setAuthUserId(null)
      setStripeCustomerId(null)
      setTrialEndsAt(null)
      setAccountCreatedAt(null)
      setLoading(false)
      router.replace(getLoggedOutEntryRoute())
      return
    }
    setEmail(user.email ?? '')
    setAuthUserId(user.id)
    setAccountCreatedAt(typeof user.created_at === 'string' ? user.created_at : null)
    const cid = user.user_metadata?.stripe_customer_id
    setStripeCustomerId(typeof cid === 'string' && cid.trim() ? cid.trim() : null)

    // Instant paint from settings disk/mem (or dashboard shell) while full load runs.
    if (!opts?.force) {
      let settings = readCachedSettingsProfile(user.id)
      if (!settings) {
        await hydrateSettingsProfileFromDisk(user.id)
        settings = readCachedSettingsProfile(user.id)
      }
      if (settings) {
        applySettingsCache({ ...settings, email: user.email ?? settings.email })
        setLoading(false)
      } else {
        const dash = readCachedDashboardOverview(user.id)
        if (dash) {
          if (dash.name) setEditName(dash.name)
          if (dash.role) setRole(dash.role)
          if (dash.avatarUrl) setAvatarUrl(dash.avatarUrl)
          if (dash.trialEndsAt) setTrialEndsAt(dash.trialEndsAt)
          setLoading(false)
        }
      }
    }

    const [{ data, error }, { data: freelancerRates, data: freelancerMirror }] = await Promise.all([
      supabase
        .from('profiles')
        .select(
          'name, role, headline, location, bio, skills, equipment, avatar_url, day_rate_amount, half_day_rate_amount, rates_currency, rates_notes, open_to_remote, open_to_travel, portfolio_website, portfolio_instagram, portfolio_linkedin, portfolio_vimeo, portfolio_behance, portfolio_projects, bank_account_holder, bank_iban, bank_bic, paypal_email, invoice_address, tax_number, vat_registered, notification_settings, subscription_tier, trial_ends_at'
        )
        .eq('id', user.id)
        .single(),
      supabase
        .from('freelancer_profiles')
        .select(
          'day_rate, half_day_rate, job_title, bio, location, skills, essentials, open_to_remote, open_to_travel, website, instagram, linkedin, vimeo, behance, bank_account_holder, bank_iban, bank_bic, paypal_email, invoice_address, steuer_id, vat_registered'
        )
        .eq('id', user.id)
        .maybeSingle(),
    ])

    if (error) {
      setLoadError(userFacingErrorMessage(error, error.message))
      setEditName('')
      setRole('')
      setHeadline('')
      setLocation('')
      setBio('')
      setAvatarUrl('')
      setSkillsList([])
      setEquipmentList([])
      setPortfolioWebsite('')
      setPortfolioInstagram('')
      setPortfolioLinkedin('')
      setPortfolioVimeo('')
      setPortfolioBehance('')
      setPortfolioProjects([])
      setBankHolder('')
      setBankIban('')
      setBankBic('')
      setPaypalEmail('')
      setInvoiceAddress('')
      setTaxNumber('')
      setVatRegistered(false)
      setNotif({ ...DEFAULT_NOTIFICATION_SETTINGS })
      setSubscriptionTier('free')
      setTrialEndsAt(null)
      setDayRate('')
      setHalfDayRate('')
      setRatesCurrency('EUR')
      setRatesNotes('')
      setCompanyCpExtras(null)
    } else {
      const fp = freelancerMirror as Record<string, unknown> | null
      setEditName(data?.name ?? '')
      setRole(resolveAppRole(data?.role, user))
      setHeadline(
        resolveCanonicalFreelancerHeadline(
          typeof data?.headline === 'string' ? data.headline : null,
          typeof fp?.job_title === 'string' ? fp.job_title : null
        )
      )
      setLocation(String(data?.location ?? fp?.location ?? ''))
      setBio(String(data?.bio ?? fp?.bio ?? ''))
      setAvatarUrl(data?.avatar_url ?? '')
      const skillsFromProfiles = Array.isArray(data?.skills) ? data.skills : []
      const skillsFromFp = Array.isArray(fp?.skills) ? (fp.skills as string[]) : []
      setSkillsList(skillsFromProfiles.length > 0 ? skillsFromProfiles : skillsFromFp)
      const equipmentFromProfiles = Array.isArray(data?.equipment) ? data.equipment : []
      const essentialsFromFp = Array.isArray(fp?.essentials) ? (fp.essentials as string[]) : []
      setEquipmentList(
        equipmentFromProfiles.length > 0 ? equipmentFromProfiles : essentialsFromFp
      )
      setPortfolioWebsite(String(data?.portfolio_website ?? fp?.website ?? ''))
      setPortfolioInstagram(String(data?.portfolio_instagram ?? fp?.instagram ?? ''))
      setPortfolioLinkedin(String(data?.portfolio_linkedin ?? fp?.linkedin ?? ''))
      setPortfolioVimeo(String(data?.portfolio_vimeo ?? fp?.vimeo ?? ''))
      setPortfolioBehance(String(data?.portfolio_behance ?? fp?.behance ?? ''))
      const appRole = resolveAppRole(data?.role, user)
      const [mergedPortfolio, companyProfileResult] = await Promise.all([
        loadPortfolioProjectsForSettings(user.id),
        appRole === 'company'
          ? supabase
              .from('company_profiles')
              .select(
                'subscription_plan, company_name, industry, size, website, logo_url, bio, location, instagram, linkedin, vimeo, behance, youtube, twitter_x, billing_address, billing_email, vat_id'
              )
              .eq('id', user.id)
              .maybeSingle()
          : Promise.resolve({ data: null as CompanyProfileCompletionRow | null }),
      ])
      setPortfolioProjects(mergedPortfolio)
      setBankHolder(String(data?.bank_account_holder ?? fp?.bank_account_holder ?? ''))
      setBankIban(String(data?.bank_iban ?? fp?.bank_iban ?? ''))
      setBankBic(String(data?.bank_bic ?? fp?.bank_bic ?? ''))
      setPaypalEmail(String(data?.paypal_email ?? fp?.paypal_email ?? ''))
      setInvoiceAddress(String(data?.invoice_address ?? fp?.invoice_address ?? ''))
      setTaxNumber(String(data?.tax_number ?? fp?.steuer_id ?? ''))
      setVatRegistered(Boolean(data?.vat_registered ?? fp?.vat_registered))
      setNotif(parseNotificationSettings(data?.notification_settings))
      let effectiveTier: 'free' | 'pro'
      if (appRole === 'freelancer') {
        setCompanyCpExtras(null)
        effectiveTier = await loadProToolsPlan(user.id)
      } else if (appRole === 'company') {
        const cp = companyProfileResult.data
        setCompanyCpExtras(cp && typeof cp === 'object' ? (cp as CompanyProfileCompletionRow) : null)
        effectiveTier = await loadProToolsPlan(user.id)
      } else {
        setCompanyCpExtras(null)
        effectiveTier = 'free'
      }
      setSubscriptionTier(effectiveTier)
      const dayRateCanonical =
        freelancerRates?.day_rate != null ? freelancerRates.day_rate : data?.day_rate_amount ?? null
      const halfDayCanonical =
        freelancerRates?.half_day_rate != null
          ? freelancerRates.half_day_rate
          : data?.half_day_rate_amount ?? null
      setDayRate(dayRateCanonical != null ? String(dayRateCanonical) : '')
      setHalfDayRate(halfDayCanonical != null ? String(halfDayCanonical) : '')
      setRatesCurrency((data?.rates_currency as string) || 'EUR')
      setRatesNotes((data?.rates_notes as string) || '')
      const rawTrial = data?.trial_ends_at
      setTrialEndsAt(typeof rawTrial === 'string' && rawTrial.trim() ? rawTrial.trim() : null)

      if (isFreelancerProfile(resolveAppRole(data?.role, user))) {
        void mirrorProfilesToFreelancerProfiles(user.id)
      }

      const snapshot: SettingsProfileCache = {
        email: user.email ?? '',
        editName: data?.name ?? '',
        role: appRole,
        headline: resolveCanonicalFreelancerHeadline(
          typeof data?.headline === 'string' ? data.headline : null,
          typeof fp?.job_title === 'string' ? fp.job_title : null
        ),
        location: String(data?.location ?? fp?.location ?? ''),
        bio: String(data?.bio ?? fp?.bio ?? ''),
        avatarUrl: data?.avatar_url ?? '',
        skillsList: skillsFromProfiles.length > 0 ? skillsFromProfiles : skillsFromFp,
        equipmentList: equipmentFromProfiles.length > 0 ? equipmentFromProfiles : essentialsFromFp,
        portfolioWebsite: String(data?.portfolio_website ?? fp?.website ?? ''),
        portfolioInstagram: String(data?.portfolio_instagram ?? fp?.instagram ?? ''),
        portfolioLinkedin: String(data?.portfolio_linkedin ?? fp?.linkedin ?? ''),
        portfolioVimeo: String(data?.portfolio_vimeo ?? fp?.vimeo ?? ''),
        portfolioBehance: String(data?.portfolio_behance ?? fp?.behance ?? ''),
        portfolioProjects: mergedPortfolio,
        bankHolder: String(data?.bank_account_holder ?? fp?.bank_account_holder ?? ''),
        bankIban: String(data?.bank_iban ?? fp?.bank_iban ?? ''),
        bankBic: String(data?.bank_bic ?? fp?.bank_bic ?? ''),
        paypalEmail: String(data?.paypal_email ?? fp?.paypal_email ?? ''),
        invoiceAddress: String(data?.invoice_address ?? fp?.invoice_address ?? ''),
        taxNumber: String(data?.tax_number ?? fp?.steuer_id ?? ''),
        vatRegistered: Boolean(data?.vat_registered ?? fp?.vat_registered),
        notif: parseNotificationSettings(data?.notification_settings),
        subscriptionTier: effectiveTier,
        trialEndsAt: typeof rawTrial === 'string' && rawTrial.trim() ? rawTrial.trim() : null,
        dayRate: dayRateCanonical != null ? String(dayRateCanonical) : '',
        halfDayRate: halfDayCanonical != null ? String(halfDayCanonical) : '',
        ratesCurrency: (data?.rates_currency as string) || 'EUR',
        ratesNotes: (data?.rates_notes as string) || '',
        companyCpExtras:
          appRole === 'company' && companyProfileResult.data && typeof companyProfileResult.data === 'object'
            ? (companyProfileResult.data as CompanyProfileCompletionRow)
            : null,
      }
      cacheSettingsProfile(user.id, snapshot)
      void persistSettingsProfileToDisk(user.id, snapshot)
    }

    setLoading(false)
    profileLoadedAtRef.current = Date.now()
  }, [applySettingsCache])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  useEffect(() => {
    if (activeMenu !== 'billing' || !freelancer) return
    void loadStripeConnectStatus()
  }, [activeMenu, freelancer, loadStripeConnectStatus])

  useFocusEffect(
    useCallback(() => {
      if (activeMenu !== 'billing' || !freelancer) return
      void loadStripeConnectStatus()
    }, [activeMenu, freelancer, loadStripeConnectStatus])
  )

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'ios' || activeMenu !== 'plan') return
      void reloadIosStorePrices()
    }, [activeMenu, reloadIosStorePrices])
  )

  useEffect(() => {
    if (!switchingTrialPlan) return
    const guard = setTimeout(() => {
      setSwitchingTrialPlan(false)
    }, 25000)
    return () => clearTimeout(guard)
  }, [switchingTrialPlan])

  const switchTrialTier = useCallback(
    async (target: 'free' | 'pro') => {
      if (switchingTrialPlan) return
      setSwitchingTrialPlan(true)
      const fallbackDirectTierUpdate = async (): Promise<boolean> => {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user) return false

        if (company) {
          const { error: metaErr } = await supabase.auth.updateUser({
            data: { company_plan: target },
          })
          if (metaErr) return false
          const { error: companyErr } = await supabase
            .from('company_profiles')
            .update({ subscription_plan: target })
            .eq('id', user.id)
          if (companyErr) return false
        } else {
          const { error: metaErr } = await supabase.auth.updateUser({
            data: { freelancer_plan: target },
          })
          if (metaErr) return false
        }

        const { error: profileErr } = await supabase
          .from('profiles')
          .update({ subscription_tier: target })
          .eq('id', user.id)
        if (profileErr) return false

        return true
      }
      const withTimeout = async <T,>(promise: Promise<T>, ms: number): Promise<T | null> => {
        return await Promise.race([
          promise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
        ])
      }
      try {
        const res = company
          ? await postTrialPlan({ company_plan: target })
          : await postTrialPlan({ freelancer_plan: target })

        if (!res.ok) {
          if (res.error === 'timeout' || res.error === 'network_error') {
            const localOk = await fallbackDirectTierUpdate()
            if (localOk) {
              await withTimeout(supabase.auth.refreshSession(), 6000)
              setSubscriptionTier(target)
              void load()
              Alert.alert(
                'Plan updated',
                'The plan was updated directly in the app (web sync was temporarily unavailable).'
              )
              return
            }
          }
          const errorCopy =
            res.error === 'missing_web_url'
              ? 'Web URL missing. Please set EXPO_PUBLIC_CREA_WEB_URL.'
              : res.error === 'timeout'
                ? 'Plan switch timed out. Check your connection and confirm creaservices.de is reachable.'
                : res.error === 'network_error'
                  ? 'Network error while switching plan. Please try again.'
                  : res.error || 'Please try again later.'
          void setBillingNotice(errorCopy)
          Alert.alert('Could not switch plan', errorCopy)
          return
        }

        await withTimeout(supabase.auth.refreshSession(), 6000)
        setSubscriptionTier(target)
        void load()
        Alert.alert('Plan updated', 'Your trial plan was updated.')
      } finally {
        setSwitchingTrialPlan(false)
      }
    },
    [company, load, switchingTrialPlan]
  )

  const openStripeCustomerPortal = useCallback(async () => {
    if (stripeCheckoutBusy || !stripeCustomerId) return
    setStripeCheckoutBusy(true)
    try {
      const returnPath = company ? '/settings/company' : '/settings/freelancer'
      const ok = await openCreaServicesStripeUrl({
        apiPath: '/api/stripe/portal',
        body: { returnPath },
      })
      if (ok) {
        Alert.alert(
          'Billing portal',
          'When you are done in Stripe, return to the app. Open Plan again to refresh if your subscription changed.'
        )
      }
    } finally {
      setStripeCheckoutBusy(false)
    }
  }, [stripeCheckoutBusy, stripeCustomerId, company])

  const startFreelancerPaidCheckout = useCallback(async () => {
    if (stripeCheckoutBusy) return
    setStripeCheckoutBusy(true)
    try {
      const ok = await openCreaServicesStripeUrl({ apiPath: '/api/stripe/checkout', body: { plan: 'pro' } })
      if (ok) {
        Alert.alert(
          'Stripe checkout',
          'Complete payment in the browser. Apple Pay and cards are offered when supported. Then return here and open Plan again to refresh.'
        )
      }
    } finally {
      setStripeCheckoutBusy(false)
    }
  }, [stripeCheckoutBusy])

  const startCompanyPaidCheckout = useCallback(async () => {
    if (stripeCheckoutBusy) return
    setStripeCheckoutBusy(true)
    try {
      const ok = await openCreaServicesStripeUrl({
        apiPath: '/api/stripe/checkout-company',
        body: { company_plan: 'pro' },
      })
      if (ok) {
        Alert.alert(
          'Stripe checkout',
          'Complete payment in the browser. Apple Pay and cards are offered when supported. Then return here and open Plan again to refresh.'
        )
      }
    } finally {
      setStripeCheckoutBusy(false)
    }
  }, [stripeCheckoutBusy])

  const displayLetter = useMemo(
    () => (editName || email || '?').trim().charAt(0).toUpperCase() || '?',
    [editName, email]
  )

  const profilePublicUrl = useMemo(
    () => (authUserId ? profileShareUrl(authUserId) : null),
    [authUserId]
  )
  const profileCardMessage = useMemo(
    () => `${editName.trim() || 'My Crea profile'} — view my profile on Crea`,
    [editName]
  )

  const avatarUri = avatarUrl.trim()
  const showAvatarImage = /^https?:\/\//i.test(avatarUri)

  const toggleSkill = (label: string) => {
    setSkillsList((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]))
  }

  const toggleEquipment = (label: string) => {
    setEquipmentList((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    )
  }

  const addCustomSkill = () => {
    const t = customSkill.trim()
    if (!t) return
    if (!skillsList.includes(t)) setSkillsList((p) => [...p, t])
    setCustomSkill('')
  }

  const addCustomEquip = () => {
    const t = customEquip.trim()
    if (!t) return
    if (!equipmentList.includes(t)) setEquipmentList((p) => [...p, t])
    setCustomEquip('')
  }

  const saveProfile = async () => {
    const trimmed = editName.trim()
    if (!trimmed) {
      Alert.alert('Profile', 'Please enter a name.')
      return
    }
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    setSavingProfile(true)
    const payload: Record<string, unknown> = {
      name: trimmed,
      headline: headline.trim() || null,
      location: location.trim() || null,
      bio: bio.trim() || null,
      avatar_url: avatarUrl.trim() || null,
    }
    if (freelancer) {
      payload.skills = skillsList
      payload.equipment = equipmentList
    }
    if (company) {
      payload.portfolio_website = portfolioWebsite.trim() || null
      payload.portfolio_instagram = portfolioInstagram.trim() || null
      payload.portfolio_linkedin = portfolioLinkedin.trim() || null
      payload.portfolio_vimeo = portfolioVimeo.trim() || null
      payload.portfolio_behance = portfolioBehance.trim() || null
    }

    const { error } = await supabase.from('profiles').update(payload).eq('id', user.id)
    if (error) {
      setSavingProfile(false)
      Alert.alert('Save failed', error.message)
      return
    }

    if (freelancer) {
      const mirror = await syncFreelancerCoreProfileToWeb(user.id, {
        headline: headline.trim() || null,
        bio: bio.trim() || null,
        location: location.trim() || null,
        skills: skillsList,
        equipment: equipmentList,
      })
      if (mirror.error) {
        setSavingProfile(false)
        Alert.alert('Save failed', mirror.error)
        return
      }
    }

    setSavingProfile(false)
    Alert.alert('Saved', 'Your profile was updated.')
  }

  const changePhoto = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setUploadingAvatar(true)
    const result = await pickAndUploadProfileAvatar(user.id)
    setUploadingAvatar(false)
    if (result.ok === false) {
      if (!result.cancelled) Alert.alert('Photo', result.error)
      return
    }
    setAvatarUrl(result.publicUrl)
    Alert.alert('Saved', 'Your profile photo was updated.')
  }

  const saveRates = async () => {
    if (!freelancer) return
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const dr = dayRate.trim() === '' ? null : parseFloat(dayRate.replace(',', '.'))
    const hr = halfDayRate.trim() === '' ? null : parseFloat(halfDayRate.replace(',', '.'))
    if (dr != null && (Number.isNaN(dr) || dr < 0)) {
      Alert.alert('Rates', 'Day rate must be a valid number.')
      return
    }
    if (hr != null && (Number.isNaN(hr) || hr < 0)) {
      Alert.alert('Rates', 'Half-day rate must be a valid number.')
      return
    }
    setSavingRates(true)
    const { error } = await supabase
      .from('profiles')
      .update({
        day_rate_amount: dr,
        half_day_rate_amount: hr,
        rates_currency: ratesCurrency.trim().toUpperCase() || 'EUR',
        rates_notes: ratesNotes.trim() || null,
      })
      .eq('id', user.id)
    const { error: legacyRateError } = await supabase
      .from('freelancer_profiles')
      .upsert(
        {
          id: user.id,
          day_rate: dr,
          half_day_rate: hr,
        },
        { onConflict: 'id' }
      )
    if (!error && !legacyRateError && freelancer) {
      await mirrorProfilesToFreelancerProfiles(user.id)
    }
    setSavingRates(false)
    if (error || legacyRateError) {
      Alert.alert('Save failed', error?.message || legacyRateError?.message || 'Could not save rates.')
      return
    }
    Alert.alert('Saved', 'Your rates were updated.')
  }

  const addPortfolioProject = () => {
    const t = projTitle.trim()
    if (!t) {
      Alert.alert('Portfolio', 'Please enter a project title.')
      return
    }
    setPortfolioProjects((p) => [...p, { title: t, client: projClient.trim(), link: projLink.trim() }])
    setProjTitle('')
    setProjClient('')
    setProjLink('')
  }

  const removePortfolioProject = (index: number) => {
    setPortfolioProjects((p) => p.filter((_, i) => i !== index))
  }

  const savePortfolio = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setSavingPortfolio(true)
    const payload: Record<string, unknown> = {
      portfolio_website: portfolioWebsite.trim() || null,
      portfolio_instagram: portfolioInstagram.trim() || null,
      portfolio_linkedin: portfolioLinkedin.trim() || null,
      portfolio_vimeo: portfolioVimeo.trim() || null,
      portfolio_behance: portfolioBehance.trim() || null,
    }
    if (!company) {
      payload.portfolio_projects = portfolioProjects
    }
    const { error } = await supabase.from('profiles').update(payload).eq('id', user.id)
    if (error) {
      setSavingPortfolio(false)
      Alert.alert('Save failed', error.message)
      return
    }

    if (!company) {
      const sync = await postSyncFreelancerProfileToWeb()
      if (!sync.ok) {
        const fallback = await mirrorProfilesToFreelancerProfiles(user.id)
        if (fallback.error) {
          setSavingPortfolio(false)
          Alert.alert('Save failed', sync.error ?? fallback.error)
          return
        }
      }
      const refreshed = await loadPortfolioProjectsForSettings(user.id)
      setPortfolioProjects(refreshed)
    }

    setSavingPortfolio(false)
    Alert.alert('Saved', company ? 'Links were updated.' : 'Portfolio & links were updated.')
  }

  const saveInvoiceBank = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    setSavingInvoice(true)
    const { error } = await supabase
      .from('profiles')
      .update({
        bank_account_holder: bankHolder.trim() || null,
        bank_iban: bankIban.trim() || null,
        bank_bic: bankBic.trim() || null,
        paypal_email: paypalEmail.trim() || null,
        invoice_address: invoiceAddress.trim() || null,
        tax_number: taxNumber.trim() || null,
        vat_registered: vatRegistered,
      })
      .eq('id', user.id)
    if (error) {
      setSavingInvoice(false)
      Alert.alert('Save failed', error.message)
      return
    }

    if (freelancer) {
      const mirror = await syncFreelancerInvoiceFieldsToWeb(user.id, {
        bank_account_holder: bankHolder,
        bank_iban: bankIban,
        bank_bic: bankBic,
        paypal_email: paypalEmail,
        invoice_address: invoiceAddress,
        tax_number: taxNumber,
        vat_registered: vatRegistered,
      })
      if (mirror.error) {
        setSavingInvoice(false)
        Alert.alert('Save failed', mirror.error)
        return
      }
    }

    setSavingInvoice(false)
    Alert.alert('Saved', 'Invoice details were saved.')
  }

  const writeNotificationSettings = async (
    payload: NotificationSettings
  ): Promise<{ error: Error | null }> => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { error: new Error('Not signed in') }
    const { error } = await supabase
      .from('profiles')
      .update({ notification_settings: payload })
      .eq('id', user.id)
    return { error: error ? new Error(error.message) : null }
  }

  const saveNotificationSettings = async () => {
    setSavingNotif(true)
    const { error } = await writeNotificationSettings(notif)
    setSavingNotif(false)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    Alert.alert('Saved', 'Notifications were updated.')
  }

  const setDigest = (d: NotificationDigest) => {
    setNotif((n) => ({ ...n, digest: d }))
  }

  const enablePushOnDevice = async () => {
    if (Platform.OS === 'web') {
      Alert.alert('Not available', 'Push notifications are not supported in the web build.')
      return
    }
    setRegisteringPush(true)
    const res = await registerForExpoPushTokenAsync()
    setRegisteringPush(false)
    if (res.ok === false) {
      if (res.reason === 'simulator') {
        Alert.alert(
          'Simulator',
          'Push tokens are only available on a physical iPhone or Android device.'
        )
        return
      }
      if (res.reason === 'denied') {
        Alert.alert(
          'Permission needed',
          'Allow notifications for CREA in your system settings to receive pushes.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => {}) },
          ]
        )
        return
      }
      Alert.alert('Push unavailable', res.reason)
      return
    }
    const next: NotificationSettings = {
      ...notif,
      pushEnabled: true,
      expoPushToken: res.token,
    }
    setNotif(next)
    const { error } = await writeNotificationSettings(next)
    if (error) {
      Alert.alert('Save failed', error.message)
      return
    }
    Alert.alert('Push enabled', 'This device is registered.')
  }

  const disablePushOnDevice = async () => {
    const next: NotificationSettings = {
      ...notif,
      pushEnabled: false,
      expoPushToken: null,
    }
    setNotif(next)
    const { error } = await writeNotificationSettings(next)
    if (error) {
      Alert.alert('Save failed', error.message)
    }
  }

  const pushRegistered = Boolean(notif.pushEnabled && notif.expoPushToken)

  const savePassword = async () => {
    if (newPassword.length < 6) {
      Alert.alert('Password', 'At least 6 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      Alert.alert('Password', 'Passwords do not match.')
      return
    }
    setSavingPassword(true)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setSavingPassword(false)

    if (error) {
      Alert.alert('Password', error.message)
      return
    }
    setNewPassword('')
    setConfirmPassword('')
    Alert.alert('Saved', 'Your password was changed.')
  }

  const openHelp = () => {
    void Linking.openURL(SUPPORT_MAILTO).catch(() => {
      Alert.alert('Contact support', `Could not open Mail. Email us at ${SUPPORT_EMAIL}`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Open Mail',
          onPress: () => {
            void Linking.openURL(SUPPORT_MAILTO)
          },
        },
      ])
    })
  }

  const handleLogout = async () => {
    Alert.alert('Sign out', 'Sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.auth.signOut({ scope: 'local' })
          if (error) {
            Alert.alert('Sign out failed', error.message)
            return
          }
          router.replace(getLoggedOutEntryRoute())
        },
      },
    ])
  }

  const runDeleteAccount = async () => {
    setDeleteAccountBusy(true)
    try {
      const r = await deleteAccountViaApi()
      if (r.ok) {
        await supabase.auth.signOut({ scope: 'local' })
        router.replace(getLoggedOutEntryRoute())
      } else {
        Alert.alert('Delete failed', 'error' in r ? r.error : 'Unknown error')
      }
    } finally {
      setDeleteAccountBusy(false)
    }
  }

  const confirmDeleteAccount = () => {
    Alert.alert(
      'Delete account',
      'Your account and all associated data will be permanently deleted. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete permanently',
          style: 'destructive',
          onPress: () => void runDeleteAccount(),
        },
      ]
    )
  }

  const onMenuPress = (item: MenuItem) => {
    if (item.href) {
      if (item.id === 'calendar') setScreenReturn('/(tabs)/profile')
      router.navigate(item.href)
      return
    }
    setActiveMenu(item.id)
  }

  if (loading) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <CreaProfileTabSkeleton />
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  const bottomExtra = activeMenu === 'plan' ? PROFILE_PLAN_EXTRA_BOTTOM : PROFILE_MENU_EXTRA_BOTTOM

  const placeholder = (title: string, body: string) => (
    <View style={styles.sectionCard}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardSubtitle}>{body}</Text>
      <View style={styles.placeholderBox}>
        <Hammer size={28} color={color.textOnGlass} strokeWidth={ICON_STROKE_LARGE} />
        <Text style={styles.placeholderText}>Coming soon</Text>
      </View>
    </View>
  )

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.flex}>
        <PreviousScreenButton />
        <View style={styles.headerRow}>
          <Text style={styles.brand}>Crea</Text>
          <View style={styles.headerRight}>
            <TouchableOpacity
              style={styles.headerShareBtn}
              onPress={() => {
                setScreenReturn('/(tabs)/profile')
                router.push('/(tabs)/messages')
              }}
              hitSlop={10}
              accessibilityLabel="Messages"
            >
              <MessageCircle size={20} color={color.text} strokeWidth={ICON_STROKE} />
              {unreadDmCount > 0 ? <View style={styles.headerMsgDot} /> : null}
            </TouchableOpacity>
            {(freelancer || company) && authUserId ? (
              <TouchableOpacity
                style={styles.headerShareBtn}
                onPress={() => setShareProfileOpen(true)}
                hitSlop={10}
                accessibilityLabel="Share profile"
              >
                <Share2 size={20} color={color.text} strokeWidth={ICON_STROKE} />
              </TouchableOpacity>
            ) : null}
            <View style={styles.roleBadge}>
              <Text style={styles.roleText}>{roleLabel(role)}</Text>
            </View>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.menuScroll}
          contentContainerStyle={styles.menuScrollContent}
        >
          {visibleMenuItems.map((item) => {
            const active = activeMenu === item.id
            return (
              <TouchableOpacity
                key={item.id}
                onPress={() => onMenuPress(item)}
                style={[styles.menuItem, active && styles.menuItemActive]}
                activeOpacity={0.8}
              >
                <Text style={[styles.menuLabel, active && styles.menuLabelActive]}>{item.label}</Text>
              </TouchableOpacity>
            )
          })}
        </ScrollView>

        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          extraBottomPadding={bottomExtra}
        >
          {loadError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorTitle}>Couldn’t load profile</Text>
              <Text style={styles.errorText}>{loadError}</Text>
              {/connection pool|timed out|timeout|temporarily unavailable|database is busy/i.test(
                loadError
              ) ? (
                <Text style={styles.errorHint}>
                  This is taking longer than usual. Wait a few seconds, leave this tab and come back, or tap
                  Retry.
                </Text>
              ) : /column|schema|does not exist|PGRST/i.test(loadError) ? (
                <Text style={styles.errorHint}>
                  We couldn’t read your profile. Try again in a moment. If it keeps failing, sign out and back
                  in.
                </Text>
              ) : (
                <Text style={styles.errorHint}>Try again in a moment. If it keeps failing, sign out and back in.</Text>
              )}
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => void load({ force: true })}
                activeOpacity={0.85}
              >
                <Text style={styles.retryBtnText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {activeMenu === 'profile' ? (
            <GlassCard style={styles.profileStrengthCard}>
              <View style={styles.identityHead}>
                <TouchableOpacity
                  onPress={changePhoto}
                  disabled={uploadingAvatar}
                  activeOpacity={0.85}
                  accessibilityLabel="Change profile photo"
                >
                  {showAvatarImage ? (
                    <Image source={{ uri: avatarUri }} style={styles.photoSquare} />
                  ) : (
                    <View style={styles.photoPlaceholder}>
                      {uploadingAvatar ? (
                        <ActivityIndicator color={color.text} />
                      ) : (
                        <Text style={styles.photoLetter}>{displayLetter}</Text>
                      )}
                    </View>
                  )}
                </TouchableOpacity>
                <View style={styles.identityCopy}>
                  <Text style={styles.identityName} numberOfLines={1}>
                    {editName.trim() || 'Profile'}
                  </Text>
                  <Text style={styles.identityMeta} numberOfLines={2}>
                    {[headline.trim(), location.trim()].filter(Boolean).join(' · ') || roleLabel(role)}
                  </Text>
                </View>
              </View>
              {profileStrengthPct !== null ? (
                <>
                  <View style={styles.profileStrengthTop}>
                    <Text style={styles.profileStrengthTitle}>
                      {company ? 'Company profile strength' : 'Profile strength'}
                    </Text>
                    <Text
                      style={[
                        styles.profileStrengthPct,
                        profileStrengthPct >= 100 && styles.profileStrengthPctDone,
                      ]}
                    >
                      {profileStrengthPct}%
                    </Text>
                  </View>
                  <View style={styles.profileStrengthTrack}>
                    <View style={[styles.profileStrengthFill, { width: `${profileStrengthPct}%` }]} />
                  </View>
                  {profileStrengthPct < 100 ? (
                    <Text style={styles.profileStrengthHint}>
                      Fill missing sections to reach 100%. Push reminders use the same checklist (optional under
                      Notifications).
                    </Text>
                  ) : null}
                </>
              ) : null}
            </GlassCard>
          ) : null}

          {activeMenu === 'profile' && (
            <>
              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Your identity</Text>
                <Text style={styles.cardSubtitle}>
                  {company
                    ? 'How freelancers see your company on job posts and your public profile.'
                    : 'How companies see you on Crea.'}
                </Text>

                <Text style={styles.photoHint}>Shown on your public profile.</Text>
                <TouchableOpacity
                  style={styles.photoUploadBtn}
                  onPress={changePhoto}
                  disabled={uploadingAvatar}
                >
                  {uploadingAvatar ? (
                    <ActivityIndicator color={color.text} />
                  ) : (
                    <Text style={styles.photoUploadBtnText}>Choose from library</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.urlToggle}
                  onPress={() => setAvatarUrlOpen((open) => !open)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: avatarUrlOpen }}
                >
                  <Text style={styles.urlToggleText}>Use an image URL instead</Text>
                </TouchableOpacity>
                {avatarUrlOpen ? (
                  <>
                    <Text style={styles.fieldLabel}>Image URL</Text>
                    <TextInput
                      style={styles.input}
                      value={avatarUrl}
                      onChangeText={setAvatarUrl}
                      placeholder="https://…"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      accessibilityLabel="Image URL"
                    />
                  </>
                ) : null}

                <Text style={styles.fieldLabel}>Full name</Text>
                <TextInput
                  style={styles.input}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Name"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="words"
                />

                <Text style={styles.fieldLabel}>Job title / role</Text>
                <TextInput
                  style={styles.input}
                  value={headline}
                  onChangeText={setHeadline}
                  placeholder={company ? 'e.g. Production company · Commercials' : 'e.g. Web Designer · Director · DoP'}
                  placeholderTextColor={color.textMuted}
                />
                <Text style={styles.inlineHint}>
                  {company
                    ? 'Short line under your company name on listings and your public page.'
                    : 'Shown under your name on your public profile.'}
                </Text>

                <Text style={styles.fieldLabel}>Location</Text>
                <LocationAutocompleteInput
                  value={location}
                  onChangeText={setLocation}
                  placeholder="e.g. Berlin, Germany"
                  inputStyle={styles.input}
                />

                <Text style={styles.fieldLabel}>Bio</Text>
                <TextInput
                  style={[styles.input, styles.bioInput]}
                  value={bio}
                  onChangeText={setBio}
                  placeholder={
                    company
                      ? 'About your company — visible on your public profile.'
                      : '2–4 sentences about your work and style …'
                  }
                  placeholderTextColor={color.textMuted}
                  multiline
                  textAlignVertical="top"
                />

                {company ? (
                  <>
                    <Text style={styles.cardTitle}>Website and socials</Text>
                    <Text style={styles.fieldLabel}>Website</Text>
                    <TextInput
                      style={styles.input}
                      value={portfolioWebsite}
                      onChangeText={setPortfolioWebsite}
                      placeholder="https://yourcompany.com"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Text style={styles.fieldLabel}>Instagram</Text>
                    <TextInput
                      style={styles.input}
                      value={portfolioInstagram}
                      onChangeText={setPortfolioInstagram}
                      placeholder="@handle or full URL"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                    />
                    <Text style={styles.fieldLabel}>LinkedIn</Text>
                    <TextInput
                      style={styles.input}
                      value={portfolioLinkedin}
                      onChangeText={setPortfolioLinkedin}
                      placeholder="linkedin.com/company/… or full URL"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                    />
                    <Text style={styles.fieldLabel}>Vimeo</Text>
                    <TextInput
                      style={styles.input}
                      value={portfolioVimeo}
                      onChangeText={setPortfolioVimeo}
                      placeholder="vimeo.com/…"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                    />
                    <Text style={styles.fieldLabel}>Behance</Text>
                    <TextInput
                      style={styles.input}
                      value={portfolioBehance}
                      onChangeText={setPortfolioBehance}
                      placeholder="behance.net/…"
                      placeholderTextColor={color.textMuted}
                      autoCapitalize="none"
                    />
                    <Text style={styles.inlineHint}>
                      These appear on your public company profile under Website and Socials.
                    </Text>
                  </>
                ) : null}
              </View>

              {freelancer && (
                <>
                  <View style={styles.sectionCard}>
                    <Text style={styles.cardTitle}>Skills</Text>
                    <Text style={styles.cardSubtitle}>For job matching and your public profile.</Text>
                    <View style={styles.chipGrid}>
                      {SKILL_PRESETS.map((s) => (
                        <Chip key={s} label={s} selected={skillsList.includes(s)} onPress={() => toggleSkill(s)} />
                      ))}
                    </View>
                    <View style={styles.addRow}>
                      <TextInput
                        style={[styles.input, styles.addInput]}
                        value={customSkill}
                        onChangeText={setCustomSkill}
                        placeholder="Add a custom skill…"
                        placeholderTextColor={color.textMuted}
                        onSubmitEditing={addCustomSkill}
                      />
                      <TouchableOpacity style={styles.addBtn} onPress={addCustomSkill} accessibilityLabel="Add skill">
                        <Plus size={22} color={color.onAccent} strokeWidth={ICON_STROKE} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={styles.sectionCard}>
                    <Text style={styles.cardTitle}>Equipment &amp; credentials</Text>
                    <Text style={styles.cardSubtitle}>Licenses, gear, certifications — visible like skills.</Text>
                    <Text style={styles.presetLabel}>Quick picks</Text>
                    <View style={styles.chipGrid}>
                      {EQUIPMENT_PRESETS.map((s) => (
                        <Chip
                          key={s}
                          label={s}
                          selected={equipmentList.includes(s)}
                          onPress={() => toggleEquipment(s)}
                        />
                      ))}
                    </View>
                    <View style={styles.addRow}>
                      <TextInput
                        style={[styles.input, styles.addInput]}
                        value={customEquip}
                        onChangeText={setCustomEquip}
                        placeholder="Add custom (e.g. lens kit)…"
                        placeholderTextColor={color.textMuted}
                        onSubmitEditing={addCustomEquip}
                      />
                      <TouchableOpacity style={styles.addBtn} onPress={addCustomEquip} accessibilityLabel="Add item">
                        <Plus size={22} color={color.onAccent} strokeWidth={ICON_STROKE} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </>
              )}

              <TouchableOpacity
                style={[styles.primaryBtn, savingProfile && styles.btnDisabled]}
                onPress={saveProfile}
                disabled={savingProfile}
              >
                {savingProfile ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.primaryBtnText}>Save profile</Text>
                )}
              </TouchableOpacity>

              {billingReadinessPct !== null ? (
                <View style={styles.billingReadinessCard}>
                  <View style={styles.profileStrengthTop}>
                    <Text style={styles.profileStrengthTitle}>Billing &amp; invoices</Text>
                    <Text
                      style={[
                        styles.profileStrengthPct,
                        billingReadinessPct >= 100 && styles.profileStrengthPctDone,
                      ]}
                    >
                      {billingReadinessPct}%
                    </Text>
                  </View>
                  <View style={styles.profileStrengthTrack}>
                    <View style={[styles.billingReadinessFill, { width: `${billingReadinessPct}%` }]} />
                  </View>
                  <Text style={styles.billingReadinessPrivacy}>
                    For PDF invoices and payouts — not shown on your public profile. Complete details under Invoice
                    &amp; bank / Billing.
                  </Text>
                </View>
              ) : null}
            </>
          )}

          {activeMenu === 'portfolio' && (
            <>
              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>{company ? 'Links' : 'Social & portfolio links'}</Text>
                <Text style={styles.cardSubtitle}>
                  {company
                    ? 'Website and social profiles on your public company profile.'
                    : 'Shown as icons on your public profile.'}
                </Text>

                <Text style={styles.fieldLabel}>Website</Text>
                <TextInput
                  style={styles.input}
                  value={portfolioWebsite}
                  onChangeText={setPortfolioWebsite}
                  placeholder={company ? 'https://yourcompany.com' : 'https://yoursite.com'}
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                />

                <Text style={styles.fieldLabel}>Instagram</Text>
                <TextInput
                  style={styles.input}
                  value={portfolioInstagram}
                  onChangeText={setPortfolioInstagram}
                  placeholder="@handle or full URL"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                />

                <Text style={styles.fieldLabel}>LinkedIn</Text>
                <TextInput
                  style={styles.input}
                  value={portfolioLinkedin}
                  onChangeText={setPortfolioLinkedin}
                  placeholder={company ? 'linkedin.com/company/… or full URL' : 'linkedin.com/in/… or handle'}
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                />

                <Text style={styles.fieldLabel}>Vimeo</Text>
                <TextInput
                  style={styles.input}
                  value={portfolioVimeo}
                  onChangeText={setPortfolioVimeo}
                  placeholder="vimeo.com/…"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                />

                <Text style={styles.fieldLabel}>Behance</Text>
                <TextInput
                  style={styles.input}
                  value={portfolioBehance}
                  onChangeText={setPortfolioBehance}
                  placeholder="behance.net/…"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                />
              </View>

              {!company ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.cardTitle}>Portfolio projects</Text>
                  <Text style={styles.cardSubtitle}>Highlights on your profile. YouTube and Vimeo links play in CREA.</Text>

                  {portfolioProjects.map((p, i) => (
                    <View key={`${p.title}-${i}`} style={styles.projectRow}>
                      <View style={styles.projectRowBody}>
                        <Text style={styles.projectTitle}>{p.title}</Text>
                        {p.client ? <Text style={styles.projectMeta}>{p.client}</Text> : null}
                        {p.link ? <Text style={styles.projectLink} numberOfLines={1}>{p.link}</Text> : null}
                      </View>
                      <TouchableOpacity onPress={() => removePortfolioProject(i)} hitSlop={10}>
                        <Trash2 size={20} color={color.warn} strokeWidth={ICON_STROKE} />
                      </TouchableOpacity>
                    </View>
                  ))}

                  <Text style={styles.presetLabel}>Add project</Text>
                  <TextInput
                    style={styles.input}
                    value={projTitle}
                    onChangeText={setProjTitle}
                    placeholder="Project title"
                    placeholderTextColor={color.textMuted}
                  />
                  <TextInput
                    style={[styles.input, styles.inputSpaced]}
                    value={projClient}
                    onChangeText={setProjClient}
                    placeholder="Client"
                    placeholderTextColor={color.textMuted}
                  />
                  <TextInput
                    style={[styles.input, styles.inputSpaced]}
                    value={projLink}
                    onChangeText={setProjLink}
                    placeholder="Link (Vimeo, YouTube, website …)"
                    placeholderTextColor={color.textMuted}
                    autoCapitalize="none"
                  />
                  <TouchableOpacity style={[styles.primaryBtn, styles.addProjectBtn]} onPress={addPortfolioProject}>
                    <Text style={styles.primaryBtnText}>Add project</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.primaryBtn, savingPortfolio && styles.btnDisabled]}
                onPress={savePortfolio}
                disabled={savingPortfolio}
              >
                {savingPortfolio ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.primaryBtnText}>Save changes</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {activeMenu === 'rates' &&
            (freelancer ? (
              <>
                <View style={styles.sectionCard}>
                  <Text style={styles.cardTitle}>Rates &amp; services</Text>
                  <Text style={styles.cardSubtitle}>
                    Default numbers for quotes; you can still negotiate per job.
                  </Text>
                  <Text style={styles.fieldLabel}>Day rate</Text>
                  <TextInput
                    style={styles.input}
                    value={dayRate}
                    onChangeText={setDayRate}
                    placeholder="e.g. 850"
                    placeholderTextColor={color.textMuted}
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.fieldLabel}>Half-day rate (optional)</Text>
                  <TextInput
                    style={styles.input}
                    value={halfDayRate}
                    onChangeText={setHalfDayRate}
                    placeholder="e.g. 500"
                    placeholderTextColor={color.textMuted}
                    keyboardType="decimal-pad"
                  />
                  <Text style={styles.fieldLabel}>Currency</Text>
                  <TextInput
                    style={styles.input}
                    value={ratesCurrency}
                    onChangeText={setRatesCurrency}
                    placeholder="EUR"
                    placeholderTextColor={color.textMuted}
                    autoCapitalize="characters"
                  />
                  <Text style={styles.fieldLabel}>Packages &amp; notes</Text>
                  <TextInput
                    style={[styles.input, styles.bioInput]}
                    value={ratesNotes}
                    onChangeText={setRatesNotes}
                    placeholder="e.g. Travel billed separately, buyout for 12 months web…"
                    placeholderTextColor={color.textMuted}
                    multiline
                    textAlignVertical="top"
                  />
                </View>
                <TouchableOpacity
                  style={[styles.primaryBtn, savingRates && styles.btnDisabled]}
                  onPress={saveRates}
                  disabled={savingRates}
                >
                  {savingRates ? (
                    <ActivityIndicator color={color.onAccent} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Save rates</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              placeholder(
                'Rates & services',
                'Freelancers set day rates here. Companies manage job budgets when posting roles.'
              )
            ))}

          {activeMenu === 'billing' && freelancer && (
            <>
              <View style={styles.infoBanner}>
                <FileText size={20} color={color.text} strokeWidth={ICON_STROKE} />
                <Text style={styles.infoBannerText}>
                  For the invoice editor: saved details are prefilled when you create an invoice (you can still edit
                  each invoice).
                </Text>
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Stripe payouts</Text>
                <Text style={styles.cardSubtitle}>
                  Connect your bank through Stripe for card payouts when clients pay on the web. Your IBAN below is
                  still used for manual transfers and PDF invoices.
                </Text>
                {connectStatusLoading ? (
                  <ActivityIndicator color={color.accent} style={styles.connectSpinner} />
                ) : (
                  <>
                    {connectStatusError ? (
                      <Text style={styles.connectWarningText}>{connectStatusError}</Text>
                    ) : null}
                    {connectStatus?.connected ? (
                      <Text style={styles.connectLinkedLine}>Stripe payout account is linked.</Text>
                    ) : null}
                    {connectStatus ? (
                      <Text style={styles.connectStatusSummary}>
                        Details:{' '}
                        <Text style={connectStatus.detailsSubmitted ? styles.connectOk : styles.connectPending}>
                          {connectStatus.detailsSubmitted ? 'Submitted' : 'Not yet'}
                        </Text>
                        {'  ·  '}
                        Charges:{' '}
                        <Text style={connectStatus.chargesEnabled ? styles.connectOk : styles.connectPending}>
                          {connectStatus.chargesEnabled ? 'Enabled' : 'Pending'}
                        </Text>
                        {'  ·  '}
                        Payouts:{' '}
                        <Text style={connectStatus.payoutsEnabled ? styles.connectOk : styles.connectPending}>
                          {connectStatus.payoutsEnabled ? 'Enabled' : 'Pending'}
                        </Text>
                      </Text>
                    ) : null}
                  </>
                )}
                <TouchableOpacity
                  style={[styles.secondaryBtn, (connectBusy || connectStatusLoading) && styles.btnDisabled]}
                  disabled={connectBusy || connectStatusLoading}
                  activeOpacity={0.8}
                  onPress={() =>
                    void (async () => {
                      setConnectBusy(true)
                      await openFreelancerStripeConnectOnboarding()
                      setConnectBusy(false)
                      void loadStripeConnectStatus()
                    })()
                  }
                >
                  {connectBusy ? (
                    <ActivityIndicator color={color.accent} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>
                      {connectStatus?.connected ? 'Update payout details in Stripe' : 'Set up Stripe payouts'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Bank &amp; PayPal</Text>
                <Text style={styles.cardSubtitle}>Bank details for transfers — shown on the PDF invoice.</Text>
                <Text style={styles.fieldLabel}>Account holder</Text>
                <TextInput
                  style={styles.input}
                  value={bankHolder}
                  onChangeText={setBankHolder}
                  placeholder="Name"
                  placeholderTextColor={color.textMuted}
                />
                <Text style={styles.fieldLabel}>IBAN</Text>
                <TextInput
                  style={styles.input}
                  value={bankIban}
                  onChangeText={setBankIban}
                  placeholder="DE89 …"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="characters"
                />
                <Text style={styles.fieldLabel}>BIC / SWIFT (optional)</Text>
                <TextInput
                  style={styles.input}
                  value={bankBic}
                  onChangeText={setBankBic}
                  placeholder="COBADEFFXXX"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="characters"
                />
                <Text style={styles.fieldLabel}>PayPal (optional)</Text>
                <TextInput
                  style={styles.input}
                  value={paypalEmail}
                  onChangeText={setPaypalEmail}
                  placeholder="you@paypal.com"
                  placeholderTextColor={color.textMuted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="default"
                  textContentType="emailAddress"
                  autoComplete="email"
                />
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Invoice address &amp; tax</Text>
                <Text style={styles.cardSubtitle}>
                  Pro unlocks invoicing and full tax fields. Free users can set up bank details for future use.
                </Text>
                <Text style={styles.fieldLabel}>Invoice address</Text>
                <TextInput
                  style={[styles.input, styles.bioInput]}
                  value={invoiceAddress}
                  onChangeText={setInvoiceAddress}
                  placeholder="Name, street, postal code, city, country"
                  placeholderTextColor={color.textMuted}
                  multiline
                  textAlignVertical="top"
                />
                <Text style={styles.fieldLabel}>Tax number (optional)</Text>
                <TextInput
                  style={styles.input}
                  value={taxNumber}
                  onChangeText={setTaxNumber}
                  placeholder="e.g. 12/123/12345"
                  placeholderTextColor={color.textMuted}
                />
                <Text style={styles.inlineHint}>Local tax number (e.g. Germany) — not the VAT ID.</Text>
                <View style={styles.notifyBlock}>
                  <View style={styles.notifyBlockText}>
                    <Text style={styles.notifyBlockTitle}>VAT registered</Text>
                    <Text style={styles.notifyBlockSub}>You charge VAT on invoices.</Text>
                  </View>
                  <Switch
                    value={vatRegistered}
                    onValueChange={setVatRegistered}
                    trackColor={{ false: color.line, true: color.good }}
                    thumbColor={vatRegistered ? color.text : color.textMuted}
                  />
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, savingInvoice && styles.btnDisabled]}
                onPress={saveInvoiceBank}
                disabled={savingInvoice}
              >
                {savingInvoice ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.primaryBtnText}>Save changes</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.linkToInvoices}
                onPress={() => router.navigate('/(tabs)/invoices')}
                activeOpacity={0.7}
              >
                <Text style={styles.linkToInvoicesText}>My invoices</Text>
                <ChevronRight size={18} color={color.text} strokeWidth={ICON_STROKE} />
              </TouchableOpacity>
            </>
          )}

          {activeMenu === 'billing' && !freelancer && (
            <View style={styles.sectionCard}>
              <Text style={styles.cardTitle}>Invoice &amp; bank</Text>
              <Text style={styles.cardSubtitle}>
                Bank details are for freelancer invoices. As a company, open Finance.
              </Text>
              <Text style={styles.fieldLabel}>Account holder</Text>
              <TextInput
                style={styles.input}
                value={bankHolder}
                onChangeText={setBankHolder}
                placeholder="Company name or account holder"
                placeholderTextColor={color.textMuted}
              />
              <Text style={styles.fieldLabel}>IBAN</Text>
              <TextInput
                style={styles.input}
                value={bankIban}
                onChangeText={setBankIban}
                placeholder="DE89 …"
                placeholderTextColor={color.textMuted}
                autoCapitalize="characters"
              />
              <Text style={styles.fieldLabel}>BIC / SWIFT (optional)</Text>
              <TextInput
                style={styles.input}
                value={bankBic}
                onChangeText={setBankBic}
                placeholder="COBADEFFXXX"
                placeholderTextColor={color.textMuted}
                autoCapitalize="characters"
              />
              <Text style={styles.fieldLabel}>PayPal (optional)</Text>
              <TextInput
                style={styles.input}
                value={paypalEmail}
                onChangeText={setPaypalEmail}
                placeholder="billing@company.com"
                placeholderTextColor={color.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="default"
                textContentType="emailAddress"
                autoComplete="email"
              />
              <TouchableOpacity
                style={[styles.secondaryBtn, savingInvoice && styles.btnDisabled]}
                onPress={saveInvoiceBank}
                disabled={savingInvoice}
              >
                {savingInvoice ? (
                  <ActivityIndicator color={color.accent} />
                ) : (
                  <Text style={styles.secondaryBtnText}>Save bank details</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.navigate('/(tabs)/invoices')}>
                <Text style={styles.secondaryBtnText}>Open invoices (annual budget)</Text>
              </TouchableOpacity>
            </View>
          )}

          {activeMenu === 'plan' ? (
            Platform.OS === 'ios' ? (
              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Plan</Text>
                <Text style={styles.cardSubtitle}>
                  {PLATFORM_TRIAL_DAYS}-day Pro trial, then Free or subscribe to Pro via Apple In-App Purchase (same as
                  creaservices.de).
                </Text>

                <CurrentPlanSummary
                  company={company}
                  freelancerPlan={iosDisplayFreelancerPlan}
                  companyPlan={iosDisplayCompanyPlan}
                />

                {!ceo && !iosStoreSubscribed && !isStaffUnlimitedPro(authUserId) ? (
                  <PlatformTrialBar
                    trialEndsAt={trialEndsAt}
                    accountCreatedAt={accountCreatedAt}
                    embedded
                    style={styles.trialBarEmbedded}
                  />
                ) : null}

                {company ? (
                  <>
                    <PlanRow
                      title="Pro"
                      price={iosStorePriceLine}
                      desc={companyStripePlanDescription('pro')}
                      cta={iosDisplayCompanyPlan === 'pro' ? 'Your plan' : 'View in App Store'}
                      current={iosDisplayCompanyPlan === 'pro'}
                      disabled={iosDisplayCompanyPlan === 'pro'}
                      onPress={() => router.push('/paywall')}
                    />
                    <CompanySeatWebPanel />
                  </>
                ) : (
                  <>
                    <PlanRow
                      title="Free"
                      price={formatCatalogPrice(0)}
                      desc={freelancerPlanDescription('free')}
                      cta={!isFreelancerPro(iosDisplayFreelancerPlan) ? 'Your plan' : 'Included'}
                      current={!isFreelancerPro(iosDisplayFreelancerPlan)}
                      disabled={!isFreelancerPro(iosDisplayFreelancerPlan)}
                      onPress={() => {}}
                    />
                    <PlanRow
                      title="Pro"
                      price={iosStorePriceLine}
                      desc={freelancerPlanDescription('pro')}
                      cta={isFreelancerPro(iosDisplayFreelancerPlan) ? 'Your plan' : 'View in App Store'}
                      current={isFreelancerPro(iosDisplayFreelancerPlan)}
                      disabled={isFreelancerPro(iosDisplayFreelancerPlan)}
                      onPress={() => router.push('/paywall')}
                    />
                  </>
                )}

                {iosStorePriceHint ? (
                  <Text style={[styles.stripeFoot, styles.planIosPriceHint]}>{iosStorePriceHint}</Text>
                ) : null}

                <View style={styles.planIosFooter}>
                  <Text style={[styles.stripeFoot, styles.planIosStripeFoot]}>
                    Subscriptions are managed through your Apple Account in Settings → Apple ID → Subscriptions.
                  </Text>

                  <View style={styles.planIosLegalLinks}>
                    <SubscriptionLegalLinks variant="dark" />
                  </View>

                  {!ceo && !iosStoreSubscribed ? (
                    <TouchableOpacity
                      style={[styles.primaryBtn, styles.planIosFooterBtn, styles.planIosFooterBtnLast]}
                      onPress={() => router.push('/paywall')}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.primaryBtnText}>Subscribe in app</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ) : (
            <>
              {!ceo && !stripeCustomerId && !isStaffUnlimitedPro(authUserId) ? (
                <PlatformTrialBar
                  trialEndsAt={trialEndsAt}
                  accountCreatedAt={accountCreatedAt}
                  embedded
                  style={styles.trialBarEmbedded}
                />
              ) : null}

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Plan &amp; billing</Text>
                <Text style={styles.cardSubtitle}>
                  {PLATFORM_TRIAL_DAYS}-day Pro trial, then Free or subscribe to Pro — same plans as creaservices.de (Stripe
                  in browser or on the website).
                </Text>

                <CurrentPlanSummary
                  company={company}
                  freelancerPlan={normalizedFreelancerPlan}
                  companyPlan={normalizedCompanyPlan}
                />

                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => Linking.openURL('https://creaservices.de/pricing').catch(() => {})}
                >
                  <Text style={styles.secondaryBtnText}>View comparison on web</Text>
                </TouchableOpacity>

                {!ceo ? (
                  <View style={styles.inAppPayBlock}>
                    <Text style={styles.inAppPayTitle}>Subscribe from the app</Text>
                    <Text style={styles.inAppPaySub}>
                      Secure Stripe Checkout in the browser — Apple Pay and cards when supported.
                    </Text>
                    {stripeCustomerId ? (
                      <TouchableOpacity
                        style={[styles.secondaryBtn, stripeCheckoutBusy && styles.btnDisabled]}
                        disabled={stripeCheckoutBusy}
                        onPress={() => void openStripeCustomerPortal()}
                      >
                        <Text style={styles.secondaryBtnText}>
                          {stripeCheckoutBusy ? 'Opening…' : 'Manage subscription & billing'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}

                {company ? (
                  <>
                    <PlanRow
                      title="Pro"
                      price={`${companyPlanPriceLinePerMonth()} · ${companyPlanPriceLinePerYear()}`}
                      desc={`${companyStripePlanDescription('pro')} ${companySeatAddonPriceLine()}.`}
                      cta={
                        normalizedCompanyPlan === 'pro'
                          ? 'Active'
                          : switchingTrialPlan || stripeCheckoutBusy
                            ? 'Please wait…'
                            : inPlatformTrial && !stripeCustomerId
                              ? 'Preview in trial'
                              : 'Subscribe'
                      }
                      current={normalizedCompanyPlan === 'pro'}
                      disabled={normalizedCompanyPlan === 'pro' || switchingTrialPlan || stripeCheckoutBusy}
                      onPress={() =>
                        void (inPlatformTrial && !stripeCustomerId
                          ? switchTrialTier('pro')
                          : startCompanyPaidCheckout())
                      }
                    />
                    <CompanySeatWebPanel />
                  </>
                ) : (
                  <>
                    <PlanRow
                      title="Free"
                      price="€0"
                      desc={freelancerPlanDescription('free')}
                      cta={
                        !isFreelancerPro(normalizedFreelancerPlan)
                          ? 'Active'
                          : switchingTrialPlan || stripeCheckoutBusy
                            ? 'Please wait…'
                            : inPlatformTrial
                              ? 'Preview in trial'
                              : 'Downgrade on web'
                      }
                      current={!isFreelancerPro(normalizedFreelancerPlan)}
                      disabled={
                        !isFreelancerPro(normalizedFreelancerPlan) ||
                        switchingTrialPlan ||
                        stripeCheckoutBusy ||
                        (!inPlatformTrial && isFreelancerPro(normalizedFreelancerPlan))
                      }
                      onPress={() => {
                        if (inPlatformTrial && isFreelancerPro(normalizedFreelancerPlan)) {
                          void switchTrialTier('free')
                          return
                        }
                        Linking.openURL('https://creaservices.de/settings/freelancer?tab=plan').catch(() => {})
                      }}
                    />
                    <PlanRow
                      title="Pro"
                      price={`${freelancerProPriceLineMonthly()} · ${freelancerProPriceLineYearly()}`}
                      desc={freelancerPlanDescription('pro')}
                      cta={
                        isFreelancerPro(normalizedFreelancerPlan)
                          ? 'Active'
                          : switchingTrialPlan || stripeCheckoutBusy
                            ? 'Please wait…'
                            : inPlatformTrial && !stripeCustomerId
                              ? 'Preview in trial'
                              : 'Subscribe'
                      }
                      current={isFreelancerPro(normalizedFreelancerPlan)}
                      disabled={isFreelancerPro(normalizedFreelancerPlan) || switchingTrialPlan || stripeCheckoutBusy}
                      onPress={() =>
                        void (inPlatformTrial && !stripeCustomerId
                          ? switchTrialTier('pro')
                          : startFreelancerPaidCheckout())
                      }
                    />
                  </>
                )}

                <Text style={styles.stripeFoot}>
                  With an active subscription, change plans or payment details under Plan &amp; billing on creaservices.de.
                </Text>
              </View>
            </>
            )
          ) : null}

          {activeMenu === 'notifications' && (
            <>
              {Platform.OS !== 'web' ? (
                <View style={styles.sectionCard}>
                  <Text style={styles.cardTitle}>Push notifications</Text>
                  <Text style={styles.cardSubtitle}>
                    You can get alerts when CREA is in the background or fully closed (standard iOS/Android push). Allow
                    notifications when prompted, tap Register this device, choose categories below, then Save.
                  </Text>
                  {!Device.isDevice ? (
                    <Text style={styles.inlineHint}>Simulators don’t receive push tokens — use a physical device.</Text>
                  ) : null}
                  {pushRegistered ? (
                    <>
                      <Text style={styles.pushStatusOn}>This device is registered.</Text>
                      <TouchableOpacity
                        style={[styles.secondaryBtn, styles.pushUnregisterBtn]}
                        onPress={disablePushOnDevice}
                        activeOpacity={0.75}
                      >
                        <Text style={styles.secondaryBtnText}>Turn off push on this device</Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <TouchableOpacity
                      style={[styles.primaryBtn, (registeringPush || !Device.isDevice) && styles.btnDisabled]}
                      onPress={enablePushOnDevice}
                      disabled={registeringPush || !Device.isDevice}
                      activeOpacity={0.85}
                    >
                      {registeringPush ? (
                        <ActivityIndicator color={color.onAccent} />
                      ) : (
                        <Text style={styles.primaryBtnText}>Register this device</Text>
                      )}
                    </TouchableOpacity>
                  )}

                  {pushRegistered ? (
                    <>
                      <Text style={[styles.cardSubtitle, styles.pushTypesTitle]}>Which pushes we may send</Text>
                      {freelancer && !ceo ? (
                        <>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Job matches</Text>
                              <Text style={styles.notifyBlockSub}>New roles that fit your profile.</Text>
                            </View>
                            <Switch
                              value={notif.pushJobMatch}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushJobMatch: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushJobMatch ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Messages</Text>
                              <Text style={styles.notifyBlockSub}>When a company messages you.</Text>
                            </View>
                            <Switch
                              value={notif.pushMessage}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushMessage: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushMessage ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Invoice paid</Text>
                              <Text style={styles.notifyBlockSub}>When a client marks your invoice as paid.</Text>
                            </View>
                            <Switch
                              value={notif.pushInvoicePaid}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushInvoicePaid: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushInvoicePaid ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Client confirmed receipt</Text>
                              <Text style={styles.notifyBlockSub}>
                                When a client acknowledges your invoice before paying on the website.
                              </Text>
                            </View>
                            <Switch
                              value={notif.pushInvoiceReceiptConfirmed}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushInvoiceReceiptConfirmed: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushInvoiceReceiptConfirmed ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Profile reminders</Text>
                              <Text style={styles.notifyBlockSub}>
                                If your profile is still incomplete after a few days, we send one gentle nudge.
                              </Text>
                            </View>
                            <Switch
                              value={notif.pushProfileCompletion}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushProfileCompletion: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushProfileCompletion ? color.text : color.textMuted}
                            />
                          </View>
                        </>
                      ) : null}
                      {company ? (
                        <>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>New applications</Text>
                              <Text style={styles.notifyBlockSub}>Someone applies to one of your jobs.</Text>
                            </View>
                            <Switch
                              value={notif.pushNewApplication}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushNewApplication: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushNewApplication ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Messages</Text>
                              <Text style={styles.notifyBlockSub}>When a freelancer messages you.</Text>
                            </View>
                            <Switch
                              value={notif.pushMessage}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushMessage: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushMessage ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Incoming invoices</Text>
                              <Text style={styles.notifyBlockSub}>When a freelancer sends or updates an invoice.</Text>
                            </View>
                            <Switch
                              value={notif.pushInvoiceReceived}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushInvoiceReceived: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushInvoiceReceived ? color.text : color.textMuted}
                            />
                          </View>
                          <View style={styles.notifyBlock}>
                            <View style={styles.notifyBlockText}>
                              <Text style={styles.notifyBlockTitle}>Profile reminders</Text>
                              <Text style={styles.notifyBlockSub}>
                                If your company profile is still incomplete after a few days, we send one gentle nudge.
                              </Text>
                            </View>
                            <Switch
                              value={notif.pushProfileCompletion}
                              onValueChange={(v) => setNotif((n) => ({ ...n, pushProfileCompletion: v }))}
                              trackColor={{ false: color.line, true: color.good }}
                              thumbColor={notif.pushProfileCompletion ? color.text : color.textMuted}
                            />
                          </View>
                        </>
                      ) : null}
                      {ceo ? (
                        <View style={styles.notifyBlock}>
                          <View style={styles.notifyBlockText}>
                            <Text style={styles.notifyBlockTitle}>Messages</Text>
                            <Text style={styles.notifyBlockSub}>Direct messages and platform mentions.</Text>
                          </View>
                          <Switch
                            value={notif.pushMessage}
                            onValueChange={(v) => setNotif((n) => ({ ...n, pushMessage: v }))}
                            trackColor={{ false: color.line, true: color.good }}
                            thumbColor={notif.pushMessage ? color.text : color.textMuted}
                          />
                        </View>
                      ) : null}
                      <Text style={styles.inlineHint}>Tap “Save changes” below to sync push categories.</Text>
                    </>
                  ) : null}
                </View>
              ) : (
                <View style={styles.sectionCard}>
                  <Text style={styles.cardTitle}>Push notifications</Text>
                  <Text style={styles.cardSubtitle}>Available in the iOS and Android app — not in the browser build.</Text>
                </View>
              )}

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Email notifications</Text>
                <Text style={styles.cardSubtitle}>We’ll email you when …</Text>

                {freelancer && !ceo ? (
                  <>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>New job match</Text>
                        <Text style={styles.notifyBlockSub}>A job matches your skills and location.</Text>
                      </View>
                      <Switch
                        value={notif.emailJobMatch}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailJobMatch: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailJobMatch ? color.text : color.textMuted}
                      />
                    </View>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>New message</Text>
                        <Text style={styles.notifyBlockSub}>When a company messages you.</Text>
                      </View>
                      <Switch
                        value={notif.emailMessage}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailMessage: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailMessage ? color.text : color.textMuted}
                      />
                    </View>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>Invoice paid</Text>
                        <Text style={styles.notifyBlockSub}>A client marks your invoice as paid.</Text>
                      </View>
                      <Switch
                        value={notif.emailInvoicePaid}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailInvoicePaid: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailInvoicePaid ? color.text : color.textMuted}
                      />
                    </View>
                  </>
                ) : null}

                {company ? (
                  <>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>New applications</Text>
                        <Text style={styles.notifyBlockSub}>Someone applies to one of your jobs.</Text>
                      </View>
                      <Switch
                        value={notif.emailNewApplication}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailNewApplication: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailNewApplication ? color.text : color.textMuted}
                      />
                    </View>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>New message</Text>
                        <Text style={styles.notifyBlockSub}>When a freelancer messages you.</Text>
                      </View>
                      <Switch
                        value={notif.emailMessage}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailMessage: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailMessage ? color.text : color.textMuted}
                      />
                    </View>
                    <View style={styles.notifyBlock}>
                      <View style={styles.notifyBlockText}>
                        <Text style={styles.notifyBlockTitle}>Incoming invoices</Text>
                        <Text style={styles.notifyBlockSub}>When a freelancer sends or updates an invoice to you.</Text>
                      </View>
                      <Switch
                        value={notif.emailInvoiceReceived}
                        onValueChange={(v) => setNotif((n) => ({ ...n, emailInvoiceReceived: v }))}
                        trackColor={{ false: color.line, true: color.good }}
                        thumbColor={notif.emailInvoiceReceived ? color.text : color.textMuted}
                      />
                    </View>
                  </>
                ) : null}

                {ceo ? (
                  <View style={styles.notifyBlock}>
                    <View style={styles.notifyBlockText}>
                      <Text style={styles.notifyBlockTitle}>New message</Text>
                      <Text style={styles.notifyBlockSub}>Direct messages and important platform notices.</Text>
                    </View>
                    <Switch
                      value={notif.emailMessage}
                      onValueChange={(v) => setNotif((n) => ({ ...n, emailMessage: v }))}
                      trackColor={{ false: color.line, true: color.good }}
                      thumbColor={notif.emailMessage ? color.text : color.textMuted}
                    />
                  </View>
                ) : null}
              </View>

              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Digest</Text>
                <Text style={styles.cardSubtitle}>Summary by email.</Text>
                <View style={styles.segmentRow}>
                  {(['none', 'daily', 'weekly'] as const).map((d) => (
                    <TouchableOpacity
                      key={d}
                      onPress={() => setDigest(d)}
                      style={[styles.segmentBtn, notif.digest === d && styles.segmentBtnActive]}
                    >
                      <Text style={[styles.segmentBtnText, notif.digest === d && styles.segmentBtnTextActive]}>
                        {d === 'none' ? 'None' : d === 'daily' ? 'Daily' : 'Weekly'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, savingNotif && styles.btnDisabled]}
                onPress={saveNotificationSettings}
                disabled={savingNotif}
              >
                {savingNotif ? (
                  <ActivityIndicator color={color.onAccent} />
                ) : (
                  <Text style={styles.primaryBtnText}>Save changes</Text>
                )}
              </TouchableOpacity>
            </>
          )}

          {activeMenu === 'account' && (
            <>
              <View style={styles.sectionCard}>
                <Text style={styles.cardTitle}>Account</Text>
                <Text style={styles.cardSubtitle}>Email and security.</Text>
                <Text style={styles.fieldLabel}>Email</Text>
                <Text style={styles.readOnly}>{email || '—'}</Text>
                <Text style={styles.inlineHint}>Tied to your login — can’t be changed here.</Text>

                <Text style={styles.fieldLabel}>New password</Text>
                <PasswordField
                  style={styles.input}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  placeholder="New password"
                  placeholderTextColor={color.textMuted}
                  textContentType="newPassword"
                  autoComplete="password-new"
                />
                <PasswordField
                  containerStyle={styles.inputSpaced}
                  style={styles.input}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Confirm password"
                  placeholderTextColor={color.textMuted}
                  textContentType="newPassword"
                  autoComplete="password-new"
                />
                <TouchableOpacity
                  style={[styles.secondaryBtn, savingPassword && styles.btnDisabled]}
                  onPress={savePassword}
                  disabled={savingPassword || !newPassword}
                >
                  {savingPassword ? (
                    <ActivityIndicator color={color.accent} />
                  ) : (
                    <Text style={styles.secondaryBtnText}>Update password</Text>
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={styles.linkRow} onPress={openHelp} activeOpacity={0.7}>
                <MessageCircle size={20} color={color.text} strokeWidth={ICON_STROKE} />
                <Text style={styles.linkRowLabel}>Contact support</Text>
                <ChevronRight size={18} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
              </TouchableOpacity>

              <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
                <Text style={styles.logoutText}>Sign out</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.deleteAccountBtn, deleteAccountBusy && styles.btnDisabled]}
                onPress={confirmDeleteAccount}
                disabled={deleteAccountBusy}
                activeOpacity={0.6}
              >
                {deleteAccountBusy ? (
                  <ActivityIndicator color={color.warn} size="small" />
                ) : (
                  <Text style={styles.deleteAccountText}>Delete account</Text>
                )}
              </TouchableOpacity>
            </>
          )}
          </KeyboardAwareScrollView>
      </View>

      <ShareSheetModal
        visible={shareProfileOpen}
        onClose={() => setShareProfileOpen(false)}
        sheetTitle="Share profile"
        shareMessage={profileCardMessage}
        shareUrl={profilePublicUrl}
        mailSubject={`Crea profile: ${editName.trim() || 'Freelancer'}`}
      />
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, backgroundColor: 'transparent', justifyContent: 'center', alignItems: 'center' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.screenX,
    paddingTop: space.screenTop,
    paddingBottom: space.group,
  },
  brand: typeScale.screenTitle,
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.group },
  headerShareBtn: {
    minWidth: size.touch,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  headerMsgDot: {
    position: 'absolute',
    top: space.gap,
    right: space.gap,
    width: space.gap,
    height: space.gap,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  roleBadge: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.pill,
    paddingHorizontal: space.group,
    minHeight: 34,
    justifyContent: 'center',
  },
  roleText: { ...typeScale.caption, color: color.text },
  menuScroll: { flexGrow: 0, height: 34, marginBottom: space.group },
  menuScrollContent: { paddingHorizontal: space.screenX, gap: space.gap },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    height: 34,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
  },
  menuItemActive: {
    backgroundColor: color.selectedFill,
  },
  menuLabel: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  menuLabelActive: { color: color.text },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: space.screenX, paddingBottom: space.section },
  errorBanner: {
    borderLeftWidth: 4,
    borderLeftColor: color.warn,
    paddingVertical: space.group,
    paddingHorizontal: space.rowY,
    marginBottom: space.section,
  },
  errorTitle: { ...typeScale.rowTitle, color: color.warn, marginBottom: space.gap },
  errorText: { ...typeScale.rowMeta, marginBottom: space.gap },
  errorHint: { ...typeScale.caption },
  errorMono: { ...typeScale.caption, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  retryBtn: {
    marginTop: space.group,
    alignSelf: 'flex-start',
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    justifyContent: 'center',
  },
  retryBtnText: { ...typeScale.button, color: color.onAccent },
  profileStrengthCard: { marginBottom: space.section },
  identityHead: { flexDirection: 'row', alignItems: 'center', gap: space.group, marginBottom: space.section },
  identityCopy: { flex: 1, minWidth: 0 },
  identityName: typeScale.subScreenTitle,
  identityMeta: { ...typeScale.caption, marginTop: space.gap },
  profileStrengthTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space.group,
  },
  profileStrengthTitle: typeScale.rowTitle,
  profileStrengthPct: { ...typeScale.rowTitle, fontVariant: ['tabular-nums'], color: color.textOnGlass },
  profileStrengthPctDone: { color: color.text },
  profileStrengthTrack: {
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    overflow: 'hidden',
  },
  profileStrengthFill: {
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.good,
  },
  profileStrengthHint: { ...typeScale.caption, marginTop: space.group },
  billingReadinessCard: { marginBottom: space.section },
  billingReadinessFill: {
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.good,
  },
  billingReadinessPrivacy: { ...typeScale.caption, marginTop: space.group },
  sectionCard: { marginBottom: space.section },
  cardTitle: { ...typeScale.label, marginTop: space.section, marginBottom: space.gap },
  cardSubtitle: { ...typeScale.caption, marginBottom: space.group },
  connectSpinner: { marginVertical: space.gap, alignSelf: 'flex-start' },
  connectErrorText: { ...typeScale.caption, color: color.warn, marginBottom: space.group },
  connectWarningText: { ...typeScale.caption, color: color.priorityMid, marginBottom: space.group },
  connectStatusSummary: { ...typeScale.caption, marginBottom: space.group },
  connectOk: { ...typeScale.rowMeta, color: color.good, fontWeight: '600' },
  connectPending: { ...typeScale.rowMeta, fontWeight: '600' },
  connectLinkedLine: { ...typeScale.rowMeta, color: color.good, fontWeight: '600', marginBottom: space.group },
  fieldLabel: { ...typeScale.label, marginTop: space.section, marginBottom: space.gap },
  input: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
    paddingVertical: space.rowY,
  },
  inputSpaced: { marginTop: space.group },
  bioInput: { minHeight: size.field * 2, paddingTop: space.rowY },
  inlineHint: { ...typeScale.caption, marginTop: space.gap },
  photoRow: { flexDirection: 'row', gap: space.group, alignItems: 'flex-start' },
  photoSquare: { width: 72, height: 72, borderRadius: radius.tile, backgroundColor: color.avatarFill },
  photoPlaceholder: {
    width: 72,
    height: 72,
    borderRadius: radius.tile,
    backgroundColor: color.avatarFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoLetter: { ...typeScale.rowTitle, color: color.text },
  photoMeta: { flex: 1, gap: space.gap },
  photoHint: { ...typeScale.caption, marginTop: space.group },
  photoUploadBtn: {
    marginTop: space.group,
    alignSelf: 'flex-start',
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
  },
  photoUploadBtnText: { ...typeScale.pillButton, color: color.text },
  urlToggle: { minHeight: size.touch, justifyContent: 'center', alignSelf: 'flex-start' },
  urlToggleText: { ...typeScale.rowTitle, color: color.text },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  chip: {
    minHeight: 34,
    paddingHorizontal: space.rowY,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: color.selectedFill },
  chipText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  chipTextSelected: { color: color.text },
  presetLabel: { ...typeScale.label, marginBottom: space.group },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.group, marginTop: space.group },
  addInput: { flex: 1 },
  addBtn: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.section,
  },
  secondaryBtn: {
    marginTop: space.group,
    borderRadius: radius.pill,
    minHeight: size.button,
    paddingHorizontal: space.rowY,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  planIosPricingHeading: { ...typeScale.label, marginTop: space.sectionBreak, marginBottom: space.group },
  secondaryBtnText: { ...typeScale.button, color: color.text, textAlign: 'center' },
  btnDisabled: { opacity: 0.55 },
  inAppPayBlock: { marginTop: space.section, gap: space.gap },
  inAppPayTitle: { ...typeScale.rowTitle, marginTop: space.gap },
  inAppPaySub: { ...typeScale.caption, marginBottom: space.gap },
  primaryBtnText: { ...typeScale.button, color: color.onAccent },
  placeholderBox: {
    marginTop: space.section,
    paddingVertical: space.sectionBreak,
    alignItems: 'center',
  },
  placeholderText: { ...typeScale.rowMeta, marginTop: space.group },
  notifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: size.touch,
  },
  notifyLabel: typeScale.rowTitle,
  readOnly: typeScale.rowTitle,
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.touch,
    paddingVertical: space.rowY,
    marginBottom: space.group,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    gap: space.group,
  },
  linkRowLabel: { ...typeScale.rowTitle, flex: 1 },
  logoutBtn: {
    alignSelf: 'stretch',
    marginTop: space.sectionBreak,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: { ...typeScale.rowTitle, color: color.warn },
  deleteAccountBtn: {
    alignSelf: 'stretch',
    marginTop: space.group,
    marginBottom: space.group,
    minHeight: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteAccountText: { ...typeScale.rowTitle, color: color.warn },
  trialBarEmbedded: { marginTop: space.group, marginBottom: space.gap },
  currentPlanBox: { marginBottom: space.section, gap: space.gap },
  currentPlanLabel: typeScale.label,
  currentPlanName: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  currentPlanDesc: typeScale.caption,
  stripeHint: { ...typeScale.caption, marginBottom: space.group },
  stripeFoot: { ...typeScale.caption, marginTop: space.section },
  seatWebPanel: { marginTop: space.section, gap: space.gap },
  seatWebTitle: typeScale.rowTitle,
  seatWebText: typeScale.caption,
  planIosFooter: { marginTop: space.group, gap: space.section, paddingBottom: space.gap },
  planIosPriceHint: { ...typeScale.caption, marginTop: space.gap, marginBottom: space.gap },
  planIosStripeFoot: { marginTop: 0, marginBottom: space.gap },
  planIosLegalLinks: { marginTop: space.gap, marginBottom: space.gap },
  planIosFooterBtn: { marginTop: 0, marginBottom: 0 },
  planIosFooterBtnLast: { marginBottom: space.gap },
  planRowCard: {
    paddingVertical: space.rowY,
    marginBottom: space.group,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  planRowCardCurrent: {},
  planRowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.group },
  planRowTitleCol: { flex: 1 },
  planRowTitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap, flexWrap: 'wrap' },
  planRowTitle: typeScale.rowTitle,
  currentTag: {
    backgroundColor: color.selectedFill,
    paddingHorizontal: space.gap,
    paddingVertical: space.gap / 2,
    borderRadius: radius.pill,
  },
  currentTagText: { ...typeScale.tag, color: color.text },
  planRowPrice: { ...typeScale.rowMeta, color: color.text, marginTop: space.gap, marginBottom: space.gap },
  planRowDesc: typeScale.caption,
  planRowCta: {
    borderRadius: radius.pill,
    minHeight: size.touch,
    paddingHorizontal: space.rowY,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  planRowCtaDisabled: { opacity: 0.45 },
  planRowCtaText: { ...typeScale.caption, color: color.text },
  planRowCtaTextDisabled: { color: color.textMuted },
  segmentRow: { flexDirection: 'row', gap: space.gap, marginTop: space.gap },
  segmentBtn: {
    flex: 1,
    minHeight: size.touch,
    borderRadius: radius.pill,
    backgroundColor: color.fieldFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: { backgroundColor: color.selectedFill },
  segmentBtnText: { ...typeScale.pillButton, fontWeight: '500', color: color.textOnGlass },
  segmentBtnTextActive: { color: color.text },
  pushStatusOn: { ...typeScale.rowMeta, color: color.good, marginBottom: space.group },
  pushUnregisterBtn: { marginTop: space.gap, marginBottom: space.group, alignSelf: 'stretch' },
  pushTypesTitle: { marginTop: space.gap, marginBottom: space.gap },
  notifyBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: size.touch,
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    gap: space.group,
  },
  notifyBlockText: { flex: 1 },
  notifyBlockTitle: typeScale.rowTitle,
  notifyBlockSub: typeScale.caption,
  infoBanner: {
    flexDirection: 'row',
    gap: space.group,
    marginBottom: space.section,
  },
  infoBannerText: { ...typeScale.caption, flex: 1 },
  premiumHint: { marginTop: space.group },
  premiumHintText: typeScale.caption,
  premiumHintLink: { color: color.text },
  linkToInvoices: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.gap,
    minHeight: size.touch,
    marginTop: space.group,
    marginBottom: space.section,
  },
  linkToInvoicesText: { ...typeScale.rowTitle, color: color.text },
  projectRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    gap: space.group,
  },
  projectRowBody: { flex: 1 },
  projectTitle: { ...typeScale.rowTitle, marginBottom: space.gap },
  projectMeta: typeScale.caption,
  projectLink: typeScale.caption,
  addProjectBtn: { marginTop: space.group },
})
