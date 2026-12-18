import { useState } from 'react'
import {
  View, Text, TextInput, TouchableOpacity,
  StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Alert,
  Linking,
} from 'react-native'
import { router } from 'expo-router'
import Purchases from 'react-native-purchases'
import { CreaWordmark } from '@/components/CreaWordmark'
import { PasswordField } from '@/components/PasswordField'
import { supabase } from '@/lib/supabase'
import { isRetryableSupabaseError, sleep, userFacingErrorMessage } from '@/lib/userFacingError'
import {
  IOS_SIGNUP_ON_WEB_ONLY,
  getCreaWebRegisterUrl,
} from '@/lib/iosAppStoreCompliance'
import { ResponsiveScreen } from '@/components/ResponsiveScreen'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export default function LoginScreen() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)

  const handleLogin = async () => {
    // Normalize like register (and GoTrue) so pasted/autofilled credentials with
    // stray whitespace or casing don't fail with "invalid login credentials".
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail || !password) return
    setLoading(true)
    let data: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>['data'] | null = null
    let error: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>['error'] | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await supabase.auth.signInWithPassword({ email: normalizedEmail, password })
      data = result.data
      error = result.error
      if (!error) break
      if (!isRetryableSupabaseError(error) || attempt === 1) break
      await sleep(900)
    }
    setLoading(false)
    if (error) {
      Alert.alert('Could not sign in', userFacingErrorMessage(error))
      return
    }
    if (data.user?.id && (await Purchases.isConfigured())) {
      try {
        await Purchases.logIn(data.user.id)
      } catch (e) {
        console.warn('[RevenueCat] logIn after login failed', e)
      }
    }
    router.replace('/')
  }

  return (
    <ScreenBackground glow style={styles.container}>
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ResponsiveScreen variant="compact">
      <View style={styles.inner}>
        <CreaWordmark style={styles.logo} />
        <Text style={styles.subtitle}>Your new production home</Text>

        <View style={styles.form}>
          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={color.textMuted}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
          />
          <PasswordField
            style={styles.input}
            placeholder="Password"
            placeholderTextColor={color.textMuted}
            value={password}
            onChangeText={setPassword}
            textContentType="password"
            autoComplete="password"
          />

          <TouchableOpacity
            style={[styles.button, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color={color.onAccent} />
              : <Text style={styles.buttonText}>Log in</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity style={styles.forgotRow} onPress={() => router.push('/forgot-password')} hitSlop={12}>
            <Text style={styles.forgotText}>Forgot password?</Text>
          </TouchableOpacity>

          {Platform.OS === 'ios' ? (
            <TouchableOpacity
              style={styles.subscribeRow}
              onPress={() => router.push('/paywall')}
              hitSlop={12}
            >
              <Text style={styles.subscribeLink}>Subscribe without an account</Text>
            </TouchableOpacity>
          ) : null}

          {__DEV__ ? (
            <TouchableOpacity
              style={styles.previewRow}
              onPress={() => router.push('/platform-flow-preview')}
              hitSlop={12}
            >
              <Text style={styles.previewLink}>Flow-Prototyp ansehen</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <Text style={styles.footer}>
          {Platform.OS === 'ios' || !IOS_SIGNUP_ON_WEB_ONLY ? (
            <>
              No account yet?{' '}
              <Text style={styles.link} onPress={() => router.push('/register')}>
                Sign up
              </Text>
            </>
          ) : (
            <>
              New to CREA?{' '}
              <Text
                style={styles.link}
                onPress={() => Linking.openURL(getCreaWebRegisterUrl()).catch(() => {})}
              >
                Create account on creaservices.de
              </Text>
            </>
          )}
        </Text>
      </View>
      </ResponsiveScreen>
    </KeyboardAvoidingView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: space.screenX },
  logo: { marginBottom: space.group },
  subtitle: { ...typeScale.caption, marginBottom: space.sectionBreak, textAlign: 'center' },
  form: { gap: space.group },
  input: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
  },
  button: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.gap,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { ...typeScale.button, color: color.onAccent },
  forgotRow: { alignSelf: 'center', marginTop: space.section, minHeight: size.touch, justifyContent: 'center' },
  forgotText: typeScale.rowTitle,
  subscribeRow: { alignSelf: 'center', marginTop: space.gap, minHeight: size.touch, justifyContent: 'center' },
  subscribeLink: typeScale.rowTitle,
  previewRow: { alignSelf: 'center', marginTop: space.gap, minHeight: size.touch, justifyContent: 'center' },
  previewLink: typeScale.caption,
  footer: { ...typeScale.rowMeta, textAlign: 'center', marginTop: space.sectionBreak },
  link: { color: color.text },
})
