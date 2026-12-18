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
} from 'react-native'
import { WebView } from 'react-native-webview'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useFocusEffect } from '@react-navigation/native'
import { ChevronLeft, FileText } from 'lucide-react-native'
import * as Print from 'expo-print'
import * as Sharing from 'expo-sharing'
import * as FileSystem from 'expo-file-system'
import { supabase } from '@/lib/supabase'
import { fetchCreaApi } from '@/lib/creaApiFetch'
import { ICON_STROKE } from '@/lib/iconTheme'
import { isCeoProfile, resolveAppRole } from '@/lib/profileRole'
import { getCreaWebBaseUrl } from '@/lib/creaWeb'
import {
  formatDate,
  formatDateTime,
  money,
  invoiceStatusLabel,
} from '@/lib/invoiceFormatting'
import { notifyExpoEvent } from '@/lib/notifyExpoEvent'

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
  const [loading, setLoading] = useState(true)
  const [invoice, setInvoice] = useState<InvoiceRecord | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [viewerRole, setViewerRole] = useState<'company' | 'freelancer' | 'ceo' | null>(null)
  const [statusBusy, setStatusBusy] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [payBusy, setPayBusy] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [partyName, setPartyName] = useState<string | null>(null)
  const [partyAvatar, setPartyAvatar] = useState<string | null>(null)
  const [dayRate, setDayRate] = useState<number | null>(null)
  const [shootStart, setShootStart] = useState<string | null>(null)
  const [shootEnd, setShootEnd] = useState<string | null>(null)
  const [pdfBusy, setPdfBusy] = useState<'open' | 'download' | null>(null)
  const [pdfOpen, setPdfOpen] = useState(false)
  const [receivedBusy, setReceivedBusy] = useState(false)
  const [paymentSyncPending, setPaymentSyncPending] = useState(false)
  const [paymentSyncTimedOut, setPaymentSyncTimedOut] = useState(false)
  const [lastPaymentCheckAt, setLastPaymentCheckAt] = useState<Date | null>(null)
  const pollAttemptsRef = useRef(0)
  const MAX_PAYMENT_SYNC_POLLS = 20

  const load = useCallback(async () => {
    if (!id || typeof id !== 'string') {
      setLoading(false)
      return
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      setLoading(false)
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
      return
    }

    const role = profile?.role === 'company' ? 'company' : 'freelancer'
    setViewerRole(role)

    const { data, error } = await supabase.from('invoices').select('*').eq('id', id).maybeSingle()

    if (error || !data) {
      setInvoice(null)
      setForbidden(false)
      setLoading(false)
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
      <View style={styles.center}>
        <ActivityIndicator color="#ffd45c" size="large" />
      </View>
    )
  }

  if (forbidden || !invoice) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={goBack} hitSlop={12}>
            <ChevronLeft size={22} color="#ffd45c" strokeWidth={ICON_STROKE} />
            <Text style={styles.backLabel}>Back</Text>
          </TouchableOpacity>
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
  const pdfFileName = `${(invoiceTitle !== '—' ? invoiceTitle : invoiceNumber).replace(/[^A-Za-z0-9]+/g, '') || 'Invoice'}_Invoice.pdf`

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
        const dest = `${FileSystem.cacheDirectory ?? ''}${pdfFileName}`
        await FileSystem.copyAsync({ from: file.uri, to: dest })
        const canShare = await Sharing.isAvailableAsync()
        if (!canShare) {
          Alert.alert('PDF', 'Saving to Files is not available on this device.')
          return
        }
        await Sharing.shareAsync(dest, {
          mimeType: 'application/pdf',
          UTI: 'com.adobe.pdf',
          dialogTitle: pdfFileName,
        })
      } catch (e) {
        Alert.alert('PDF', e instanceof Error ? e.message : 'Could not save the invoice PDF.')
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

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={goBack} hitSlop={12}>
          <ChevronLeft size={22} color="#ffd45c" strokeWidth={ICON_STROKE} />
          <Text style={styles.backLabel} numberOfLines={1}>
            {backTitle}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.kicker}>Invoice</Text>
        <View style={styles.amountRow}>
          <Text style={styles.bigAmount}>{money(num(invoice.amount), str(invoice.currency))}</Text>
          <View style={[styles.outlinePill, status === 'paid' ? styles.outlinePaid : status === 'overdue' ? styles.outlineOverdue : styles.outlineDue]}>
            <Text style={[styles.outlinePillText, status === 'paid' ? styles.outlinePaidText : status === 'overdue' ? styles.outlineOverdueText : styles.outlineDueText]}>
              {status === 'pending' ? 'Due' : invoiceStatusLabel(status)}
            </Text>
          </View>
        </View>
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
          <TouchableOpacity style={styles.pdfInner} activeOpacity={0.75} onPress={() => setPdfOpen(true)}>
            <View style={styles.pdfFile}>
              <FileText size={16} color="rgba(255,255,255,0.7)" strokeWidth={ICON_STROKE} />
              <Text style={styles.pdfName} numberOfLines={1}>
                {pdfFileName}
              </Text>
            </View>
            <Text style={styles.pdfMeta}>Attached</Text>
          </TouchableOpacity>
        </View>

        {viewerRole === 'company' && canPayOnWeb ? (
          <>
            <TouchableOpacity
              style={[styles.payButton, (payBusy || statusBusy) && styles.dim]}
              disabled={payBusy || statusBusy}
              onPress={payWithStripe}
            >
              {payBusy ? (
                <ActivityIndicator color="#0a0a0a" />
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
            Paid. The {money(grossAmount, str(invoice.currency))} went to {who}.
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
                        <ActivityIndicator color="#0a0a0a" />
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
                {pdfFileName}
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
                <ActivityIndicator color="#0a0a0a" />
              ) : (
                <Text style={styles.payButtonText}>Save to Files</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0a0a0a' },
  center: { flex: 1, backgroundColor: '#0a0a0a', justifyContent: 'center', alignItems: 'center' },
  topBar: { paddingHorizontal: 12, paddingBottom: 8 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', maxWidth: '100%', paddingVertical: 8, paddingHorizontal: 8 },
  backLabel: { flexShrink: 1, color: '#ffd45c', fontSize: 16, fontWeight: '600' },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },
  kicker: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.4)',
    marginBottom: 8,
  },
  amountRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  roleLine: { marginTop: 8, fontSize: 14, color: 'rgba(255,255,255,0.55)', lineHeight: 20 },
  personCard: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#141414',
    padding: 14,
  },
  personPhoto: { width: 48, height: 48, borderRadius: 24 },
  lineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  lineTitle: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
  lineSub: { marginTop: 3, fontSize: 12, color: 'rgba(255,255,255,0.45)' },
  lineAmount: { fontSize: 15, fontWeight: '700', color: '#ffffff' },
  pdfInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 14,
    paddingBottom: 2,
  },
  pdfFile: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  payButton: {
    marginTop: 16,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    backgroundColor: '#ffd45c',
  },
  payButtonText: { color: '#0a0a0a', fontWeight: '800', fontSize: 16 },
  payNote: {
    marginTop: 12,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    color: 'rgba(255,255,255,0.55)',
  },
  pdfModalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.72)' },
  pdfModalCard: {
    height: '88%',
    backgroundColor: '#111111',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  pdfModalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
  },
  pdfModalTitle: { flex: 1, color: '#ffffff', fontSize: 15, fontWeight: '700' },
  pdfModalClose: { color: '#ffd45c', fontSize: 15, fontWeight: '700' },
  pdfWeb: { flex: 1, backgroundColor: '#0a0a0a' },
  pdfSaveBtn: {
    marginHorizontal: 16,
    marginBottom: 28,
    marginTop: 12,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: '#ffd45c',
  },
  outlinePill: {
    marginBottom: 6,
    borderRadius: 100,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  outlinePillText: { fontSize: 12, fontWeight: '700' },
  outlineDue: { borderColor: 'rgba(255,212,92,0.5)' },
  outlineDueText: { color: '#ffd45c' },
  outlinePaid: { borderColor: 'rgba(74,222,128,0.7)', backgroundColor: 'rgba(74,222,128,0.12)' },
  outlinePaidText: { color: '#4ade80' },
  outlineOverdue: { borderColor: 'rgba(255,107,107,0.7)' },
  outlineOverdueText: { color: '#ff6b6b' },
  personAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffd45c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  personInitial: { fontSize: 18, fontWeight: '800', color: '#0a0a0a' },
  personName: { fontSize: 16, fontWeight: '800', color: '#ffffff' },
  personRole: { marginTop: 2, fontSize: 13, color: 'rgba(255,255,255,0.5)' },
  pdfRow: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#141414',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  pdfName: { flex: 1, fontSize: 14, fontWeight: '600', color: '#ffffff' },
  pdfMeta: { fontSize: 12, fontWeight: '700', color: '#4ade80' },
  pdfAction: { fontSize: 14, fontWeight: '700', color: '#ffd45c' },
  summaryCard: {
    marginTop: 22,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    backgroundColor: '#141414',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 6,
  },
  summaryTitle: { fontSize: 17, fontWeight: '800', color: '#ffffff', lineHeight: 23 },
  summaryDivider: { height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 14 },
  summaryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  summaryLabel: { fontSize: 14, color: 'rgba(255,255,255,0.45)' },
  summaryValue: { flex: 1, textAlign: 'right', fontSize: 15, fontWeight: '700', color: '#ffffff' },
  detailsToggle: { alignSelf: 'flex-start', paddingVertical: 14 },
  detailsToggleText: { color: '#ffd45c', fontSize: 14, fontWeight: '700' },
  statusBadge: { borderRadius: 100, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 6 },
  bigAmount: { flex: 1, fontSize: 40, fontWeight: '900', color: '#ffd45c', letterSpacing: -0.5 },
  versionNotice: {
    marginTop: 14,
    fontSize: 12,
    color: 'rgba(255,212,92,0.8)',
    lineHeight: 18,
  },
  row: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  rowLabel: { fontSize: 11, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 },
  rowValue: { fontSize: 15, color: 'rgba(255,255,255,0.88)', lineHeight: 22 },
  missingWrap: { flex: 1, justifyContent: 'center', paddingHorizontal: 28 },
  missingTitle: { fontSize: 20, fontWeight: '800', color: '#ffffff', marginBottom: 10 },
  missingSub: { fontSize: 14, color: 'rgba(255,255,255,0.4)', lineHeight: 20 },
  actions: { marginTop: 24, gap: 12 },
  actionBtn: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.35)',
  },
  actionBtnText: { color: '#ffd45c', fontWeight: '700', fontSize: 15 },
  actionBtnPrimary: {
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    backgroundColor: '#ffd45c',
  },
  actionBtnPrimaryText: { color: '#0a0a0a', fontWeight: '800', fontSize: 15 },
  deleteBtn: {
    marginTop: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  deleteBtnText: { color: 'rgba(255,142,142,0.85)', fontWeight: '700', fontSize: 14 },
  dim: { opacity: 0.55 },
  ceoReadOnly: {
    marginTop: 20,
    fontSize: 12,
    color: 'rgba(255,255,255,0.4)',
    lineHeight: 18,
    fontStyle: 'italic',
  },
  paidHint: {
    marginTop: 2,
    fontSize: 12,
    color: 'rgba(255,255,255,0.4)',
    lineHeight: 18,
  },
  syncHint: {
    marginTop: -2,
    fontSize: 12,
    color: 'rgba(255,212,92,0.7)',
    lineHeight: 18,
  },
  syncCard: {
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,212,92,0.25)',
    backgroundColor: 'rgba(255,212,92,0.06)',
    padding: 12,
  },
  syncWarnTitle: { color: '#ffd45c', fontSize: 13, fontWeight: '800', marginBottom: 4 },
  syncWarnText: { color: 'rgba(255,255,255,0.65)', fontSize: 12, lineHeight: 17, marginBottom: 10 },
  syncRefreshBtn: { alignSelf: 'flex-start', width: '100%' },
  syncMeta: { marginTop: 2, fontSize: 11, color: 'rgba(255,255,255,0.35)' },
  flowHint: { marginTop: -2, fontSize: 12, color: 'rgba(255,255,255,0.45)', lineHeight: 18 },
  receiptHint: {
    marginTop: -4,
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    lineHeight: 18,
  },
  receiptOkHint: {
    fontSize: 12,
    color: 'rgba(255,212,92,0.85)',
    lineHeight: 18,
    fontWeight: '600',
  },
})
