import { useEffect, useState } from 'react'
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { router } from 'expo-router'
import { PasswordField } from '@/components/PasswordField'
import { supabase } from '@/lib/supabase'
import { userFacingErrorMessage } from '@/lib/userFacingError'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

export default function ResetPasswordScreen() {
  const [ready, setReady] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (cancelled) return
      if (!session) {
        Alert.alert(
          'Link needed',
          'Open the password reset link from your email on this device, then try again.',
          [{ text: 'OK', onPress: () => router.replace('/login') }]
        )
        return
      }
      setReady(true)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const submit = async () => {
    if (password.length < 6) {
      Alert.alert('Password', 'Use at least 6 characters.')
      return
    }
    if (password !== confirm) {
      Alert.alert('Password', 'Passwords do not match.')
      return
    }
    setSaving(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (error) {
      Alert.alert('Could not update', userFacingErrorMessage(error))
      return
    }
    Alert.alert('Password updated', 'You can continue with your new password.', [
      { text: 'OK', onPress: () => router.replace('/') },
    ])
  }

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.inner}>
        <Text style={styles.logo}>CREA</Text>
        <Text style={styles.title}>New password</Text>
        <Text style={styles.sub}>Choose a new password for your account.</Text>

        <PasswordField
          containerStyle={styles.fieldGap}
          style={styles.input}
          placeholder="New password"
          value={password}
          onChangeText={setPassword}
          textContentType="newPassword"
          autoComplete="password-new"
        />
        <PasswordField
          style={styles.input}
          placeholder="Confirm password"
          value={confirm}
          onChangeText={setConfirm}
          textContentType="newPassword"
          autoComplete="password-new"
        />

        <TouchableOpacity
          style={[styles.button, saving && styles.buttonDisabled]}
          onPress={submit}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={color.onAccent} />
          ) : (
            <Text style={styles.buttonText}>Save password</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1, backgroundColor: color.ground },
  inner: { flex: 1, justifyContent: 'center', paddingHorizontal: space.screenX },
  logo: { ...typeScale.screenTitle, textAlign: 'center', marginBottom: space.gap },
  title: { ...typeScale.subScreenTitle, textAlign: 'center', marginBottom: space.group },
  sub: { ...typeScale.caption, textAlign: 'center', marginBottom: space.sectionBreak },
  fieldGap: { marginBottom: space.group },
  input: {
    backgroundColor: color.fieldFill,
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    minHeight: size.field,
    ...typeScale.body,
  },
  button: {
    backgroundColor: color.accent,
    borderRadius: radius.control,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.group,
  },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { ...typeScale.button, color: color.onAccent },
})
