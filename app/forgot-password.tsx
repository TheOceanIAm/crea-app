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
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { userFacingErrorMessage } from '@/lib/userFacingError'
import { ICON_STROKE } from '@/lib/iconTheme'
import { getWebAuthConfirmRedirectUrl } from '@/lib/creaWeb'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export default function ForgotPasswordScreen() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)

  const sendLink = async () => {
    const e = email.trim().toLowerCase()
    if (!e) {
      Alert.alert('Email', 'Enter the email you used to sign up.')
      return
    }
    setLoading(true)
    const redirectTo = getWebAuthConfirmRedirectUrl()
    if (!redirectTo) {
      setLoading(false)
      Alert.alert(
        'Configuration',
        'Set EXPO_PUBLIC_CREA_WEB_URL so the reset link can open in your browser.'
      )
      return
    }
    const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo })
    setLoading(false)
    if (error) {
      Alert.alert('Could not send', userFacingErrorMessage(error))
      return
    }
    Alert.alert(
      'Check your inbox',
      'We sent a reset link. Open it in your browser (creaservices.de), then update your password there.',
      [{ text: 'OK', onPress: () => router.back() }]
    )
  }

  return (
    <ScreenBackground glow style={styles.safe}>
    <SafeAreaView style={styles.flex} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.inner}>
          <TouchableOpacity style={styles.backRow} onPress={() => router.back()} hitSlop={12}>
            <ChevronLeft size={22} color={color.text} strokeWidth={ICON_STROKE} />
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>

          <Text style={styles.logo}>CREA</Text>
        <Text style={styles.title}>Reset password</Text>
        <Text style={styles.sub}>
          Enter your account email. You’ll get a link that opens creaservices.de in the browser to finish signing in —
          then set a new password on the website (Account / settings), or log in from the app with that password.
        </Text>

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

        <TouchableOpacity
          style={[styles.button, loading && styles.buttonDisabled]}
          onPress={sendLink}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={color.onAccent} />
          ) : (
            <Text style={styles.buttonText}>Send reset link</Text>
          )}
        </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  inner: { flex: 1, paddingHorizontal: space.screenX, justifyContent: 'center' },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    marginBottom: space.section,
    alignSelf: 'flex-start',
    minHeight: size.touch,
  },
  backText: typeScale.rowTitle,
  logo: { ...typeScale.heroLarge, marginBottom: space.gap, textAlign: 'center' },
  title: { ...typeScale.subScreenTitle, textAlign: 'center', marginBottom: space.group },
  sub: { ...typeScale.caption, textAlign: 'center', marginBottom: space.sectionBreak },
  input: {
    ...typeScale.body,
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    minHeight: size.field,
    paddingHorizontal: space.rowY,
    marginBottom: space.section,
  },
  button: {
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { ...typeScale.button, color: color.onAccent },
})
