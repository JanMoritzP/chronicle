import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useStore } from '../store'
import { PagePicker } from './PagePicker'

/**
 * A line for the session page during play (Alt+S): it is added at the end of the newest session's page with the time
 * in front, without leaving the page that is open. Another page can be picked instead.
 */
export function SessionNoteDialog() {
  const open = useStore((s) => s.sessionNoteOpen)
  const wsId = useStore((s) => s.wsId)
  const [target, setTarget] = useState<{ id: string; title: string } | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const close = () => { useStore.getState().setUi({ sessionNoteOpen: false }); setErr('') }

  useEffect(() => {
    if (!open || !wsId) return
    setChoosing(false)
    api.sessions(wsId).then((list) => {
      const latest = [...list].filter((s) => s.pageId).sort((a, b) => b.playedOn.localeCompare(a.playedOn) || b.number - a.number)[0]
      if (latest?.pageId) setTarget((t) => t ?? { id: latest.pageId!, title: latest.pageTitle || latest.title })
      else setChoosing((c) => c || !target)
    }).catch(() => setChoosing(true))
    setTimeout(() => ref.current?.focus(), 0)
  }, [open, wsId])
  if (!open) return null

  const submit = async () => {
    if (!body.trim() || !target || busy) return
    setBusy(true)
    setErr('')
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    try {
      await api.appendToPage(target.id, body.trim().split(/\n+/).map((line, i) => ({
        type: 'paragraph',
        content: [...(i === 0 ? [{ type: 'text', text: time, marks: [{ type: 'bold' }] }, { type: 'text', text: ' ' }] : []), { type: 'text', text: line }],
      })))
      setBody('')
      close()
    } catch (e: any) {
      setErr(e.message || 'Could not add the note')
    } finally { setBusy(false) }
  }

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="dialog" role="dialog" aria-label="Note to the session page" onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <div className="row" style={{ padding: '14px 16px 0', gap: 8 }}>
          <b>Session note</b>
          <span className="muted grow ellipsis">{target ? <>Goes to the end of <b>{target.title || 'Untitled'}</b>, with the time</> : 'Pick the page it goes to'}</span>
          <button className="btn sm" onClick={() => setChoosing(!choosing)}>{choosing ? 'Keep this page' : 'Another page…'}</button>
        </div>
        {choosing && (
          <div style={{ padding: '8px 16px 0' }}>
            <PagePicker placeholder="Find the page for the notes…" onPick={(p) => { setTarget({ id: p.id, title: p.title }); setChoosing(false); ref.current?.focus() }} />
          </div>
        )}
        <textarea ref={ref} className="input" style={{ border: 0, boxShadow: 'none', minHeight: 110, resize: 'vertical', background: 'transparent', padding: '10px 16px' }}
          placeholder="The party bribed the harbour master with 40 gp…" aria-label="Note" value={body} onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() }} />
        <div className="row" style={{ padding: '8px 16px 14px', justifyContent: 'flex-end' }}>
          <button className="btn primary" disabled={busy || !body.trim() || !target} onClick={submit}>Add note <kbd style={{ marginLeft: 4 }}>Ctrl ↵</kbd></button>
        </div>
        {err && <div className="error" style={{ padding: '0 16px 12px' }}>{err}</div>}
      </div>
    </div>
  )
}

export function CaptureDialog() {
  const open = useStore((s) => s.captureOpen)
  const [body, setBody] = useState('')
  const [tags, setTags] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)
  const close = () => useStore.getState().setUi({ captureOpen: false })

  useEffect(() => { if (open) setTimeout(() => ref.current?.focus(), 0) }, [open])
  if (!open) return null

  const submit = async () => {
    if (!body.trim() || busy) return
    setBusy(true)
    setErr('')
    try {
      await useStore.getState().addZettel(body.trim(), tags.split(/[\s,]+/).map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean))
      setBody(''); setTags(''); close()
    } catch (e: any) {
      setErr(e.message || 'Could not save')
    } finally { setBusy(false) }
  }

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <div style={{ padding: '14px 16px 0' }}><b>Quick capture</b> <span className="muted">Goes to your zettelkasten inbox</span></div>
        <textarea ref={ref} className="input" style={{ border: 0, boxShadow: 'none', minHeight: 130, resize: 'vertical', background: 'transparent', padding: '10px 16px' }}
          placeholder="Any thought, name, idea…" value={body} onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() }} />
        <div className="row" style={{ padding: '8px 16px 14px' }}>
          <input className="input grow" placeholder="tags (space separated)" value={tags} onChange={(e) => setTags(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          <button className="btn primary" disabled={busy || !body.trim()} onClick={submit}>Save <kbd style={{ marginLeft: 4 }}>Ctrl ↵</kbd></button>
        </div>
        {err && <div className="error" style={{ padding: '0 16px 12px' }}>{err}</div>}
      </div>
    </div>
  )
}
