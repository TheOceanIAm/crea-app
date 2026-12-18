import { useEffect, useState } from 'react'
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, Image, Linking, TouchableOpacity } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter, type Href } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { formatBudgetDisplay } from '@/lib/budgetFormatting'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type JobPayload = {
  id: string
  title: string
  category: string
  budget_type: string
  budget_amount: number | null
  budget_currency?: string | null
  location_type: string
  description: string | null
  status: string
  company_id: string | null
  company_name: string | null
  company_avatar_url: string | null
}

function companyInitial(name: string) {
  const t = name.trim()
  return t ? t.charAt(0).toUpperCase() : '?'
}

export default function PublicJobShareScreen() {
  const { id, bookingMsg, conv } = useLocalSearchParams<{
    id: string
    bookingMsg?: string
    conv?: string
  }>()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [job, setJob] = useState<JobPayload | null>(null)
  const [error, setError] = useState<string | null>(null)

  const jobId = typeof id === 'string' ? id : undefined
  const bookingMsgId = typeof bookingMsg === 'string' ? bookingMsg : undefined
  const convId = typeof conv === 'string' ? conv : undefined
  const bookingHandoff = Boolean(jobId && bookingMsgId && convId)

  useEffect(() => {
    if (!bookingHandoff || !jobId || !bookingMsgId || !convId) return
    const qs = new URLSearchParams()
    qs.set('bookingMsg', bookingMsgId)
    qs.set('conv', convId)
    router.replace(`/(tabs)/jobs/${jobId}?${qs.toString()}` as Href)
  }, [bookingHandoff, jobId, bookingMsgId, convId, router])

  useEffect(() => {
    let cancelled = false
    if (bookingHandoff) {
      setLoading(false)
      return () => {
        cancelled = true
      }
    }
    ;(async () => {
      if (!id || typeof id !== 'string') {
        setLoading(false)
        setJob(null)
        return
      }
      const { data, error: rpcError } = await supabase.rpc('job_share_public', { job_id: id })
      if (cancelled) return
      if (rpcError) {
        setError(rpcError.message)
        setJob(null)
      } else if (data && typeof data === 'object') {
        setJob(data as JobPayload)
        setError(null)
      } else {
        setJob(null)
        setError(null)
      }
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [id, bookingHandoff])

  const openApp = () => {
    if (!id || typeof id !== 'string') return
    const deep = `crea://jobs/${id}`
    Linking.openURL(deep).catch(() => {})
  }

  if (bookingHandoff) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={color.textOnGlass} size="large" />
      </View>
    )
  }

  if (error) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scrollPad}>
          <Text style={styles.brand}>Crea</Text>
          <Text style={styles.title}>Couldn’t load this job</Text>
          <Text style={styles.body}>This job isn’t available right now. Try again in a moment.</Text>
        </ScrollView>
      </SafeAreaView>
    )
  }

  if (!job) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <ScrollView contentContainerStyle={styles.scrollPad}>
          <Text style={styles.brand}>Crea</Text>
          <Text style={styles.title}>Job not available</Text>
          <Text style={styles.body}>This listing may be closed or the link is invalid.</Text>
        </ScrollView>
      </SafeAreaView>
    )
  }

  const companyName = (job.company_name || 'Company').trim() || 'Company'
  const logo = job.company_avatar_url?.trim()
  const showLogo = logo && /^https?:\/\//i.test(logo)

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scrollPad} showsVerticalScrollIndicator={false}>
        <Text style={styles.brand}>Crea</Text>
        <Text style={styles.kicker}>Job listing</Text>

        <View style={styles.companyRow}>
          {showLogo ? (
            <Image source={{ uri: logo }} style={styles.companyLogo} />
          ) : (
            <View style={styles.companyLogoPlaceholder}>
              <Text style={styles.companyLogoLetter}>{companyInitial(companyName)}</Text>
            </View>
          )}
          <View style={styles.companyTextCol}>
            <Text style={styles.companyPosted}>Posted by</Text>
            <Text style={styles.companyName} numberOfLines={2}>
              {companyName}
            </Text>
          </View>
        </View>

        <Text style={styles.jobTitle}>{job.title}</Text>
        <Text style={styles.budget}>
          {formatBudgetDisplay({
            budget_type: job.budget_type,
            budget_amount: job.budget_amount,
            budget_currency: job.budget_currency,
          })}
        </Text>
        <Text style={styles.meta}>
          {job.category} · {job.location_type}
        </Text>
        {job.description ? <Text style={styles.description}>{job.description}</Text> : null}

        <TouchableOpacity style={styles.cta} onPress={openApp} activeOpacity={0.85}>
          <Text style={styles.ctaText}>Open in Crea</Text>
        </TouchableOpacity>
        <Text style={styles.hint}>Get the app to apply and manage jobs.</Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.ground },
  center: { flex: 1, backgroundColor: color.ground, justifyContent: 'center', alignItems: 'center' },
  scrollPad: {
    paddingHorizontal: space.screenX,
    paddingBottom: space.sectionBreak,
    maxWidth: 560,
    alignSelf: 'center',
    width: '100%',
  },
  brand: { ...typeScale.subScreenTitle, marginBottom: space.section },
  kicker: { ...typeScale.label, marginBottom: space.section },
  title: { ...typeScale.subScreenTitle, marginBottom: space.group },
  body: { ...typeScale.body, color: color.textOnGlass, marginBottom: space.group },
  muted: typeScale.caption,
  mono: { ...typeScale.rowMeta, color: color.text },
  companyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    marginBottom: space.section,
    paddingBottom: space.section,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  companyLogo: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
  },
  companyLogoPlaceholder: {
    width: size.touch,
    height: size.touch,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companyLogoLetter: typeScale.rowTitle,
  companyTextCol: { flex: 1 },
  companyPosted: { ...typeScale.label, marginBottom: space.gap },
  companyName: typeScale.rowTitle,
  jobTitle: typeScale.screenTitle,
  budget: { ...typeScale.subScreenTitle, marginTop: space.group },
  meta: { ...typeScale.caption, marginTop: space.gap },
  description: { ...typeScale.body, color: color.textOnGlass, marginTop: space.section },
  cta: {
    marginTop: space.sectionBreak,
    backgroundColor: color.accent,
    borderRadius: radius.pill,
    minHeight: size.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: { ...typeScale.button, color: color.onAccent },
  hint: { ...typeScale.caption, marginTop: space.group, textAlign: 'center' },
})
