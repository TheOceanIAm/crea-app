import { creaApiBaseCandidates, getSessionAccessToken } from '@/lib/creaApiFetch'

export type InvoicePdfUrlResult = {
  ok: boolean
  url?: string
  path?: string
  expiresIn?: number
  missing?: boolean
  error?: string
}

const OPEN_ERROR = 'Could not open the invoice PDF.'

/** Signed URL for the stored invoice PDF. Do not log or persist the returned url. */
export async function fetchInvoicePdfUrl(invoiceId: string): Promise<InvoicePdfUrlResult> {
  const id = invoiceId.trim()
  if (!id) return { ok: false, missing: false, error: OPEN_ERROR }

  const token = await getSessionAccessToken()
  if (!token) return { ok: false, missing: false, error: 'Please sign in again.' }

  const candidates = creaApiBaseCandidates()
  if (!candidates.length) return { ok: false, missing: false, error: OPEN_ERROR }

  for (const base of candidates) {
    try {
      const res = await fetch(`${base}/api/invoices/${encodeURIComponent(id)}/pdf`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      })
      const json = (await res.json().catch(() => ({}))) as {
        url?: string
        path?: string
        expiresIn?: number
        code?: string
      }
      if (res.status === 404 && json.code === 'pdf_missing') {
        return { ok: false, missing: true, error: 'The invoice PDF is not available.' }
      }
      if (!res.ok) continue
      const url = typeof json.url === 'string' ? json.url.trim() : ''
      if (!url) return { ok: false, missing: false, error: OPEN_ERROR }
      return {
        ok: true,
        url,
        path: typeof json.path === 'string' ? json.path : '',
        expiresIn: typeof json.expiresIn === 'number' ? json.expiresIn : 0,
      }
    } catch {
      // Try the alternate host. Do not surface the request URL.
    }
  }

  return { ok: false, missing: false, error: OPEN_ERROR }
}

export function invoicePdfShareFileName(invoiceNumber: string, invoiceId: string): string {
  const raw = invoiceNumber && invoiceNumber !== '—' ? invoiceNumber : invoiceId
  const safe = raw.replace(/[^A-Za-z0-9._-]+/g, '')
  return `Invoice-${safe || invoiceId.replace(/[^A-Za-z0-9._-]+/g, '') || 'invoice'}.pdf`
}
