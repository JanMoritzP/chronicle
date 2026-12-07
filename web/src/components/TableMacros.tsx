import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { fillQueries, linesOf, queriesIn, resolveRefs, type Selected } from '../lib/macro'
import { useStore } from '../store'
import { sendTable, useTable } from '../tabletop/state'
import type { Macro } from '../types'
import { loadSheet } from './TableSheet'

// Saved chat lines. Each person keeps their own; the GM account can share one with everyone. A macro may ask questions
// (?{Bonus|0}) and use the selected token's numbers (@{selected|str_mod}); each line is then sent as a chat message.

/** The selected token as a macro sees it: its name, hit points, armor class and, if it has one, its sheet. */
async function selectedToken(): Promise<Selected | null> {
  const st = useTable.getState()
  const t = st.tokens.find((x) => x.id === st.selected[0])
  if (!t) return null
  const hp = t.data.hp as { value?: number; max?: number } | undefined
  const sheet = t.pageId ? (await loadSheet(t.pageId)).sheet : null
  return { name: t.name, hp: hp?.value, maxhp: hp?.max, ac: t.data.ac as number | undefined, sheet }
}

/** Keeps a chat message as one of the person's own macros, after asking what to call it. */
export async function saveMessageAsMacro(line: string) {
  const ws = useStore.getState().wsId
  if (!ws) return
  const name = await askText('Name of the macro', { label: 'Name', placeholder: 'Longsword attack', okLabel: 'Save' })
  if (!name?.trim()) return
  try { await api.createMacro(ws, { name: name.trim().slice(0, 60), text: line.slice(0, 2000), shared: false }); window.dispatchEvent(new Event('tt-macros')) } catch (e: any) { await alertDialog(e.message) }
}

/** Adds a line to the session notes: one page for the table, made the first time and added to after that (kept for this world in this browser). */
export async function addToSessionNotes(line: string): Promise<boolean> {
  const ws = useStore.getState().wsId
  if (!ws) return false
  const key = `tt-notes:${ws}`
  const para = { type: 'paragraph', content: [{ type: 'text', text: line.slice(0, 2000) }] }
  try {
    let id: string | null = null
    try { id = localStorage.getItem(key) } catch { /* no memory of it */ }
    if (id) {
      try {
        const p = await api.getPage(id, true)
        await api.patchPage(id, { content: { ...p.content, content: [...(p.content?.content ?? []), para] } })
        return true
      } catch { /* the page is gone: a new one is made */ }
    }
    const page = await useStore.getState().createPage({ title: `Session notes, ${new Date().toLocaleDateString()}`, content: { type: 'doc', content: [para] }, open: false })
    if (!page) return false
    try { localStorage.setItem(key, page.id) } catch { /* the next line makes another page */ }
    return true
  } catch (e: any) { await alertDialog(e.message ?? 'The notes could not be written.'); return false }
}

export async function runMacro(text: string) {
  const answers: Record<string, string> = {}
  for (const q of queriesIn(text)) {
    const hint = q.options.length > 1 ? `Choose one: ${q.options.join(', ')}` : undefined
    const a = await askText(q.prompt, { label: hint ?? 'Value', initial: q.options[0] ?? '', okLabel: 'Roll' })
    if (a === null) return
    answers[q.raw] = a.trim()
  }
  const { text: filled, missing } = resolveRefs(fillQueries(text, answers), await selectedToken())
  if (missing.length) { await alertDialog(`Select a token first, or check the name: ${missing.join(', ')}`); return }
  for (const line of linesOf(filled)) sendTable({ t: 'chat', text: line })
}

/**
 * The latest session from the table chat into its session page: the highlights (places, natural 20s and 1s, who went down),
 * then what happened, for the GM to turn into the story. The session of that day is made if there is none, and gets a page.
 */
export async function draftRecap() {
  const st = useStore.getState()
  const ws = st.wsId
  if (!ws) return
  try {
    const { lines, highlights = [], day } = await api.sessionRecap(ws, useTable.getState().tableId)
    if (!lines.length) { await alertDialog('There is nothing in the table chat to make a recap from yet.'); return }
    const [date, ...rest] = lines
    const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
    const head = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] })
    const body = [
      para('A first draft from the table chat. Keep what matters and rewrite the rest.'),
      ...(highlights.length ? [head(4, 'Highlights'), { type: 'bulletList', content: highlights.map((h) => ({ type: 'listItem', content: [para(h)] })) }] : []),
      head(4, 'What happened'),
      ...rest.map(para),
    ]
    // an older server does not say which day it was: a page of its own, as before
    if (!day) { await st.createPage({ title: `Session recap, ${date.replace(/^\w+day /, '')}`, content: { type: 'doc', content: body } }); return }
    let session = (await api.sessions(ws)).find((s) => s.playedOn === day)
    if (session?.pageId && !(await confirmDialog(`Add the recap from the table to the page of session ${session.number}?`, { title: 'Recap', okLabel: 'Add it' }))) return
    if (!session) session = await api.createSession(ws, { playedOn: day, createPage: true })
    let pageId = session.pageId
    if (!pageId) {
      const made = await st.createPage({ title: `Session ${session.number}${session.title ? `: ${session.title}` : ''}`, tags: ['session'], open: false })
      if (!made) return
      pageId = made.id
      await api.patchSession(session.id, { pageId })
    }
    await api.appendToPage(pageId, [head(3, 'From the table'), ...body])
    st.navigate({ type: 'page', id: pageId })
  } catch (e: any) { await alertDialog(e.message) }
}

export function MacroBar() {
  const wsId = useStore((s) => s.wsId)
  const owner = useStore((s) => s.user?.role === 'owner')
  const [list, setList] = useState<Macro[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Macro | 'new' | null>(null)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [shared, setShared] = useState(false)
  const load = () => { if (wsId) api.listMacros(wsId).then(setList).catch(() => setList([])) }
  useEffect(load, [wsId])
  useEffect(() => { window.addEventListener('tt-macros', load); return () => window.removeEventListener('tt-macros', load) })

  const edit = (m: Macro | 'new') => { setEditing(m); setName(m === 'new' ? '' : m.name); setText(m === 'new' ? '' : m.text); setShared(m === 'new' ? false : m.shared) }
  const save = async () => {
    if (!wsId || !name.trim() || !text.trim()) return
    try {
      if (editing === 'new') await api.createMacro(wsId, { name: name.trim(), text, shared })
      else if (editing) await api.patchMacro(editing.id, { name: name.trim(), text, shared })
      setEditing(null); load()
    } catch (e: any) { alertDialog(e.message) }
  }

  return (
    <div className="tt-macros">
      <div className="tt-dicebar" role="group" aria-label="Macros">
        {list.filter((m) => !m.name.includes('/')).map((m) => <button key={m.id} className="btn sm" title={m.text} draggable onDragStart={(e) => e.dataTransfer.setData('macro', m.id)} onClick={() => void runMacro(m.text)}>{m.name}</button>)}
        {[...new Set(list.filter((m) => m.name.includes('/')).map((m) => m.name.split('/')[0].trim()))].map((f) => (
          <details key={f} className="tt-macro-folder"><summary className="btn sm">{f}</summary>
            {list.filter((m) => m.name.startsWith(f + '/')).map((m) => <button key={m.id} className="btn sm" title={m.text} draggable onDragStart={(e) => e.dataTransfer.setData('macro', m.id)} onClick={() => void runMacro(m.text)}>{m.name.slice(f.length + 1).trim()}</button>)}
          </details>
        ))}
        <button className="btn sm ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Pencil size={12} /> Macros</button>
      </div>
      {open && (
        <div className="tt-form" role="region" aria-label="Edit macros">
          <ul className="tt-people">
            {list.map((m) => (
              <li key={m.id}>
                <span className="grow">{m.name}{m.shared ? <small className="muted"> shared</small> : null}</span>
                {(m.mine || owner) && <button className="btn ghost sm" aria-label={`Edit ${m.name}`} onClick={() => edit(m)}><Pencil size={12} /></button>}
                {(m.mine || owner) && <button className="btn ghost sm" aria-label={`Delete ${m.name}`} onClick={async () => { if (await confirmDialog(`Delete the macro “${m.name}”?`, { title: 'Delete macro', okLabel: 'Delete', danger: true })) { await api.deleteMacro(m.id).catch((e) => alertDialog(e.message)); load() } }}><Trash2 size={12} /></button>}
              </li>
            ))}
            {!list.length && <li className="muted">No macros yet.</li>}
          </ul>
          {!editing && <button className="btn sm" onClick={() => edit('new')}><Plus size={12} /> New macro</button>}
          {editing && (
            <>
              <input className="input" aria-label="Macro name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
              <textarea className="input" aria-label="Macro text" rows={4} maxLength={2000} placeholder={'/roll 1d20+@{selected|str_mod}+?{Bonus|0} attack\n/me swings'} value={text} onChange={(e) => setText(e.target.value)} />
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>One chat line per row. ?{'{'}Question|default{'}'} asks when it runs. @{'{'}selected|name{'}'}, hp, maxhp, ac, level, prof, str, str_mod and the other abilities come from the selected token.</p>
              {owner && <label className="tt-check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Share with everyone at the table</label>}
              <div className="tt-row">
                <button className="btn sm primary" disabled={!name.trim() || !text.trim()} onClick={save}>Save macro</button>
                <button className="btn sm" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- the hotbar ----------
// Ten slots along the bottom of the map, kept per world in this browser, each holding one macro. Keys 1 to 9 and 0 run them
// (a number given to another shortcut keeps that meaning).

export interface Slot { id: string; name: string; text: string }
const hotbarKey = (ws: string) => `tt-hotbar:${ws}`
export function loadHotbar(ws: string | null): (Slot | null)[] {
  const out: (Slot | null)[] = Array(10).fill(null)
  if (!ws) return out
  try {
    const saved = JSON.parse(localStorage.getItem(hotbarKey(ws)) ?? '[]')
    if (Array.isArray(saved)) saved.slice(0, 10).forEach((s, i) => { if (s && typeof s.id === 'string' && typeof s.text === 'string') out[i] = { id: s.id, name: String(s.name ?? ''), text: s.text } })
  } catch { /* an unreadable hotbar starts empty */ }
  return out
}
function saveHotbar(ws: string, slots: (Slot | null)[]) {
  try { localStorage.setItem(hotbarKey(ws), JSON.stringify(slots)) } catch { /* not kept */ }
  window.dispatchEvent(new Event('tt-hotbar'))
}
/** The slot a number key stands for: 1 is the first, 0 the tenth. */
export const slotOfKey = (key: string) => (/^[0-9]$/.test(key) ? (key === '0' ? 9 : Number(key) - 1) : -1)
/** Runs the macro in a slot; false when the slot is empty. */
export function runSlot(i: number): boolean {
  const s = loadHotbar(useStore.getState().wsId)[i]
  if (!s) return false
  void runMacro(s.text)
  return true
}

export function Hotbar({ taken }: { taken: string[] }) {
  const wsId = useStore((s) => s.wsId)
  const [slots, setSlots] = useState(() => loadHotbar(wsId))
  const [list, setList] = useState<Macro[] | null>(null)
  const [picking, setPicking] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  useEffect(() => {
    const read = () => setSlots(loadHotbar(wsId))
    read()
    window.addEventListener('tt-hotbar', read)
    return () => window.removeEventListener('tt-hotbar', read)
  }, [wsId])
  // a macro changed or deleted elsewhere is changed or taken off the bar too
  useEffect(() => {
    if (!wsId) return
    const load = () => api.listMacros(wsId).then((l) => {
      setList(l)
      const now = loadHotbar(wsId)
      const fresh = now.map((s) => { if (!s) return null; const m = l.find((x) => x.id === s.id); return m ? { id: m.id, name: m.name, text: m.text } : null })
      if (JSON.stringify(fresh) !== JSON.stringify(now)) saveHotbar(wsId, fresh)
    }).catch(() => setList([]))
    load()
    window.addEventListener('tt-macros', load)
    return () => window.removeEventListener('tt-macros', load)
  }, [wsId])
  if (!wsId) return null
  const put = (i: number, m: Macro | null) => { const next = [...slots]; next[i] = m ? { id: m.id, name: m.name, text: m.text } : null; saveHotbar(wsId, next); setPicking(null) }
  const label = (i: number) => (i === 9 ? '0' : String(i + 1))
  if (!slots.some(Boolean) && !list?.length) return null
  return (
    <div className="tt-hotbar-wrap">
      {picking !== null && (
        <ul className="tt-slot-pick" role="menu" aria-label={`Macros for slot ${label(picking)}`}>
          {(list ?? []).map((m) => <li key={m.id}><button className="btn ghost sm" role="menuitem" onClick={() => put(picking, m)}>{m.name}</button></li>)}
          {!list?.length && <li className="muted">No macros yet. Make one under Macros in the chat.</li>}
        </ul>
      )}
    <div className="tt-hotbar" role="toolbar" aria-label="Hotbar">
      {slots.map((s, i) => (
        <div key={i} className={`tt-slot${s ? '' : ' empty'}${over === i ? ' drop' : ''}`}
          onDragOver={(e) => { if ([...e.dataTransfer.types].includes('macro')) { e.preventDefault(); setOver(i) } }} onDragLeave={() => setOver(null)}
          onDrop={(e) => { e.preventDefault(); setOver(null); const m = list?.find((x) => x.id === e.dataTransfer.getData('macro')); if (m) put(i, m) }}>
          {!taken.includes(label(i)) && <kbd>{label(i)}</kbd>}
          {s
            ? <button className="btn sm" title={`${s.text}${taken.includes(label(i)) ? '' : ` (key ${label(i)})`}`} onClick={() => void runMacro(s.text)} onContextMenu={(e) => { e.preventDefault(); put(i, null) }} aria-label={`Run ${s.name}`}>{s.name.split('/').pop()?.trim()}</button>
            : <button className="btn sm ghost" aria-label={`Put a macro in slot ${label(i)}`} title="Put a macro here, or drag one here from the chat" onClick={() => setPicking(picking === i ? null : i)}>+</button>}
          {s && <button className="tt-slot-x" aria-label={`Take ${s.name} off the hotbar`} title="Take it off the hotbar" onClick={() => put(i, null)}>×</button>}
        </div>
      ))}
    </div>
    </div>
  )
}
