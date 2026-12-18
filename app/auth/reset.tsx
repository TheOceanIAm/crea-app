import { useEffect, useState } from 'react'
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import { consumeInitialSupabaseAuthUrlForBootstrap } from '@/lib/authDeepLink'
import { supabase } from '@/lib/supabase'
import { color, space, type as typeScale } from '@/lib/theme'

/** Cold-start target for `crea://auth/reset` (password reset from email). */
export default function AuthResetEntryScreen() {
  const router = useRouter()
  const [status, setStatus] = useState('Opening reset…')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const initial = await consumeInitialSupabaseAuthUrlForBootstrap()
      if (cancelled) return

      if (initial.didHandle && initial.result.handled && initial.result.ok) {
        router.replace(initial.result.destination === 'reset-password' ? '/auth/reset-password' : '/')
        return
      }
      if (initial.didHandle && initial.result.handled && initial.result.ok === false) {
        setStatus(initial.result.message)
        setTimeout(() => {
          if (!cancelled) router.replace('/login')
        }, 2800)
        return
      }

      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (!cancelled && session) {
        router.replace('/auth/reset-password')
        return
      }
      if (!cancelled) router.replace('/forgot-password')
    })()
    return () => {
      cancelled = true
    }
  }, [router])

  return (
    <View style={styles.wrap}>
      <ActivityIndicator color={color.textOnGlass} size="large" />
      <Text style={styles.text}>{status}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: color.ground,
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.screenX,
  },
  text: { ...typeScale.body, color: color.textOnGlass, textAlign: 'center', marginTop: space.section },
})
