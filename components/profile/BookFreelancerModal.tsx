import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native'
import { ChevronDown, X } from 'lucide-react-native'
import { supabase } from '@/lib/supabase'
import { ICON_STROKE_LARGE } from '@/lib/iconTheme'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'
import { sendAvailabilityProjectInvite } from '@/lib/sendAvailabilityProjectInvite'
import { money, toMoneyNumber } from '@/lib/invoiceFormatting'
import { sortIsoDates } from '@/lib/availabilityBookingSelection'

type InviteTarget = { id: string; title: string }

function formatBookingCaps(iso: string): string {
  const d = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    .toUpperCase()
}

type Props = {
  visible: boolean
  onClose: () => void
  companyUserId: string
  freelancerId: string
  freelancerName: string
  freelancerAvatarUrl: string | null
  freelancerLetter: string
  dayRateAmount: unknown
  ratesCurrency: string | null
  selectedIsos: ReadonlySet<string>
  onInviteSent: (conversationId: string) => void
}

export function BookFreelancerModal({
  visible,
  onClose,
  companyUserId,
  freelancerId,
  freelancerName,
  freelancerAvatarUrl,
  freelancerLetter,
  dayRateAmount,
  ratesCurrency,
  selectedIsos,
  onInviteSent,
}: Props) {
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [targets, setTargets] = useState<InviteTarget[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [projectPickerOpen, setProjectPickerOpen] = useState(false)
  const [selectedTarget, setSelectedTarget] = useState<InviteTarget | null>(null)
  const [message, setMessage] = useState('')

  const sorted = useMemo(() => sortIsoDates(selectedIsos), [selectedIsos])
  const fromIso = sorted[0] ?? ''
  const toIso = sorted[sorted.length - 1] ?? ''
  const dayCount = sorted.length
  const rateNum = toMoneyNumber(dayRateAmount)
  const cur = ratesCurrency ?? 'EUR'
  const rateRightLabel =
    rateNum != null && rateNum > 0 ? `${money(rateNum, cur)} / day` : 'RATE TBD'
  const totalEst =
    rateNum != null && rateNum > 0 && dayCount > 0 ? toMoneyNumber(rateNum * dayCount) : null

  const showAvatar = Boolean(freelancerAvatarUrl && /^https?:\/\//i.test(freelancerAvatarUrl.trim()))

  const loadTargets = useCallback(async () => {
    setLoadError(null)
    setLoading(true)
    const { data: jobRows, error: jobsErr } = await supabase
      .from('jobs')
      .select('id, title')
      .eq('company_id', companyUserId)
      .eq('status', 'active')
      .order('created_at', { ascending: false })

    if (jobsErr) {
      setLoadError(jobsErr.message)
    }

    const mapped: InviteTarget[] = (jobRows ?? []).map((r) => ({
      id: String(r.id),
      title: String(r.title ?? '').trim() || 'Untitled job',
    }))

    setTargets(mapped)
    setSelectedTarget((prev) => {
      if (prev && mapped.some((x) => x.id === prev.id)) return prev
      return mapped[0] ?? null
    })
    setLoading(false)
  }, [companyUserId])

  useEffect(() => {
    if (!visible) {
      setMessage('')
      setProjectPickerOpen(false)
      return
    }
    void loadTargets()
  }, [visible, loadTargets])

  const onSend = async () => {
    if (!selectedTarget || sending || sorted.length === 0) return
    setSending(true)
    setLoadError(null)
    const userMsg = message.trim()
    const openDeepLink = `crea://jobs/${selectedTarget.id}`
    const r = await sendAvailabilityProjectInvite({
      freelancerId,
      projectId: selectedTarget.id,
      projectTitle: selectedTarget.title,
      openDeepLink,
      isoStartDate: fromIso,
      isoEndDate: toIso,
      selectedIsoDates: sorted,
      userMessage: userMsg || undefined,
    })
    setSending(false)
    if (r.ok) {
      onInviteSent(r.conversationId)
      onClose()
    } else {
      setLoadError('error' in r ? r.error : 'Could not send booking request')
    }
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={styles.backdropHit} onPress={onClose} />
        <KeyboardAvoidingView
          style={styles.centerBox}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
        >
          <View style={styles.card}>
            <View style={styles.sheetFill} pointerEvents="none" />
            <View style={styles.handle} />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.cardScroll}
            >
          <View style={styles.headerRow}>
            {showAvatar ? (
              <Image source={{ uri: freelancerAvatarUrl!.trim() }} style={styles.avatarImg} />
            ) : (
              <View style={styles.avatarRing}>
                <Text style={styles.avatarLetter}>{freelancerLetter}</Text>
              </View>
            )}
            <View style={styles.headerTextCol}>
              <Text style={styles.kicker}>Book freelancer</Text>
              <Text style={styles.nameSub}>{freelancerName.trim() || 'Freelancer'}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={14} accessibilityLabel="Close">
              <X size={20} color={color.text} strokeWidth={ICON_STROKE_LARGE} />
            </TouchableOpacity>
          </View>

          <View style={styles.dateBox}>
            <View style={styles.dateRow}>
              <View style={styles.dateCol}>
                <Text style={styles.fromToLbl}>From</Text>
                <Text style={styles.dateBig}>{fromIso ? formatBookingCaps(fromIso) : '—'}</Text>
              </View>
              <Text style={styles.arrow}>→</Text>
              <View style={styles.dateCol}>
                <Text style={styles.fromToLbl}>To</Text>
                <Text style={styles.dateBig}>{toIso ? formatBookingCaps(toIso) : '—'}</Text>
              </View>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.dayCountLbl}>
                {dayCount} day{dayCount === 1 ? '' : 's'}
                {sorted.length > 1 && fromIso !== toIso ? ' (range)' : ''}
              </Text>
              <Text style={styles.rateLbl}>{rateRightLabel}</Text>
            </View>
            {totalEst != null && totalEst > 0 && dayCount > 1 ? (
              <Text style={styles.totalEst}>≈ {money(totalEst, cur)} total ({dayCount} × day rate)</Text>
            ) : null}
          </View>

          <Text style={styles.fieldLbl}>Project</Text>
          {loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={color.textOnGlass} />
            </View>
          ) : targets.length === 0 ? (
            <View style={styles.emptyProj}>
              <Text style={styles.emptyProjText}>
                No active job postings yet. Publish a listing under Jobs first.
              </Text>
            </View>
          ) : (
            <>
              <TouchableOpacity
                style={styles.selectShell}
                onPress={() => setProjectPickerOpen((o) => !o)}
                activeOpacity={0.85}
              >
                <Text style={styles.selectText} numberOfLines={1}>
                  {selectedTarget ? selectedTarget.title : 'Select a project…'}
                </Text>
                <ChevronDown size={20} color={color.textMuted} strokeWidth={ICON_STROKE_LARGE} />
              </TouchableOpacity>
              {projectPickerOpen ? (
                <View style={styles.pickerList}>
                  <ScrollView style={styles.pickerScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                    {targets.map((p) => {
                      const active = selectedTarget?.id === p.id
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[styles.pickerRow, active && styles.pickerRowActive]}
                          onPress={() => {
                            setSelectedTarget(p)
                            setProjectPickerOpen(false)
                          }}
                        >
                          <Text style={styles.pickerRowText} numberOfLines={2}>
                            {p.title}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </>
          )}

          <Text style={styles.fieldLbl}>Message</Text>
          <TextInput
            style={styles.messageInput}
            multiline
            placeholder={`Hi ${freelancerName.trim() || 'there'}! We'd love to book you for…`}
            placeholderTextColor={color.textMuted}
            value={message}
            onChangeText={setMessage}
            textAlignVertical="top"
          />

          {loadError ? <Text style={styles.err}>{loadError}</Text> : null}

          <View style={styles.footerRow}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={sending}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sendBtn, (sending || !selectedTarget || sorted.length === 0) && styles.sendBtnDim]}
              onPress={() => void onSend()}
              disabled={sending || !selectedTarget || sorted.length === 0}
            >
              {sending ? (
                <ActivityIndicator color={color.onAccent} />
              ) : (
                <Text style={styles.sendBtnText}>Send Booking Request</Text>
              )}
            </TouchableOpacity>
          </View>
            </ScrollView>
        </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdropHit: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.6)' },
  centerBox: { flex: 1, justifyContent: 'flex-end' },
  card: {
    backgroundColor: color.ground,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    width: '100%',
    maxHeight: '88%',
    overflow: 'hidden',
  },
  sheetFill: { ...StyleSheet.absoluteFillObject, backgroundColor: color.fieldFill },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.lineOnGlass,
    marginTop: space.group,
  },
  cardScroll: { padding: space.cardPad, paddingBottom: space.section },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: space.rowY, marginBottom: space.section },
  avatarImg: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
  },
  avatarRing: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: radius.pill,
    backgroundColor: color.avatarFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: typeScale.subScreenTitle,
  headerTextCol: { flex: 1, minWidth: 0 },
  kicker: typeScale.label,
  nameSub: typeScale.rowMeta,
  dateBox: { borderRadius: radius.field, padding: space.rowY, marginBottom: space.section, backgroundColor: color.fieldFill },
  dateRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.gap },
  dateCol: { flex: 1, minWidth: 0 },
  fromToLbl: typeScale.caption,
  dateBig: { ...typeScale.rowTitle, marginTop: space.gap },
  arrow: { ...typeScale.rowTitle, color: color.textMuted },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.rowY,
    paddingTop: space.rowY,
    borderTopWidth: 1,
    borderTopColor: color.line,
  },
  dayCountLbl: typeScale.caption,
  rateLbl: { ...typeScale.rowTitle, color: color.text },
  totalEst: { ...typeScale.caption, marginTop: space.gap },
  fieldLbl: typeScale.label,
  selectShell: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.field,
    paddingHorizontal: space.rowY,
    minHeight: size.field,
    backgroundColor: color.fieldFill,
    marginBottom: space.gap,
  },
  selectText: { ...typeScale.body, flex: 1, marginRight: space.gap },
  pickerList: {
    maxHeight: 160,
    borderRadius: radius.field,
    marginBottom: space.section,
    overflow: 'hidden',
    backgroundColor: color.fieldFill,
  },
  pickerScroll: { maxHeight: 160 },
  pickerRow: { paddingVertical: space.rowY, paddingHorizontal: space.rowY, borderBottomWidth: 1, borderBottomColor: color.line },
  pickerRowActive: { backgroundColor: color.selectedFill },
  pickerRowText: typeScale.rowTitle,
  messageInput: {
    minHeight: 100,
    borderRadius: radius.field,
    padding: space.rowY,
    ...typeScale.body,
    marginBottom: space.section,
    backgroundColor: color.fieldFill,
  },
  footerRow: { flexDirection: 'row', gap: space.gap, alignItems: 'center' },
  cancelBtn: {
    flex: 1,
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.fieldFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { ...typeScale.button, color: color.text },
  sendBtn: {
    flex: 1,
    minWidth: 168,
    minHeight: size.button,
    borderRadius: radius.control,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDim: { opacity: 0.45 },
  sendBtnText: { ...typeScale.button, color: color.onAccent },
  err: { ...typeScale.caption, color: color.warn, marginBottom: space.gap },
  loadingRow: { paddingVertical: space.section, alignItems: 'center', marginBottom: space.rowY },
  emptyProj: { marginBottom: space.section },
  emptyProjText: { ...typeScale.caption, marginBottom: space.rowY },
})
