import { FileUp, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { confirmDialog } from '../lib/dialog'
import type { SheetPdfStatus } from '../types'

// The blank 5e character sheet PDF that "Export as PDF" fills in. It is the publisher's document, so Chronicle does not ship it:
// the owner uploads a copy once for the whole server.

let cached: Promise<SheetPdfStatus> | null = null
const listeners = new Set<(s: SheetPdfStatus) => void>()
/** Whether the server has the blank sheet, asked once per visit and told again to every sheet when the owner changes it. */
function loadStatus(): Promise<SheetPdfStatus> {
  cached ??= api.sheetPdfStatus().catch(() => { cached = null; return { uploaded: false } })
  return cached
}
function setStatus(s: SheetPdfStatus) {
  cached = Promise.resolve(s)
  for (const l of listeners) l(s)
}

/** True when the blank sheet is on the server, false when not, null while that is not known yet. */
export function useSheetPdf(): boolean | null {
  const [ready, setReady] = useState<boolean | null>(null)
  useEffect(() => {
    const on = (s: SheetPdfStatus) => setReady(s.uploaded)
    listeners.add(on)
    void loadStatus().then(on)
    return () => { listeners.delete(on) }
  }, [])
  return ready
}

/** Owner only, in Settings: add, replace or remove the blank sheet. The file is checked here first, so a wrong PDF is never kept. */
export function SheetPdfSection() {
  const [status, setLocal] = useState<SheetPdfStatus | null>(null)
  const [busy, setBusy] = useState<'' | 'check' | 'remove'>('')
  const [err, setErr] = useState('')
  useEffect(() => { void loadStatus().then(setLocal) }, [])
  const done = (s: SheetPdfStatus) => { setStatus(s); setLocal(s) }

  const choose = async () => {
    const f = await new Promise<File | null>((resolve) => { const el = document.createElement('input'); el.type = 'file'; el.accept = '.pdf,application/pdf'; el.onchange = () => resolve(el.files?.[0] ?? null); el.oncancel = () => resolve(null); el.click() })
    if (!f) return
    setBusy('check'); setErr('')
    try {
      const { templateProblem } = await import('../lib/pdfSheet')
      const problem = await templateProblem(await f.arrayBuffer())
      if (problem) setErr(problem)
      else done(await api.uploadSheetPdf(f))
    } catch (e: any) { setErr(e.message) }
    setBusy('')
  }
  const remove = async () => {
    if (!(await confirmDialog('Nobody can export a character as PDF until a sheet is added again. Characters are not changed.', { title: 'Remove the blank character sheet?', okLabel: 'Remove', danger: true }))) return
    setBusy('remove'); setErr('')
    try { done(await api.deleteSheetPdf()) } catch (e: any) { setErr(e.message) }
    setBusy('')
  }

  return (
    <>
      <p className="muted" style={{ fontSize: 13 }}>
        <b>Export as PDF</b> on a 5e character sheet fills in the printable three-page character sheet. That PDF belongs to its publisher, so Chronicle does not come with it:
        add the fillable one (5E_CharacterSheet_Fillable.pdf) here once, and everyone on this server can export their characters.
      </p>
      {status && (
        <p style={{ fontSize: 13 }}>
          {status.uploaded
            ? <>Added {status.at ? new Date(status.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}{status.size ? `, ${Math.max(1, Math.round(status.size / 1024))} KB` : ''}.</>
            : <span className="muted">No sheet yet: the export button is hidden from everyone but you.</span>}
        </p>
      )}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn" disabled={!!busy || !status} onClick={() => void choose()}><FileUp size={14} style={{ verticalAlign: -2 }} /> {status?.uploaded ? 'Replace the sheet' : 'Add the sheet'}</button>
        {status?.uploaded && <button className="btn" disabled={!!busy} onClick={() => void remove()}><Trash2 size={14} style={{ verticalAlign: -2 }} /> Remove</button>}
      </div>
      {busy === 'check' && <div className="muted" style={{ marginTop: 8 }}>Checking the PDF…</div>}
      {err && <div className="error">{err}</div>}
    </>
  )
}
