import { useCallback, useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Modal,
  RefreshControl,
} from 'react-native'
import { WebView } from 'react-native-webview'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useFocusEffect } from '@react-navigation/native'
import { ChevronLeft, FileText, Share2, X } from 'lucide-react-native'
import { IconButton } from '@/components/ui/IconButton'
import { CardHero } from '@/components/ui/CardHero'
import { GlassCard } from '@/components/ui/GlassCard'
import { ScreenBackground } from '@/components/ui/ScreenBackground'
import { StatusTag } from '@/components/ui/StatusTag'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import * as FileSystem from 'expo-file-system'
import { supabase } from '@/lib/supabase'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import { fetchInvoicePdfUrl, invoicePdfShareFileName } from '@/lib/invoicePdfApi'
import { ICON_STROKE, ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { isCeoProfile, resolveAppRole } from '@/lib/profileRole'
import { getCreaWebBaseUrl } from '@/lib/creaWeb'
import {
  formatDate,
  formatDateTime,
  money,
  invoiceStatusLabel,
  freelancerInvoiceStatusLabel,
  freelancerInvoiceStatusTone,
} from '@/lib/invoiceFormatting'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'
import { useFloatingTabBarBottomInset } from '@/lib/floatingTabBarLayout'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type InvoiceRecord = Record<string, unknown> & { id: string; status?: string }

function str(v: unknown) {
  if (v == null) return null
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  return null
}

function num(v: unknown): number | null {
  if (typeof v === 'number' && !Number.isNaN(v)) return v
  return null
}

/** Matches crea-services PDF numbering (`invoiceNumberFromJobId`). */
function invoiceNumberFromJobId(jobId: string | null | undefined): string | null {
  const id = typeof jobId === 'string' ? jobId.trim() : ''
  if (!id) return null
  const slice = id.replace(/-/g, '').slice(0, 8).toUpperCase()
  return slice.length ? `CR-${slice}` : null
}

function invoiceIdFallbackSegment(row: InvoiceRecord | null): string {
  if (!row || row.id == null) return ''
  const id = row.id
  const s = typeof id === 'string' ? id : typeof id === 'number' ? String(id) : ''
  return s.replace(/-/g, '').toUpperCase().slice(0, 8)
}

function formatShootRange(start: string | null, end: string | null): string | null {
  if (!start) return null
  const a = new Date(start)
  if (Number.isNaN(a.getTime())) return null
  const b = end ? new Date(end) : null
  const day = (d: Date) => d.getDate()
  const mon = (d: Date) => d.toLocaleDateString('en-US', { month: 'short' })
  if (!b || Number.isNaN(b.getTime()) || a.toDateString() === b.toDateString()) {
    return a.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
  }
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${day(a)}-${day(b)} ${mon(a)} ${a.getFullYear()}`
  }
  return `${day(a)} ${mon(a)} – ${day(b)} ${mon(b)} ${b.getFullYear()}`
}

function inclusiveDays(start: string | null, end: string | null): number | null {
  if (!start || !end) return null
  const a = new Date(start)
  const b = new Date(end)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  const days = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1
  return days > 0 && days < 400 ? days : null
}

function summarizeRoleLines(raw: unknown): string | null {
  if (!raw || !Array.isArray(raw)) return null
  const labels: string[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const label =
      typeof (item as { label?: unknown }).label === 'string'
        ? (item as { label: string }).label.trim()
        : ''
    if (label) labels.push(label)
  }
  return labels.length ? labels.join(' · ') : null
}

async function attachJobTitleFromJob(row: InvoiceRecord): Promise<InvoiceRecord> {
  const jid = str(row.job_id)
  if (!jid?.trim()) return row
  const already =
    str(row.invoice_project_title)?.trim() ||
    str(row.title)?.trim() ||
    str(row.project_title)?.trim() ||
    str(row.job_title)?.trim()
  if (already) return row
  const { data: jobRow } = await supabase.from('jobs').select('title').eq('id', jid).maybeSingle()
  const jt = typeof jobRow?.title === 'string' ? jobRow.title.trim() : ''
  return jt ? { ...row, job_title: jt } : row
}

function derivedInvoiceNumber(row: InvoiceRecord | null): string {
  if (!row) return '—'
  const explicit =
    str(row.invoice_number) ||
    str(row.invoice_no) ||
    str(row.number) ||
    str(row.payment_reference) ||
    str(row.po_number)
  if (explicit && explicit.trim()) return explicit.trim()
  const fromJob = invoiceNumberFromJobId(str(row.job_id))
  if (fromJob) return fromJob
  const seg = invoiceIdFallbackSegment(row)
  return seg ? `CR-${seg}` : '—'
}

function derivedInvoiceTitle(row: InvoiceRecord | null): string {
  if (!row) return '—'
  const t =
    str(row.invoice_project_title) ||
    str(row.title) ||
    str(row.project_title) ||
    str(row.job_title)
  return t?.trim() || '—'
}

function hasConfirmedReceipt(inv: InvoiceRecord | null): boolean {
  const r = inv ? str(inv.received_at) : null
  return !!(r && r.trim())
}

export default function InvoiceDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>()
  const id =
    typeof params.id === 'string'
      ? params.id
      : Array.isArray(params.id) && params.id[0]
        ? params.id[0]
        : undefined
  const router = useRouter()
  const tabBarInset = useFloatingTabBarBottomInset()
  const insets = useSafeAreaInsets()
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [viewerRole, setViewerRole] = useState<'company' | 'freelancer' | 'ceo' | null>(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [payBusy, setPayBusy] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [partyName, setPartyName] = useState<string | null>(null)
  const [ceoClientName, setCeoClientName] = useState<string | null>(null)
  const [partyAvatar, setPartyAvatar] = useState<string | null>(null)
  const [dayRate, setDayRate] = useState<number | null>(null)
  const [shootStart, setShootStart] = useState<string | null>(null)
  const [shootEnd, setShootEnd] = useState<string | null>(null)
  const [pdfBusy, setPdfBusy] = useState<'open' | 'download' | null>(null)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [pdfRowError, setPdfRowError] = useState<string | null>(null)
  const [storedPdfOpen, setStoredPdfOpen] = useState(false)
  const [storedPdfUrl, setStoredPdfUrl] = useState<string | null>(null)
  const [storedPdfLoading, setStoredPdfLoading] = useState(false)
  const [storedPdfError, setStoredPdfError] = useState<string | null>(null)
  const [storedPdfViewKey, setStoredPdfViewKey] = useState(0)
  const [receivedBusy, setReceivedBusy] = useState(false)
  const [paymentSyncPending, setPaymentSyncPending] = useState(false)
  const [paymentSyncTimedOut, setPaymentSyncTimedOut] = useState(false)
  const [lastPaymentCheckAt, setLastPaymentCheckAt] = useState<Date | null>(null)
  const pollAttemptsRef = useRef(0)
  const MAX_PAYMENT_SYNC_POLLS = 20

  const load = useCallback(async () => {
    if (!id || typeof id !== 'string') {
      setLoading(false)
      setRefreshing(false)
      return
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
      setRefreshing(false)
      return
    }

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    const resolved = resolveAppRole(profile?.role, user)
    const ceo = isCeoProfile(resolved)

    if (ceo) {
      setViewerRole('ceo')
      const { data: rpcRow, error: rpcErr } = await supabase.rpc('ceo_get_invoice', { p_id: id })
      let row: InvoiceRecord | null = null
      if (!rpcErr && rpcRow && typeof rpcRow === 'object' && rpcRow !== null && 'id' in (rpcRow as object)) {
        row = rpcRow as InvoiceRecord
      }
      if (!row) {
        const { data: d } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle()
        if (d) row = d as InvoiceRecord
      }
      if (row) {
        row = await attachJobTitleFromJob(row)
        setInvoice(row)
        setForbidden(false)
      } else {
        setInvoice(null)
        setForbidden(false)
      }
      setLoading(false)
      setRefreshing(false)
      return
    }

    const role = profile?.role === 'company' ? 'company' : 'freelancer'
    setViewerRole(role)

    const { data, error } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle()

    if (error || !data) {
      setInvoice(null)
      setForbidden(false)
      setLoading(false)
      setRefreshing(false)
      return
    }

    const row = data as InvoiceRecord
    const companyId = str(row.company_id)
    const freelancerId = str(row.freelancer_id)
    const allowed =
      (role === 'company' && companyId === user.id) ||
      (role === 'freelancer' && freelancerId === user.id)

    if (!allowed) {
      setForbidden(true)
      setInvoice(null)
    } else {
      setInvoice(await attachJobTitleFromJob(row))
      setForbidden(false)
    }
    setLoading(false)
    setRefreshing(false)
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load])
  )

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace('/(tabs)/invoices')
    }
  }

  const setInvoiceStatus = async (next: string) => {
    if (!id || typeof id !== 'string') return
    if (viewerRole === 'ceo') return
    setStatusBusy(true)
    const { error } = await supabase.from('invoices').update({ status: next }).eq('id', id)
    setStatusBusy(false)
    if (error) {
      Alert.alert('Update failed', error.message)
      return
    }
    setInvoice((prev) => (prev ? { ...prev, status: next } : prev))
    if (viewerRole === 'company' && next === 'paid' && typeof id === 'string') {
      void notifyExpoEvent({ kind: 'invoice', invoiceId: id, event: 'paid' })
    }
  }

  const deleteInvoice = () => {
    if (!id || typeof id !== 'string') return
    if (viewerRole === 'ceo') return
    if (deleteBusy) return
    Alert.alert(
      'Delete invoice',
      'Delete this invoice permanently? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleteBusy(true)
              const { error } = await supabase.from('invoices').delete().eq('id', id)
              setDeleteBusy(false)
              if (error) {
                Alert.alert('Delete failed', error.message)
                return
              }
              Alert.alert('Deleted', 'Invoice was removed.')
              router.replace('/(tabs)/invoices')
            })()
          },
        },
      ]
    )
  }

  const refreshInvoiceStatusOnce = useCallback(async (): Promise<string | null> => {
    if (!id || typeof id !== 'string') return null
    const { data, error } = await supabase
      .from('invoices')
      .select('status, received_at')
      .eq('id', id)
      .maybeSingle()
    if (error || !data) return null
    const row = data as { status?: string; received_at?: unknown }
    const nextStatus = String(row.status ?? '').toLowerCase() || null
    const nextReceived = row.received_at != null ? String(row.received_at).trim() : ''
    setInvoice((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(nextReceived ? { received_at: nextReceived } : {}),
      }
    })
    setLastPaymentCheckAt(new Date())
    return nextStatus
  }, [id])

  const markInvoiceReceived = () => {
    if (!id || typeof id !== 'string') return
    void (async () => {
      setReceivedBusy(true)
      try {
        const base = getCreaWebBaseUrl()
        if (!base) {
          Alert.alert(
            'Missing web URL',
            'Set EXPO_PUBLIC_CREA_WEB_URL in crea-app/.env.local, restart Expo with npx expo start --clear.'
          )
          return
        }
        const {
          data: { session },
        } = await supabase.auth.getSession()
        const token = session?.access_token
        if (!token) {
          Alert.alert('Session expired', 'Please sign in again.')
          return
        }
        const res = await fetch(`${base}/api/invoices/mark-received`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ invoiceId: id }),
        })
        const json = (await res.json().catch(() => ({}))) as {
          error?: string
          received_at?: string
          duplicate?: boolean
          ok?: boolean
        }
        if (!res.ok) {
          Alert.alert('Could not confirm receipt', json.error?.trim() || `Request failed (${res.status}).`)
          return
        }
        const ra = json.received_at?.trim()
        if (ra) {
          setInvoice((prev) => (prev ? { ...prev, received_at: ra } : prev))
        } else {
          await load()
        }
        if (json.duplicate !== true) {
          void notifyExpoEvent({ kind: 'invoice', invoiceId: id, event: 'receipt_confirmed' })
        }
      } catch (e) {
        Alert.alert('Receipt', e instanceof Error ? e.message : 'Something went wrong.')
      } finally {
        setReceivedBusy(false)
      }
    })()
  }

  const payWithStripe = () => {
    if (!id || typeof id !== 'string') return
    void (async () => {
      setPayBusy(true)
      try {
        const { data, error } = await fetchCreaApi<{ url?: string; clientSecret?: string }>(
          '/api/stripe/crea-pay/checkout',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ invoiceId: id, hosted: true }),
          }
        )
        const hostedUrl = data?.url?.trim()
        const base = getCreaWebBaseUrl()
        const payUrl = hostedUrl || (base ? `${base}/invoices?view=pay&invoice=${encodeURIComponent(id)}` : '')
        if (!payUrl) {
          Alert.alert('Payment', error || 'Stripe Checkout is not available right now.')
          return
        }
        await Linking.openURL(payUrl)
        setPaymentSyncPending(true)
        setPaymentSyncTimedOut(false)
        pollAttemptsRef.current = 0
      } catch (e) {
        Alert.alert('Payment', e instanceof Error ? e.message : 'Could not open Stripe.')
      } finally {
        setPayBusy(false)
      }
    })()
  }

    useEffect(() => {
    if (!paymentSyncPending) return
    const timer = setInterval(() => {
      void (async () => {
        pollAttemptsRef.current += 1
        const status = await refreshInvoiceStatusOnce()
        if (status === 'paid') {
          setPaymentSyncPending(false)
          setPaymentSyncTimedOut(false)
          Alert.alert('Payment confirmed', 'Invoice status is now paid.')
          return
        }
        if (pollAttemptsRef.current >= MAX_PAYMENT_SYNC_POLLS) {
          setPaymentSyncPending(false)
          setPaymentSyncTimedOut(true)
        }
      })()
    }, 5000)
    return () => clearInterval(timer)
  }, [paymentSyncPending, refreshInvoiceStatusOnce])

  useEffect(() => {
    if (!paymentSyncPending) return
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      void (async () => {
        const status = await refreshInvoiceStatusOnce()
        if (status === 'paid') {
          setPaymentSyncPending(false)
          setPaymentSyncTimedOut(false)
          Alert.alert('Payment confirmed', 'Invoice status is now paid.')
        }
      })()
    })
    return () => sub.remove()
  }, [paymentSyncPending, refreshInvoiceStatusOnce])

  useEffect(() => {
    const current = String(invoice?.status ?? '').toLowerCase()
    if (current === 'paid') {
      if (paymentSyncPending) setPaymentSyncPending(false)
      if (paymentSyncTimedOut) setPaymentSyncTimedOut(false)
    }
  }, [invoice?.status, paymentSyncPending, paymentSyncTimedOut])

  useEffect(() => {
    const otherId = viewerRole === 'freelancer' ? str(invoice?.company_id) : str(invoice?.freelancer_id)
    const jobId = str(invoice?.job_id)
    if (!otherId && !jobId) {
      setPartyName(null)
      setCeoClientName(null)
      setPartyAvatar(null)
      setDayRate(null)
      setShootStart(null)
      setShootEnd(null)
      return
    }
    let cancelled = false
    if (otherId) {
      void supabase
        .from('profiles')
        .select('name, avatar_url, day_rate_amount')
        .eq('id', otherId)
        .maybeSingle()
        .then(({ data }) => {
          if (cancelled || !data) return
          setPartyName((data.name || '').trim() || null)
          const avatar = typeof data.avatar_url === 'string' ? data.avatar_url.trim() : ''
          setPartyAvatar(/^https?:\/\//i.test(avatar) ? avatar : null)
          setDayRate(typeof data.day_rate_amount === 'number' ? data.day_rate_amount : null)
        })
    }
    if (viewerRole === 'ceo') {
      const companyId = str(invoice?.company_id)
      if (!companyId) {
        setCeoClientName(null)
      } else {
        void supabase
          .from('profiles')
          .select('name')
          .eq('id', companyId)
          .maybeSingle()
          .then(({ data }) => {
            if (cancelled || !data) return
            setCeoClientName((data.name || '').trim() || null)
          })
      }
    } else {
      setCeoClientName(null)
    }
    if (jobId) {
      void supabase
        .from('projects')
        .select('scheduling_start_date, scheduling_end_date')
        .eq('job_id', jobId)
        .limit(1)
        .then(({ data }) => {
          if (cancelled) return
          const row = data?.[0]
          const start = typeof row?.scheduling_start_date === 'string' ? row.scheduling_start_date : null
          const end = typeof row?.scheduling_end_date === 'string' ? row.scheduling_end_date : null
          if (start || end) {
            setShootStart(start)
            setShootEnd(end)
            return
          }
          void supabase
            .from('jobs')
            .select('start_date')
            .eq('id', jobId)
            .maybeSingle()
            .then(({ data: job }) => {
              if (cancelled) return
              setShootStart(typeof job?.start_date === 'string' ? job.start_date : null)
              setShootEnd(null)
            })
        })
    }
    return () => {
      cancelled = true
    }
  }, [invoice, viewerRole])

  const manualRefreshPaymentStatus = async () => {
    const next = await refreshInvoiceStatusOnce()
    if (next === 'paid') {
      setPaymentSyncTimedOut(false)
      Alert.alert('Payment confirmed', 'Invoice status is now paid.')
      return
    }
    Alert.alert('Still pending', 'Payment is still pending. Please check again shortly.')
  }

  if (loading) {
    return (
      <ScreenBackground glow>
        <SafeAreaView style={styles.safe} edges={['top']}>
          <View style={styles.topBar}>
            <IconButton
              accessibilityLabel="Back"
              onPress={goBack}
              icon={<ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
            />
            <Text style={styles.headerTitle} numberOfLines={1}>
              Invoice
            </Text>
          </View>
          <View style={styles.center}>
            <ActivityIndicator color={color.text} size="large" />
          </View>
        </SafeAreaView>
      </ScreenBackground>
    )
  }

  if (forbidden || !invoice) {
    return (
      <ScreenBackground glow>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.topBar}>
          <IconButton
            accessibilityLabel="Back"
            onPress={goBack}
            icon={<ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
          />
          <Text style={styles.headerTitle} numberOfLines={1}>
            Invoice
          </Text>
        </View>
        <View style={styles.missingWrap}>
          <Text style={styles.missingTitle}>
            {forbidden ? 'No access' : 'Invoice not found'}
          </Text>
          <Text style={styles.missingSub}>
            {forbidden
              ? 'This invoice isn’t linked to your account.'
              : 'This invoice doesn’t exist or was removed.'}
          </Text>
        </View>
      </SafeAreaView>
      </ScreenBackground>
    )
  }

  const status = String(invoice.status ?? '').toLowerCase()
  const invoiceNumber = derivedInvoiceNumber(invoice)
  const invoiceTitle = derivedInvoiceTitle(invoice)
  const versionNo = num(invoice.version_no) ?? 1
  const isLatest = invoice.is_latest !== false
  const receiptConfirmed = hasConfirmedReceipt(invoice)
  const canPayOnWeb = isLatest && receiptConfirmed
  const roleDisplay =
    str(invoice.invoice_role_label)?.trim() ||
    summarizeRoleLines(invoice.invoice_role_lines) ||
    str(invoice.description)?.trim() ||
    'Invoice'
  const counterpartyId = viewerRole === 'freelancer' ? str(invoice.company_id) : str(invoice.freelancer_id)
  const shootLabel = formatShootRange(shootStart, shootEnd)
  const scheduledDays = inclusiveDays(shootStart, shootEnd)
  const grossAmount = num(invoice.amount)
  const daysFromRate =
    dayRate != null && dayRate > 0 && grossAmount != null
      ? (() => {
          const count = grossAmount / dayRate
          return Number.isInteger(count) && count > 0 && count < 400 ? count : null
        })()
      : null
  const shootDays = scheduledDays ?? daysFromRate
  const rateMatches = shootDays != null && dayRate != null && grossAmount != null && Math.abs(shootDays * dayRate - grossAmount) < 1
  const rateLine =
    shootDays != null && dayRate != null && rateMatches
      ? `${shootDays} ${shootDays === 1 ? 'day' : 'days'} · ${money(dayRate, str(invoice.currency))} / day`
      : null
  const lineAmount =
    rateMatches && dayRate != null && shootDays != null
      ? `${shootDays} × ${money(dayRate, str(invoice.currency))}`
      : money(grossAmount, str(invoice.currency))
  const who = partyName || (viewerRole === 'company' ? 'Freelancer' : 'Client')
  const backTitle = invoiceTitle !== '—' ? invoiceTitle : 'Finance'
  const pdfShareName = invoicePdfShareFileName(invoiceNumber, invoice.id)
  const hasStoredPdf = Boolean(str(invoice.pdf_storage_path)?.trim())

  const invoicePdfHtml = () => {
    const who = partyName || (viewerRole === 'company' ? 'Freelancer' : 'Client')
    const amountLabel = money(num(invoice.amount), str(invoice.currency))
    const due = formatDate(str(invoice.due_date))
    return `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body style="font-family:-apple-system,Helvetica,sans-serif;background:#0a0a0a;color:#fff;padding:32px;">
      <p style="letter-spacing:2px;font-size:12px;color:#999;">INVOICE</p>
      <h1 style="color:#ffd45c;font-size:40px;margin:8px 0 16px;">${amountLabel}</h1>
      <p style="font-size:18px;margin:0 0 8px;">${who}</p>
      <p style="color:#bbb;margin:0 0 20px;">${roleDisplay}</p>
      <p style="margin:0 0 6px;">Project: ${invoiceTitle}</p>
      <p style="margin:0 0 6px;">Due: ${due}</p>
      <p style="margin:0;">Invoice no. ${invoiceNumber}</p>
    </body></html>`
  }

  const downloadInvoicePdf = () => {
    void (async () => {
      setPdfBusy('download')
      try {
        const file = await Print.printToFileAsync({ html: invoicePdfHtml() })
        const dest = `${FileSystem.cacheDirectory ?? ''}${pdfShareName}`
        await FileSystem.copyAsync({ from: file.uri, to: dest })
        const canShare = await Sharing.isAvailableAsync()
        if (!canShare) {
          Alert.alert('PDF', 'Saving to Files is not available on this device.')
          return
        }
        await Sharing.shareAsync(dest, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: pdfShareName,
        })
      } catch (e) {
        Alert.alert('PDF', e instanceof Error ? e.message : 'Could not save the invoice PDF.')
      } finally {
        setPdfBusy(null)
      }
    })()
  }

  const closeStoredPdf = () => {
    setStoredPdfOpen(false)
    setStoredPdfUrl(null)
    setStoredPdfError(null)
    setStoredPdfLoading(false)
  }

  const openStoredPdf = () => {
    if (!id || typeof id !== 'string' || pdfBusy) return
    void (async () => {
      setPdfBusy('open')
      setPdfRowError(null)
      const result = await fetchInvoicePdfUrl(id)
      setPdfBusy(null)
      if (!result.ok || !result.url) {
        setPdfRowError(result.error || 'Could not open the invoice PDF.')
        return
      }
      setStoredPdfUrl(result.url)
      setStoredPdfError(null)
      setStoredPdfLoading(true)
      setStoredPdfViewKey((key) => key + 1)
      setStoredPdfOpen(true)
    })()
  }

  const retryStoredPdf = () => {
    if (!id || typeof id !== 'string') return
    void (async () => {
      setStoredPdfLoading(true)
      setStoredPdfError(null)
      const result = await fetchInvoicePdfUrl(id)
      if (!result.ok || !result.url) {
        setStoredPdfLoading(false)
        setStoredPdfError(result.error || 'Could not open the invoice PDF.')
        return
      }
      setStoredPdfUrl(result.url)
      setStoredPdfViewKey((key) => key + 1)
    })()
  }

  const shareStoredPdf = () => {
    if (!id || typeof id !== 'string' || pdfBusy === 'download') return
    void (async () => {
      setPdfBusy('download')
      try {
        let url = storedPdfUrl
        if (!url) {
          const result = await fetchInvoicePdfUrl(id)
          if (!result.ok || !result.url) {
            setStoredPdfError(result.error || 'Could not share the invoice PDF.')
            return
          }
          url = result.url
          setStoredPdfUrl(url)
        }
        const dest = `${FileSystem.cacheDirectory ?? ''}${pdfShareName}`
        let downloaded = await FileSystem.downloadAsync(url, dest)
        if (downloaded.status !== 200) {
          const fresh = await fetchInvoicePdfUrl(id)
          if (!fresh.ok || !fresh.url) {
            setStoredPdfError(fresh.error || 'Could not share the invoice PDF.')
            return
          }
          url = fresh.url
          setStoredPdfUrl(url)
          downloaded = await FileSystem.downloadAsync(url, dest)
        }
        if (downloaded.status !== 200) {
          setStoredPdfError('Could not share the invoice PDF.')
          return
        }
        if (!(await Sharing.isAvailableAsync())) {
          setStoredPdfError('Saving to Files is not available on this device.')
          return
        }
        await Sharing.shareAsync(dest, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: pdfShareName,
        })
      } catch {
        setStoredPdfError('Could not share the invoice PDF.')
      } finally {
        setPdfBusy(null)
      }
    })()
  }

  const descriptionDisplay =
    str(invoice.description)?.trim() ||
    str(invoice.invoice_payment_info)?.trim() ||
    str(invoice.invoice_role_label)?.trim() ||
    summarizeRoleLines(invoice.invoice_role_lines) ||
    '—'

  const detailRows: { label: string; value: string }[] = [
    { label: 'Invoice no.', value: invoiceNumber },
    { label: 'Version', value: `v${versionNo}${isLatest ? ' (latest)' : ''}` },
    { label: 'Title', value: invoiceTitle },
    { label: 'Description', value: descriptionDisplay },
    { label: 'Due date', value: formatDate(str(invoice.due_date)) },
    { label: 'Created', value: formatDateTime(str(invoice.created_at)) },
    { label: 'Updated', value: formatDateTime(str(invoice.updated_at)) },
    ...(receiptConfirmed
      ? [{ label: 'Receipt confirmed', value: formatDateTime(str(invoice.received_at)) }]
      : []),
  ].filter((row) => row.value !== '—' || ['Title', 'Description', 'Invoice no.'].includes(row.label))

  const freelancerStatus = viewerRole === 'freelancer'
  const freelancerTone = freelancerInvoiceStatusTone(status)
  const statusTone = freelancerStatus
    ? freelancerTone.tone
    : status === 'paid'
      ? 'good'
      : status === 'overdue'
        ? 'warn'
        : 'neutral'
  const statusLabel = freelancerStatus
    ? freelancerInvoiceStatusLabel(status, invoice.received_at)
    : status === 'pending'
      ? 'Due'
      : invoiceStatusLabel(status)

  return (
    <ScreenBackground glow>
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <IconButton
          accessibilityLabel="Back"
          onPress={goBack}
          icon={<ChevronLeft size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
        />
        <Text style={styles.headerTitle} numberOfLines={1}>
          {backTitle}
        </Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: tabBarInset + space.section }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true)
              void load()
            }}
            tintColor={color.text}
          />
        }
      >
        <GlassCard>
          <CardHero
            kicker={
              <View style={styles.amountMeta}>
                <Text style={typeScale.label}>
                  {invoiceNumber}
                  {str(invoice.due_date) ? ` · Due ${formatDate(str(invoice.due_date))}` : ''}
                </Text>
                <StatusTag
                  label={statusLabel}
                  tone={statusTone}
                  dotColor={statusTone === 'neutral' ? color.textOnGlass : undefined}
                />
              </View>
            }
            hero={money(num(invoice.amount), str(invoice.currency))}
            heroLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            supportLabel={[who, roleDisplay].filter(Boolean).join(' · ') || undefined}
          />
        </GlassCard>
        {rateLine ? <Text style={styles.roleLine}>{rateLine}</Text> : null}

        <View style={styles.personCard}>
          {partyAvatar ? (
            <Image source={{ uri: partyAvatar }} style={styles.personPhoto} />
          ) : (
            <View style={styles.personAvatar}>
              <Text style={styles.personInitial}>{who.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.personName} numberOfLines={1}>
              {who}
            </Text>
            <Text style={styles.personRole} numberOfLines={1}>
              {roleDisplay}
              {invoiceTitle !== '—' ? ` · ${invoiceTitle}` : ''}
            </Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.lineItem}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.lineTitle}>{roleDisplay}</Text>
              {shootLabel ? <Text style={styles.lineSub}>{shootLabel}</Text> : null}
            </View>
            <Text style={styles.lineAmount}>{lineAmount}</Text>
          </View>
          <View style={styles.summaryLine}>
            <Text style={styles.summaryLabel}>Due</Text>
            <Text style={styles.summaryValue}>{formatDate(str(invoice.due_date))}</Text>
          </View>
          <TouchableOpacity
            style={styles.pdfInner}
            activeOpacity={0.75}
            disabled={pdfBusy === 'open'}
            onPress={() => {
              if (hasStoredPdf) openStoredPdf()
              else setPdfOpen(true)
            }}
            accessibilityRole="button"
            accessibilityLabel={hasStoredPdf ? 'Invoice PDF' : 'Invoice summary'}
          >
            <View style={styles.pdfFile}>
              <FileText size={16} color={color.textOnGlass} strokeWidth={ICON_STROKE} />
              <Text style={styles.pdfName} numberOfLines={1}>
                {hasStoredPdf ? 'Invoice PDF' : 'Invoice summary'}
              </Text>
            </View>
            {pdfBusy === 'open' ? (
              <ActivityIndicator color={color.text} />
            ) : hasStoredPdf ? (
              <Text style={styles.pdfMeta}>Open or share</Text>
            ) : null}
          </TouchableOpacity>
          {pdfRowError ? <Text style={styles.pdfError}>{pdfRowError}</Text> : null}
        </View>

        {viewerRole === 'company' && canPayOnWeb ? (
          <>
            <TouchableOpacity
              style={[styles.payButton, (payBusy || statusBusy) && styles.dim]}
              disabled={payBusy || statusBusy}
              onPress={payWithStripe}
            >
              {payBusy ? (
                <ActivityIndicator color={color.onAccent} />
              ) : (
                <Text style={styles.payButtonText}>Pay {money(grossAmount, str(invoice.currency))}</Text>
              )}
            </TouchableOpacity>
            <Text style={styles.payNote}>
              No platform cut. The {money(grossAmount, str(invoice.currency))} goes to {who}.
            </Text>
          </>
        ) : status === 'paid' ? (
          <Text style={styles.payNote}>
            {viewerRole === 'freelancer'
              ? `Paid. ${money(grossAmount, str(invoice.currency))} received from ${who}.`
              : viewerRole === 'company'
                ? `Paid. ${money(grossAmount, str(invoice.currency))} sent to ${who}.`
                : `Paid. ${money(grossAmount, str(invoice.currency))} from ${ceoClientName || 'Client'} to ${partyName || 'Freelancer'}.`}
          </Text>
        ) : null}

        {!isLatest ? (
          <Text style={styles.versionNotice}>
            This is an older invoice revision. A newer version exists and is used for payment.
          </Text>
        ) : null}

        <TouchableOpacity
          style={styles.detailsToggle}
          activeOpacity={0.75}
          onPress={() => setDetailsOpen((open) => !open)}
        >
          <Text style={styles.detailsToggleText}>{detailsOpen ? 'Hide details' : 'Details'}</Text>
        </TouchableOpacity>
        {detailsOpen
          ? detailRows.map((row) => (
              <View key={row.label} style={styles.row}>
                <Text style={styles.rowLabel}>{row.label}</Text>
                <Text style={styles.rowValue}>{row.value}</Text>
              </View>
            ))
          : null}

        {viewerRole === 'ceo' ? (
          <Text style={styles.ceoReadOnly}>CEO view — read only. Status changes stay with the company account.</Text>
        ) : null}

        {viewerRole === 'company' && (
          <View style={styles.actions}>
            {status === 'draft' && (
              <TouchableOpacity
                style={[styles.actionBtn, statusBusy && styles.dim]}
                disabled={statusBusy}
                onPress={() => setInvoiceStatus('pending')}
              >
                <Text style={styles.actionBtnText}>Send invoice (mark pending)</Text>
              </TouchableOpacity>
            )}
            {(status === 'pending' || status === 'overdue') && (
              <>
                {isLatest && !receiptConfirmed ? (
                  <>
                    <TouchableOpacity
                      style={[styles.actionBtnPrimary, (receivedBusy || statusBusy) && styles.dim]}
                      disabled={receivedBusy || statusBusy}
                      onPress={markInvoiceReceived}
                    >
                      {receivedBusy ? (
                        <ActivityIndicator color={color.onAccent} />
                      ) : (
                        <Text style={styles.actionBtnPrimaryText}>Confirm receipt</Text>
                      )}
                    </TouchableOpacity>
                    <Text style={styles.receiptHint}>
                      Confirm that you received this invoice. Then you can pay it with Stripe.
                    </Text>
                  </>
                ) : null}
                {!isLatest ? (
                  <Text style={styles.receiptHint}>
                    This is not the latest invoice version. Open the current version to confirm receipt and pay.
                  </Text>
                ) : null}
                {paymentSyncPending ? (
                  <Text style={styles.syncHint}>Waiting for payment confirmation on the website…</Text>
                ) : null}
                {paymentSyncTimedOut ? (
                  <View style={styles.syncCard}>
                    <Text style={styles.syncWarnTitle}>Payment still pending</Text>
                    <Text style={styles.syncWarnText}>
                      We could not confirm payment automatically yet. You can refresh status manually.
                    </Text>
                    <TouchableOpacity
                      style={[styles.actionBtn, styles.syncRefreshBtn]}
                      onPress={manualRefreshPaymentStatus}
                      disabled={statusBusy}
                    >
                      <Text style={styles.actionBtnText}>Refresh payment status</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
                {lastPaymentCheckAt ? (
                  <Text style={styles.syncMeta}>
                    Last checked: {lastPaymentCheckAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                ) : null}
                <TouchableOpacity
                  style={[styles.actionBtn, statusBusy && styles.dim]}
                  disabled={statusBusy}
                  onPress={() => setInvoiceStatus('paid')}
                >
                  <Text style={styles.actionBtnText}>Mark as paid (manual)</Text>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity
              style={[styles.deleteBtn, deleteBusy && styles.dim]}
              disabled={deleteBusy}
              onPress={deleteInvoice}
            >
              <Text style={styles.deleteBtnText}>{deleteBusy ? 'Deleting…' : 'Delete invoice'}</Text>
            </TouchableOpacity>
          </View>
        )}
        {viewerRole === 'freelancer' ? (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.deleteBtn, deleteBusy && styles.dim]}
              disabled={deleteBusy}
              onPress={deleteInvoice}
            >
              <Text style={styles.deleteBtnText}>{deleteBusy ? 'Deleting…' : 'Delete invoice'}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
      <Modal visible={pdfOpen} animationType="slide" transparent onRequestClose={() => setPdfOpen(false)}>
        <View style={styles.pdfModalBackdrop}>
          <View style={styles.pdfModalCard}>
            <View style={styles.pdfModalBar}>
              <Text style={styles.pdfModalTitle} numberOfLines={1}>
                Invoice summary
              </Text>
              <TouchableOpacity onPress={() => setPdfOpen(false)} hitSlop={8}>
                <Text style={styles.pdfModalClose}>Close</Text>
              </TouchableOpacity>
            </View>
            <WebView
              originWhitelist={['*']}
              source={{ html: invoicePdfHtml() }}
              style={styles.pdfWeb}
            />
            <TouchableOpacity
              style={[styles.pdfSaveBtn, pdfBusy === 'download' && styles.dim]}
              disabled={pdfBusy === 'download'}
              onPress={downloadInvoicePdf}
            >
              {pdfBusy === 'download' ? (
                <ActivityIndicator color={color.onAccent} />
              ) : (
                <Text style={styles.payButtonText}>Save to Files</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <Modal
        visible={storedPdfOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={closeStoredPdf}
      >
        <View style={[styles.storedPdfSafe, { paddingBottom: insets.bottom }]}>
          <View style={[styles.storedPdfBar, { paddingTop: insets.top }]}>
            <IconButton
              accessibilityLabel="Close"
              onPress={closeStoredPdf}
              icon={<X size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />}
            />
            <Text style={styles.storedPdfTitle} numberOfLines={1}>
              Invoice PDF
            </Text>
            <IconButton
              accessibilityLabel="Share"
              onPress={shareStoredPdf}
              disabled={pdfBusy === 'download' || Boolean(storedPdfError && !storedPdfUrl)}
              icon={
                pdfBusy === 'download' ? (
                  <ActivityIndicator color={color.text} />
                ) : (
                  <Share2 size={20} color={color.text} strokeWidth={ICON_STROKE} />
                )
              }
            />
          </View>
          {storedPdfError ? (
            <View style={styles.storedPdfErrorWrap}>
              <Text style={styles.pdfError}>{storedPdfError}</Text>
              <TouchableOpacity
                style={styles.storedPdfRetry}
                onPress={retryStoredPdf}
                accessibilityRole="button"
                accessibilityLabel="Try again"
              >
                <Text style={styles.storedPdfRetryText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : storedPdfUrl ? (
            <View style={styles.storedPdfBody}>
              <WebView
                key={storedPdfViewKey}
                originWhitelist={['*']}
                source={{ uri: storedPdfUrl }}
                style={styles.pdfWeb}
                onLoadStart={() => {
                  setStoredPdfLoading(true)
                }}
                onLoadEnd={() => {
                  setStoredPdfLoading(false)
                }}
                onError={() => {
                  setStoredPdfLoading(false)
                  setStoredPdfError('Could not open the invoice PDF.')
                }}
                onHttpError={() => {
                  setStoredPdfLoading(false)
                  setStoredPdfError('Could not open the invoice PDF.')
                }}
              />
              {storedPdfLoading ? (
                <View style={styles.storedPdfSpinner} pointerEvents="none">
                  <ActivityIndicator color={color.text} size="large" />
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.center}>
              <ActivityIndicator color={color.text} size="large" />
            </View>
          )}
        </View>
      </Modal>
    </SafeAreaView>
    </ScreenBackground>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    paddingHorizontal: space.screenX,
    paddingBottom: space.gap,
  },
  headerTitle: { ...typeScale.subScreenTitle, flex: 1 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: space.screenX, gap: space.section },
  amountMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
  },
  roleLine: { ...typeScale.caption },
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
  },
  personPhoto: { width: 44, height: 44, borderRadius: radius.pill },
  lineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  lineTitle: { ...typeScale.rowTitle, fontWeight: '600' },
  lineSub: { ...typeScale.caption, marginTop: 3 },
  lineAmount: { ...typeScale.button, color: color.text },
  pdfInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
    paddingVertical: space.rowY,
    minHeight: size.touch,
  },
  pdfError: { ...typeScale.caption, color: color.warn },
  pdfFile: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.gap },
  payButton: {
    minHeight: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.accent,
  },
  payButtonText: { ...typeScale.button, color: color.onAccent },
  payNote: { ...typeScale.caption, textAlign: 'center' },
  pdfModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: color.ground },
  pdfModalCard: {
    height: '88%',
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.block,
    borderTopRightRadius: radius.block,
    overflow: 'hidden',
  },
  pdfModalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
    paddingHorizontal: space.screenX,
    paddingTop: space.screenX,
    paddingBottom: space.group,
  },
  pdfModalTitle: { ...typeScale.rowTitle, flex: 1 },
  pdfModalClose: { ...typeScale.button, color: color.text },
  pdfWeb: { flex: 1, backgroundColor: color.ground },
  storedPdfSafe: { flex: 1, backgroundColor: color.ground },
  storedPdfBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.group,
    paddingHorizontal: space.screenX,
    paddingBottom: space.gap,
  },
  storedPdfTitle: { ...typeScale.subScreenTitle, flex: 1, textAlign: 'center' },
  storedPdfBody: { flex: 1 },
  storedPdfSpinner: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.ground,
  },
  storedPdfErrorWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: space.screenX,
    gap: space.group,
  },
  storedPdfRetry: { minHeight: size.touch, justifyContent: 'center', alignSelf: 'flex-start' },
  storedPdfRetryText: { ...typeScale.button, color: color.text },
  pdfSaveBtn: {
    marginHorizontal: space.screenX,
    marginBottom: space.sectionBreak,
    marginTop: space.group,
    minHeight: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.accent,
  },
  personAvatar: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  personInitial: { ...typeScale.rowTitle, fontWeight: '600', color: color.text },
  personName: { ...typeScale.rowTitle, fontWeight: '600' },
  personRole: { ...typeScale.rowMeta, marginTop: 2 },
  pdfName: { ...typeScale.rowMeta, flex: 1, color: color.text, fontWeight: '600' },
  pdfMeta: { ...typeScale.caption },
  summaryCard: { gap: 0 },
  summaryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.group,
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  summaryLabel: { ...typeScale.rowMeta },
  summaryValue: { ...typeScale.button, flex: 1, textAlign: 'right', color: color.text },
  detailsToggle: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  detailsToggleText: { ...typeScale.button, color: color.text },
  versionNotice: { ...typeScale.caption },
  row: {
    paddingVertical: space.rowY,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    gap: space.gap,
  },
  rowLabel: { ...typeScale.label },
  rowValue: { ...typeScale.body },
  missingWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: space.screenX, gap: space.group },
  missingTitle: { ...typeScale.subScreenTitle },
  missingSub: { ...typeScale.caption },
  actions: { gap: space.group },
  actionBtn: {
    minHeight: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fieldFill,
  },
  actionBtnText: { ...typeScale.button, color: color.text },
  actionBtnPrimary: {
    minHeight: 50,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.accent,
  },
  actionBtnPrimaryText: { ...typeScale.button, color: color.onAccent },
  deleteBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  deleteBtnText: { ...typeScale.button, color: color.warn },
  dim: { opacity: 0.55 },
  ceoReadOnly: { ...typeScale.caption },
  syncHint: { ...typeScale.caption },
  syncCard: { gap: space.gap },
  syncWarnTitle: { ...typeScale.rowTitle, color: color.warn },
  syncWarnText: { ...typeScale.caption },
  syncRefreshBtn: { alignSelf: 'stretch' },
  syncMeta: { ...typeScale.caption },
  receiptHint: { ...typeScale.caption },
})
