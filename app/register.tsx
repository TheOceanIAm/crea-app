import { useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Purchases from 'react-native-purchases'
import { supabase } from '@/lib/supabase'
import { userFacingErrorMessage } from '@/lib/userFacingError'
import { openPrivacy, openTerms } from '@/lib/creaLegal'
import { getWebAuthConfirmRedirectUrl } from '@/lib/creaWeb'
import {
  IOS_SIGNUP_ON_WEB_ONLY,
  getCreaWebRegisterUrl,
} from '@/lib/iosAppStoreCompliance'
import { isMeaningfulProfileName, PROFILE_DISPLAY_NAME_MIN } from '@/lib/resolveProfileDisplayName'
import { CreaWordmark } from '@/components/CreaWordmark'
import { PasswordField } from '@/components/PasswordField'

function RegisterIosWebOnly() {
  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.inner}>
        <CreaWordmark style={styles.logo} />
        <Text style={[styles.subtitle, { marginBottom: 32 }]}>
          Create your account on creaservices.de
        </Text>
        <TouchableOpacity
          style={styles.button}
          onPress={() => Linking.openURL(getCreaWebRegisterUrl()).catch(() => {})}
          activeOpacity={0.85}
        >
          <Text style={styles.buttonText}>Continue to signup</Text>
        </TouchableOpacity>
        <Text style={styles.footer}>
          Already have an account?{' '}
          <Text style={styles.link} onPress={() => router.back()}>
            Log in
          </Text>
        </Text>
      </View>
    </KeyboardAvoidingView>
  )
}

function RegisterForm() {
  const { fromPurchase } = useLocalSearchParams<{ fromPurchase?: string; plan?: string }>()
  const showPurchaseBanner = fromPurchase === 'true'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleRegister = async () => {
    const trimmedName = name.trim()
    const normalizedEmail = email.trim().toLowerCase()
    if (!isMeaningfulProfileName(trimmedName)) {
      Alert.alert('Name', `Please enter your name (at least ${PROFILE_DISPLAY_NAME_MIN} characters).`)
      return
    }
    if (!normalizedEmail || !password) return
    setLoading(true)
    const emailRedirectTo = getWebAuthConfirmRedirectUrl()
    if (!emailRedirectTo) {
      setLoading(false)
      Alert.alert(
        'Configuration',
        'Set EXPO_PUBLIC_CREA_WEB_URL (e.g. https://www.creaservices.de) so the confirmation link opens in the browser.'
      )
      return
    }
    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password,
      options: {
        emailRedirectTo,
        data: {
          name: trimmedName,
          full_name: trimmedName,
          signup_platform: 'ios',
        },
      },
    })
    setLoading(false)
    if (error) {
      Alert.alert('Could not sign up', userFacingErrorMessage(error))
      return
    }
    if (data.session) {
      const userId = data.session.user.id
      const { error: profileErr } = await supabase.from('profiles').upsert(
        {
          id: userId,
          email: normalizedEmail,
          name: trimmedName,
        },
        { onConflict: 'id' }
      )
      if (profileErr && __DEV__) {
        console.warn('[register] profiles upsert', profileErr.message)
      }
      if (await Purchases.isConfigured()) {
        try {
          await Purchases.logIn(userId)
        } catch (e) {
          console.warn('[RevenueCat] logIn after register failed', e)
        }
      }
      router.replace('/onboarding')
      return
    }
    Alert.alert(
      'Almost there',
      'Confirm your email via the link we sent — it opens creaservices.de to finish signup. Then open the CREA app and log in.'
    )
    router.replace('/login')
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.inner}>
        <CreaWordmark style={styles.logo} />
        {showPurchaseBanner ? (
          <View style={styles.purchaseBanner}>
            <Text style={styles.purchaseBannerText}>
              Your subscription is active — create your account to get started.
            </Text>
          </View>
        ) : null}
        <Text style={styles.subtitle}>Create your account</Text>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="Full name"
            placeholderTextColor="rgba(255,255,255,0.3)"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
            textContentType="name"
            autoComplete="name"
          />
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor="rgba(255,255,255,0.3)"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="default"
            textContentType="emailAddress"
            autoComplete="email"
          />
          <PasswordField
            style={styles.input}
            placeholder="Password"
            value={password}
            onChangeText={setPassword}
            textContentType="newPassword"
            autoComplete="password-new"
          />

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleRegister}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#0a0a0a" />
            ) : (
              <Text style={styles.buttonText}>Sign up</Text>
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.legalFooter}>
          By signing up you agree to our{' '}
          <Text style={styles.link} onPress={openTerms}>
            Terms
          </Text>{' '}
          and{' '}
          <Text style={styles.link} onPress={openPrivacy}>
            Privacy Policy
          </Text>
          .
        </Text>

        <Text style={styles.footer}>
          Already have an account?{' '}
          <Text style={styles.link} onPress={() => router.back()}>
            Log in
          </Text>
        </Text>
      </View>
    </KeyboardAvoidingView>
  )
}

export default function RegisterScreen() {
  if (IOS_SIGNUP_ON_WEB_ONLY) {
    return <RegisterIosWebOnly />
  }
  return <RegisterForm />
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0a0a0a' },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  logo: {
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.35)',
    letterSpacing: 0.5,
    marginBottom: 48,
  },
  purchaseBanner: {
    marginBottom: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.25)',
    backgroundColor: 'rgba(255,212,92,0.08)',
    padding: 14,
  },
  purchaseBannerText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  form: { gap: 12 },
  input: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: '#ffffff',
    fontSize: 15,
  },
  button: {
    backgroundColor: '#ffd45c',
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: '#0a0a0a', fontSize: 15, fontWeight: '800' },
  legalFooter: {
    color: 'rgba(255,255,255,0.28)',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 20,
    paddingHorizontal: 8,
  },
  footer: { color: 'rgba(255,255,255,0.3)', fontSize: 13, textAlign: 'center', marginTop: 16 },
  link: { color: '#ffd45c' },
})
