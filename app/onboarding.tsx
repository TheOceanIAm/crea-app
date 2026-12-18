import { useCallback, useEffect, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
  Image,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { KeyboardAwareScrollView } from '@/components/KeyboardAwareScrollView'
import { router } from 'expo-router'
import { Briefcase, Building2, Camera, ChevronLeft } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { ACCOUNT_ROLE_COPY } from '@/lib/accountRoleCopy'
import { profileNeedsOnboarding } from '@/lib/onboardingGate'
import { pickAndUploadAvatarOnly } from '@/lib/uploadProfileAvatar'
import { openPrivacy, openTerms } from '@/lib/creaLegal'
import { postTrialPlan } from '@/lib/trialPlanApi'
import { IOS_SUBSCRIPTION_PURCHASE_ON_WEB_ONLY, getLoggedOutEntryRoute } from '@/lib/iosAppStoreCompliance'
import {
  isMeaningfulProfileName,
  nameFromAuthMetadata,
  PROFILE_DISPLAY_NAME_MIN,
} from '@/lib/resolveProfileDisplayName'
import {
  freelancerPlanDescription,
  freelancerPlanLabel,
  companyStripePlanDescription,
  companyStripePlanLabel,
  type NormalizedFreelancerPlan,
} from '@/lib/billingDisplay'
import type { CompanySubscriptionPlanDb } from '@/lib/companyPlanFromSession'
import { PLATFORM_TRIAL_DAYS } from '@/lib/platformTrial'
import { mainTabHref, writeLastMainTab } from '@/lib/appEntryRoute'
import { writeBootstrapHints } from '@/lib/bootstrapHints'
import { ensureOwnProfileName } from '@/lib/ensureProfileName'
import { upsertFreelancerProfilesRow } from '@/lib/syncFreelancerProfileToWeb'

type RoleChoice = 'freelancer' | 'company'

function hasOnboardingPhoto(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim())
}

function optionalCompanyLogoUrl(url: string | null | undefined): string | null {
  const value = url?.trim() ?? ''
  return /^https?:\/\//i.test(value) ? value : null
}

function parsePositiveDayRate(raw: string): number | null {
  const n = Number.parseFloat(raw.replace(',', '.').trim())
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

const DAY_RATE_PRESETS = ['350', '450', '550', '650', '750', '900']

type TrialFreelancerPlanKey = NormalizedFreelancerPlan
type TrialCompanyPlanKey = CompanySubscriptionPlanDb

const FREELANCER_TRIAL_OPTIONS: TrialFreelancerPlanKey[] = ['free', 'pro']
const COMPANY_TRIAL_OPTIONS: TrialCompanyPlanKey[] = ['free', 'pro']

export default function OnboardingScreen() {
  const [checking, setChecking] = useState(true)
  const [userId, setUserId] = useState<string | null>(null)
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0)
  const [roleChoice, setRoleChoice] = useState<RoleChoice | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [headline, setHeadline] = useState('')
  const [avatarPublicUrl, setAvatarPublicUrl] = useState<string | null>(null)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const [dayRate, setDayRate] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [trialFreelancerPlan, setTrialFreelancerPlan] = useState<TrialFreelancerPlanKey>('free')
  const [trialCompanyPlan, setTrialCompanyPlan] = useState<TrialCompanyPlanKey>('free')

  const verifySession = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      router.replace(getLoggedOutEntryRoute())
      return
    }
    setUserId(user.id)

    const { data: profile, error } = await supabase
      .from('profiles')
      .select('onboarding_completed, name, avatar_url, day_rate_amount, role')
      .eq('id', user.id)
      .maybeSingle()

    if (error) {
      const msg = error.message.toLowerCase()
      if (msg.includes('onboarding_completed') || msg.includes('column')) {
        Alert.alert(
          'Couldn’t finish setup',
          'Close the app and open it again. If it still fails, try once more in a few minutes.'
        )
        router.replace('/(tabs)/dashboard')
        return
      }
    }

    if (!profileNeedsOnboarding(profile)) {
      router.replace('/(tabs)/dashboard')
      return
    }

    const metaName = nameFromAuthMetadata(user.user_metadata as Record<string, unknown>) ?? ''
    const fromProfile = isMeaningfulProfileName(profile?.name) ? String(profile?.name).trim() : ''
    if (fromProfile) setDisplayName(fromProfile)
    else if (metaName) setDisplayName(metaName)

    const existingAvatar = typeof profile?.avatar_url === 'string' ? profile.avatar_url.trim() : ''
    if (hasOnboardingPhoto(existingAvatar)) setAvatarPublicUrl(existingAvatar)

    const existingRate = profile?.day_rate_amount
    if (typeof existingRate === 'number' && Number.isFinite(existingRate) && existingRate > 0) {
      setDayRate(String(Math.round(existingRate)))
    }

    const existingRole = typeof profile?.role === 'string' ? profile.role.trim().toLowerCase() : ''
    if (existingRole === 'freelancer' || existingRole === 'company') {
      setRoleChoice(existingRole)
    }

    setChecking(false)
  }, [])

  useEffect(() => {
    verifySession()
  }, [verifySession])

  const onPickAvatar = async () => {
    if (!userId) return
    setUploadingAvatar(true)
    const res = await pickAndUploadAvatarOnly(userId)
    setUploadingAvatar(false)
    if (res.ok === false) {
      if (!res.cancelled) {
        Alert.alert('Photo', res.error)
      }
      return
    }
    setAvatarPublicUrl(res.publicUrl)
  }

  const goNext = () => {
    if (step === 0 && roleChoice) {
      setStep(IOS_SUBSCRIPTION_PURCHASE_ON_WEB_ONLY ? 2 : 1)
      return
    }
    if (step === 1) {
      setStep(2)
      return
    }
    if (step === 2) {
      if (!isMeaningfulProfileName(displayName)) {
        Alert.alert('Name', `Please enter at least ${PROFILE_DISPLAY_NAME_MIN} characters.`)
        return
      }
      setStep(3)
      return
    }
    if (step === 3) {
      void completeOnboarding()
    }
  }

  const completeOnboarding = async () => {
    const name = displayName.trim()
    if (!roleChoice) {
      Alert.alert('Get booked or Hire crew', 'Choose how you will use Crea on a production.')
      return
    }
    if (!isMeaningfulProfileName(name)) {
      Alert.alert('Name', `Please enter at least ${PROFILE_DISPLAY_NAME_MIN} characters.`)
      return
    }
    const profilePhoto = optionalCompanyLogoUrl(avatarPublicUrl)
    const parsedDayRate = roleChoice === 'freelancer' ? parsePositiveDayRate(dayRate) : null
    if (!termsAccepted) {
      Alert.alert('Terms', 'Please accept the Terms of Service and Privacy Policy to continue.')
      return
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      router.replace(getLoggedOutEntryRoute())
      return
    }

    const acceptedAt = new Date().toISOString()

    setSaving(true)

    const trialRes = await postTrialPlan(
      roleChoice === 'freelancer'
        ? { freelancer_plan: trialFreelancerPlan }
        : { company_plan: trialCompanyPlan }
    )
    if (!trialRes.ok && trialRes.error && trialRes.error !== 'missing_web_url') {
      console.warn('[onboarding] trial plan:', trialRes.error)
    }

    const { error } = await supabase.from('profiles').upsert(
      {
        id: user.id,
        name,
        role: roleChoice,
        headline: headline.trim() || null,
        avatar_url: profilePhoto,
        ...(parsedDayRate != null ? { day_rate_amount: parsedDayRate, rates_currency: 'EUR' } : {}),
        onboarding_completed: true,
        terms_accepted_at: acceptedAt,
      },
      { onConflict: 'id' }
    )

    if (error) {
      setSaving(false)
      const em = error.message.toLowerCase()
      if (/profile photo are required/i.test(error.message)) {
        Alert.alert(
          'Profile photo',
          'A profile photo is still required to finish until the latest profile update is applied. Upload one to continue.'
        )
      } else if (em.includes('terms_accepted_at') || em.includes('column')) {
        Alert.alert('Could not save', 'Try Finish again in a moment.')
      } else {
        Alert.alert('Could not save', error.message)
      }
      return
    }

    if (roleChoice === 'freelancer' && parsedDayRate != null) {
      const { error: fpErr } = await upsertFreelancerProfilesRow(user.id, {
        day_rate: parsedDayRate,
      })
      if (fpErr) {
        console.warn('[onboarding] freelancer_profiles:', fpErr)
      }
    } else if (roleChoice === 'company') {
      const { error: cpErr } = await supabase.from('company_profiles').upsert(
        {
          id: user.id,
          company_name: name,
          logo_url: profilePhoto,
        },
        { onConflict: 'id' }
      )
      if (cpErr) {
        console.warn('[onboarding] company_profiles:', cpErr.message)
      }
    }

    setSaving(false)

    const { error: metaErr } = await supabase.auth.updateUser({
      data: {
        name,
        full_name: name,
      },
    })
    if (metaErr) {
      console.warn('[onboarding] auth.updateUser metadata:', metaErr.message)
    }

    await ensureOwnProfileName(user)

    await writeBootstrapHints(user.id, {
      onboardingCompleted: true,
      role: roleChoice,
    })
    await writeLastMainTab(user.id, 'dashboard')
    router.replace(mainTabHref('dashboard'))
  }

  const goBack = () => {
    if (IOS_SUBSCRIPTION_PURCHASE_ON_WEB_ONLY) {
      if (step === 2) setStep(0)
      else if (step === 3) setStep(2)
      return
    }
    if (step === 1) setStep(0)
    else if (step === 2) setStep(1)
    else if (step === 3) setStep(2)
  }

  const showAvatarImage = avatarPublicUrl && /^https?:\/\//i.test(avatarPublicUrl.trim())

  if (checking) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  const title =
    step === 0
      ? ACCOUNT_ROLE_COPY.onboardingTitle
      : step === 1
        ? 'Trial plan'
        : step === 2
          ? 'Tell us about you'
          : roleChoice === 'freelancer'
            ? 'Photo, rate & agreements'
            : 'Logo & agreements'

  const sub =
    step === 0
      ? ACCOUNT_ROLE_COPY.onboardingSub
      : step === 1
        ? `During your ${PLATFORM_TRIAL_DAYS}-day platform trial you can preview Free vs Pro. Switch anytime under Profile → Plan (same as creaservices.de).`
        : step === 2
          ? roleChoice === 'company'
            ? 'This is how you appear when you hire crew.'
            : 'This is how you appear on your public profile.'
          : roleChoice === 'freelancer'
            ? 'A photo and day rate can wait until Settings. You must accept our policies to finish.'
            : 'A logo can wait until Settings. You must accept our policies to finish.'

  const profileInitial = displayName.trim().charAt(0).toUpperCase()
  const finishBlocked =
    step === 3 &&
    (!termsAccepted || saving || uploadingAvatar)

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        includeTabBarInset={false}
        extraBottomPadding={32}
      >
          <Text style={styles.kicker}>WELCOME TO CREA</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>{sub}</Text>

          {step === 0 ? (
            <View style={styles.roleGrid}>
              <TouchableOpacity
                style={[styles.roleCard, roleChoice === 'freelancer' && styles.roleCardSelected]}
                onPress={() => setRoleChoice('freelancer')}
                activeOpacity={0.85}
              >
                <View style={styles.roleIconWrap}>
                  <Briefcase size={28} color={color.text} strokeWidth={ICON_STROKE} />
                </View>
                <Text style={styles.roleTitle}>{ACCOUNT_ROLE_COPY.getBooked.label}</Text>
                <Text style={styles.roleDesc}>{ACCOUNT_ROLE_COPY.getBooked.desc}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.roleCard, roleChoice === 'company' && styles.roleCardSelected]}
                onPress={() => setRoleChoice('company')}
                activeOpacity={0.85}
              >
                <View style={styles.roleIconWrap}>
                  <Building2 size={28} color={color.text} strokeWidth={ICON_STROKE} />
                </View>
                <Text style={styles.roleTitle}>{ACCOUNT_ROLE_COPY.hireCrew.label}</Text>
                <Text style={styles.roleDesc}>{ACCOUNT_ROLE_COPY.hireCrew.desc}</Text>
              </TouchableOpacity>
              <Text style={styles.legalHint}>{ACCOUNT_ROLE_COPY.legalHint}</Text>
            </View>
          ) : null}

          {step === 1 && roleChoice && !IOS_SUBSCRIPTION_PURCHASE_ON_WEB_ONLY ? (
            <>
              <TouchableOpacity style={styles.backRow} onPress={goBack} hitSlop={12}>
                <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
                <Text style={styles.backText}>Back</Text>
              </TouchableOpacity>

              <View style={styles.roleGrid}>
                {(roleChoice === 'freelancer' ? FREELANCER_TRIAL_OPTIONS : COMPANY_TRIAL_OPTIONS).map((key) => {
                  const selected =
                    roleChoice === 'freelancer'
                      ? trialFreelancerPlan === key
                      : trialCompanyPlan === key
                  const titleLabel =
                    roleChoice === 'freelancer'
                      ? freelancerPlanLabel(key as TrialFreelancerPlanKey)
                      : companyStripePlanLabel(key as TrialCompanyPlanKey)
                  const desc =
                    roleChoice === 'freelancer'
                      ? freelancerPlanDescription(key as TrialFreelancerPlanKey)
                      : companyStripePlanDescription(key as TrialCompanyPlanKey)
                  return (
                    <TouchableOpacity
                      key={key}
                      style={[styles.roleCard, selected && styles.roleCardSelected]}
                      onPress={() =>
                        roleChoice === 'freelancer'
                          ? setTrialFreelancerPlan(key as TrialFreelancerPlanKey)
                          : setTrialCompanyPlan(key as TrialCompanyPlanKey)
                      }
                      activeOpacity={0.85}
                    >
                      <Text style={styles.roleTitle}>{titleLabel}</Text>
                      <Text style={styles.roleDesc}>{desc}</Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
              <Text style={styles.trialFootnote}>
                {roleChoice === 'company'
                  ? `Both include Pro tools for ${PLATFORM_TRIAL_DAYS} days. Free needs no card — after that, upgrade to keep them. Pro adds a payment method now and bills when the ${PLATFORM_TRIAL_DAYS} days end. Switch to Free before then and nothing is charged.`
                  : `Both include Pro tools for ${PLATFORM_TRIAL_DAYS} days. Free needs no card. Pro adds a payment method now and bills when those days end. Switch to Free before then and nothing is charged.`}
              </Text>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <TouchableOpacity style={styles.backRow} onPress={goBack} hitSlop={12}>
                <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
                <Text style={styles.backText}>Back</Text>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>
                {roleChoice === 'company' ? ACCOUNT_ROLE_COPY.nameLabelHireCrew : 'Your name'}
              </Text>
              <TextInput
                style={styles.input}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder={roleChoice === 'company' ? 'e.g. North Frame Studio' : 'e.g. Jamie Chen'}
                placeholderTextColor={color.textMuted}
                autoCapitalize="words"
              />

              <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>
                {roleChoice === 'company' ? 'Headline (optional)' : 'Role / title (optional)'}
              </Text>
              <TextInput
                style={styles.input}
                value={headline}
                onChangeText={setHeadline}
                placeholder={
                  roleChoice === 'company'
                    ? 'e.g. Commercial production · Berlin'
                    : 'e.g. Web Designer · Director of Photography'
                }
                placeholderTextColor={color.textMuted}
              />
            </>
          ) : null}

          {step === 3 ? (
            <>
              <TouchableOpacity style={styles.backRow} onPress={goBack} hitSlop={12}>
                <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
                <Text style={styles.backText}>Back</Text>
              </TouchableOpacity>

              <Text style={styles.fieldLabel}>
                {roleChoice === 'company' ? 'Company logo' : 'Profile photo'}
              </Text>
              <TouchableOpacity
                style={styles.avatarRow}
                onPress={onPickAvatar}
                disabled={uploadingAvatar}
                activeOpacity={0.85}
              >
                <View
                  style={[
                    styles.avatarCircle,
                    !showAvatarImage && profileInitial ? styles.avatarCircleInitial : null,
                  ]}
                >
                  {showAvatarImage ? (
                    <Image source={{ uri: avatarPublicUrl!.trim() }} style={styles.avatarImage} />
                  ) : profileInitial ? (
                    <Text style={styles.avatarLetter}>{profileInitial}</Text>
                  ) : (
                    <Camera size={28} color={color.text} strokeWidth={ICON_STROKE} />
                  )}
                </View>
                <View style={styles.avatarMeta}>
                  <Text style={styles.avatarCta}>
                    {uploadingAvatar
                      ? 'Uploading…'
                      : showAvatarImage
                        ? roleChoice === 'company'
                          ? 'Change logo'
                          : 'Change photo'
                        : roleChoice === 'company'
                          ? 'Add logo'
                          : 'Add photo'}
                  </Text>
                  <Text style={styles.avatarHint}>
                    Optional · add it later in Settings
                  </Text>
                </View>
              </TouchableOpacity>

              {roleChoice === 'freelancer' ? (
                <>
                  <Text style={styles.fieldLabel}>Day rate (€, optional)</Text>
                  <TextInput
                    style={styles.input}
                    value={dayRate}
                    onChangeText={setDayRate}
                    placeholder="e.g. 650"
                    placeholderTextColor={color.textMuted}
                    keyboardType="decimal-pad"
                  />
                  <View style={styles.rateChipRow}>
                    {DAY_RATE_PRESETS.map((rate) => (
                      <TouchableOpacity
                        key={rate}
                        style={[styles.rateChip, dayRate === rate && styles.rateChipSelected]}
                        onPress={() => setDayRate(rate)}
                        activeOpacity={0.85}
                      >
                        <Text
                          style={[styles.rateChipText, dayRate === rate && styles.rateChipTextSelected]}
                        >
                          €{rate}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : null}

              <View style={styles.termsCard}>
                <View style={styles.notifyBlock}>
                  <View style={styles.notifyBlockText}>
                    <Text style={styles.notifyBlockTitle}>Terms &amp; Privacy</Text>
                    <Text style={styles.notifyBlockSub}>
                      I agree to the{' '}
                      <Text style={styles.linkInline} onPress={openTerms}>
                        Terms of Service
                      </Text>{' '}
                      and{' '}
                      <Text style={styles.linkInline} onPress={openPrivacy}>
                        Privacy Policy
                      </Text>
                      .
                    </Text>
                  </View>
                  <Switch
                    value={termsAccepted}
                    onValueChange={setTermsAccepted}
                    trackColor={{ false: color.line, true: color.good }}
                    thumbColor={termsAccepted ? color.text : color.textMuted}
                  />
                </View>
              </View>
            </>
          ) : null}

          <TouchableOpacity
            style={[
              styles.primaryBtn,
              ((step === 0 && !roleChoice) ||
                (step === 2 && displayName.trim().length < 2) ||
                finishBlocked ||
                saving) &&
                styles.primaryBtnDisabled,
            ]}
            onPress={goNext}
            disabled={
              (step === 0 && !roleChoice) ||
              (step === 2 && displayName.trim().length < 2) ||
              finishBlocked ||
              saving
            }
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color={color.onAccent} />
            ) : (
              <Text style={styles.primaryBtnText}>
                {step === 3 ? 'Finish' : 'Continue'}
              </Text>
            )}
          </TouchableOpacity>

          <Text style={styles.stepHint}>
            {IOS_SUBSCRIPTION_PURCHASE_ON_WEB_ONLY
              ? step === 0
                ? 'Step 1 of 3'
                : step === 2
                  ? 'Step 2 of 3'
                  : 'Step 3 of 3'
              : step === 0
                ? 'Step 1 of 4'
                : step === 1
                  ? 'Step 2 of 4'
                  : step === 2
                    ? 'Step 3 of 4'
                    : 'Step 4 of 4'}
          </Text>

          <TouchableOpacity
            style={styles.signOutRow}
            onPress={async () => {
              await supabase.auth.signOut({ scope: 'local' })
              router.replace(getLoggedOutEntryRoute())
            }}
            hitSlop={12}
          >
            <Text style={styles.signOutText}>Use a different account</Text>
          </TouchableOpacity>
        </KeyboardAwareScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.ground },
  flex: { flex: 1 },
  centered: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: space.screenX, paddingBottom: space.sectionBreak },
  kicker: { ...typeScale.label, marginBottom: space.group, marginTop: space.gap },
  title: { ...typeScale.screenTitle, marginBottom: space.group },
  sub: { ...typeScale.caption, marginBottom: space.sectionBreak },
  roleGrid: { gap: space.section, marginBottom: space.sectionBreak },
  roleCard: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.block,
    padding: space.cardPad,
  },
  roleCardSelected: { backgroundColor: color.selectedFill },
  roleIconWrap: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.section,
  },
  roleTitle: { ...typeScale.subScreenTitle, marginBottom: space.gap },
  roleDesc: typeScale.caption,
  legalHint: { ...typeScale.caption, marginTop: space.gap },
  trialFootnote: { ...typeScale.caption, marginBottom: space.gap },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    marginBottom: space.section,
    alignSelf: 'flex-start',
    minHeight: size.touch,
  },
  backText: typeScale.rowTitle,
  fieldLabel: { ...typeScale.label, marginBottom: space.gap },
  fieldLabelSpaced: { marginTop: space.section },
  input: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.section,
    marginBottom: space.section,
  },
  avatarCircle: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarCircleInitial: { backgroundColor: color.avatarFill },
  avatarLetter: typeScale.hero,
  avatarImage: { width: 72, height: 72, borderRadius: radius.pill },
  avatarMeta: { flex: 1 },
  avatarCta: { ...typeScale.rowTitle, marginBottom: space.gap },
  avatarHint: typeScale.caption,
  rateChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap, marginTop: space.group, marginBottom: space.section },
  rateChip: {
    borderRadius: radius.pill,
    minHeight: 34,
    paddingHorizontal: space.group,
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  rateChipSelected: { backgroundColor: color.selectedFill },
  rateChipText: { ...typeScale.tag, color: color.textOnGlass },
  rateChipTextSelected: { color: color.text },
  termsCard: { marginBottom: space.gap },
  notifyBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.rowY,
    gap: space.group,
  },
  notifyBlockText: { flex: 1 },
  notifyBlockTitle: { ...typeScale.rowTitle, marginBottom: space.gap },
  notifyBlockSub: typeScale.caption,
  linkInline: { color: color.text, fontWeight: '600', textDecorationLine: 'underline' },
  primaryBtn: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.sectionBreak,
  },
  primaryBtnDisabled: { opacity: 0.45 },
  primaryBtnText: { ...typeScale.button, color: color.onAccent },
  stepHint: { ...typeScale.caption, textAlign: 'center', marginTop: space.section },
  signOutRow: { alignSelf: 'center', marginTop: space.section, minHeight: size.touch, justifyContent: 'center' },
  signOutText: { ...typeScale.rowTitle, color: color.warn },
})
