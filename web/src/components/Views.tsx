import { WaitingNotices } from './WaitingNotices'
import { Check, Download, FilePlus2, Pencil, Plus, UserPlus, RotateCcw, Search, Sparkles, Trash2, Upload, X, Zap } from 'lucide-react'
import { usePrefs } from '../lib/prefs'
import { WorldClockBar } from './WorldClock'
import { Relic } from './Relic'
import { NextSessionPanel } from './NextSession'
import { PreviouslyOn } from './PreviouslyOn'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api'
import { BackupsSection } from './Backups'
import { SheetPdfSection } from './SheetPdf'
import { ago, unresolvedByName } from '../lib/data'
import { ACTION_LABELS, DEFAULT_BINDINGS, eventToCombo, prettyCombo, type Action } from '../lib/keys'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { FONTS, loadFonts, saveFonts, type FontPrefs } from '../fonts'
import { FontSelect } from './FontSelect'
import { linkHintsOn, setLinkHints } from '../editor/linkHints'
import { useStore } from '../store'
import { ATMOSPHERES, THEMES, allThemes, applyAtmosphere, applyAutoPair, applyTheme, atmosphereLevel, autoPair, customThemes, deleteCustomTheme, followWorldLook, ownTheme, saveCustomTheme, themeChoice, worldLook, type OwnCustom } from '../themes'
import { ThemeEditor, ThemePreview } from './ThemeEditor'
import { WorldLookOptions } from './WorldLook'
import { PageIcon } from './TypeIcon'
import { InviteLinks } from './InviteLinks'
import { WorldPeople } from './WorldPeople'
import { useIsGm, useCan } from '../lib/access'
import { useFeature } from '../lib/useFeature'
import { FeaturesSection } from './FeatureSettings'
import { PluginsSection } from './Plugins'
import { SystemPacks } from './SystemPacks'
import { Select } from './Select'
import type { PageMeta, Zettel } from '../types'

/** The page's words without its headings: the text joins every block with a line break, and a heading read straight into
 * the paragraph after it ("Overview A fishing town…") looks like a typo on a card. */
export function excerpt(p: PageMeta, max: number): string {
  const headings = new Set(p.outline.map((h) => h.text.trim()))
  // the starter todo ("Fill me") of a new page is a reminder, not its words
  const st = useStore.getState()
  const starter = (st.workspaces.find((w) => w.id === st.wsId)?.settings?.newPageTodo ?? 'Fill me').trim()
  return p.text.split('\n').map((l) => l.trim()).filter((l) => l && !headings.has(l) && l !== starter).join(' ').slice(0, max)
}

function PageCard({ p, lead = false }: { p: PageMeta; lead?: boolean }) {
  const navigate = useStore((s) => s.navigate)
  return (
    <div className={`card ${lead ? 'lead' : ''} ${p.portrait ? 'has-pic' : ''}`} data-page-id={p.id} onClick={() => navigate({ type: 'page', id: p.id })}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ type: 'page', id: p.id }) } }}
      tabIndex={0} role="button" aria-label={p.title || 'Untitled'}
      onAuxClick={(e) => { if (e.button === 1) navigate({ type: 'page', id: p.id }, { newTab: true }) }}>
      {p.portrait && <img className="card-pic" src={p.portrait} alt="" loading="lazy" />}
      <div className="title row" style={{ gap: 6 }}><PageIcon page={p} /> {p.title || 'Untitled'}</div>
      <p>{excerpt(p, lead ? 320 : 160) || 'Empty'}</p>
      <div className="card-foot">
        {p.tags.slice(0, 3).map((t) => <span key={t} className="chip">#{t}</span>)}
        <span className="muted card-time">{ago(p.updatedAt)}</span>
      </div>
    </div>
  )
}

/** Pages someone else changed since this person's last visit, with who changed them. */
function WhatsNewCard() {
  const on = useFeature('whatsnew')
  const news = usePrefs((s) => s.news)
  const pages = useStore((s) => s.data.pages)
  const navigate = useStore((s) => s.navigate)
  if (!on || !news?.since || !news.pages.length) return null
  const shown = news.pages.map((n) => ({ ...n, page: pages.find((p) => p.id === n.pageId) })).filter((n) => n.page)
  if (!shown.length) return null
  return (
    <section className="whats-new" aria-label="Changed since your last visit">
      <div className="row"><Sparkles size={16} /><b className="grow">Changed since your last visit</b><span className="muted" style={{ fontSize: 12 }}>{ago(news.since)}</span></div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {shown.slice(0, 12).map((n) => (
          <button key={n.pageId} className="chip" title={n.who.length ? `By ${n.who.join(', ')}` : undefined} onClick={() => navigate({ type: 'page', id: n.pageId })}>
            {n.page!.title || 'Untitled'}{n.who.length ? <span className="muted"> · {n.who[0]}{n.who.length > 1 ? ` +${n.who.length - 1}` : ''}</span> : null}
          </button>
        ))}
        {shown.length > 12 && <span className="muted">and {shown.length - 12} more</span>}
      </div>
    </section>
  )
}

export function HomeView() {
  const { data, user, workspaces, wsId } = useStore()
  const recent = useMemo(() => [...data.pages].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12), [data.pages])
  const missing = useMemo(() => [...unresolvedByName(data.links).entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 10), [data.links])
  const unprocessed = data.zettels.filter((z) => !z.processedAt).length
  const readOnly = user?.role === 'viewer'
  const canPages = useCan('pages'), canCharacters = useCan('characters'), canNotes = useCan('quicknotes')
  const zettelsOn = useFeature('zettels'), todosOn = useFeature('todos')
  const ws = workspaces.find((w) => w.id === wsId)
  if (!ws) return (
    <div className="view">
      <h1>Welcome</h1>
      <p className="muted">Create your first world to get started.</p>
      {!readOnly && <button className="btn primary" onClick={async () => { const n = await askText('New world', { label: 'World name', okLabel: 'Create' }); if (n?.trim()) useStore.getState().createWorkspace(n.trim()) }}>Create world</button>}
    </div>
  )
  const openTodos = data.pages.reduce((n, p) => n + (p.todos ?? 0), 0)
  const navigate = useStore.getState().navigate
  return (
    <div className="view home">
      <header className="home-head">
        <Relic initial={ws.name.trim().charAt(0).toUpperCase() || 'C'} />
        <h1>{ws.name}</h1>
        <div className="home-stats muted">
          <span>{data.pages.length} {data.pages.length === 1 ? 'page' : 'pages'}</span>
          {zettelsOn && <button type="button" className="link-btn" onClick={() => navigate({ type: 'zettels' })}>{unprocessed} unprocessed zettels</button>}
          {todosOn && <button type="button" className="link-btn" onClick={() => navigate({ type: 'todos' })}>{openTodos} open {openTodos === 1 ? 'todo' : 'todos'}</button>}
        </div>
        <div className="home-actions">
          {canPages && <button className="btn primary row" onClick={() => useStore.getState().createPage().catch((e) => alertDialog(e.message))}><FilePlus2 size={15} /> {readOnly ? 'Write a note' : 'Write a page'} <kbd className="kbd">Alt N</kbd></button>}
          {canCharacters && (readOnly || !canPages) && <button className="btn row" onClick={() => useStore.getState().createPage({ type: 'pc' }).catch((e) => alertDialog(e.message))}><UserPlus size={15} /> New character</button>}
          {canNotes && zettelsOn && <button className="btn row" onClick={() => useStore.getState().setUi({ captureOpen: true })}><Zap size={15} /> Capture a thought <kbd className="kbd">Alt C</kbd></button>}
          <button className="btn row" onClick={() => useStore.getState().setUi({ searchOpen: true, searchInitial: '' })}><Search size={15} /> Find anything <kbd className="kbd">Ctrl K</kbd></button>
        </div>
      </header>
      <div className="home-now">
        <WorldClockBar compact hideEmpty />
        <WaitingNotices />
        <NextSessionPanel compact />
        <PreviouslyOn compact />
        <WhatsNewCard />
      </div>
      {!data.pages.length && <p className="muted home-empty">Nothing here yet. Write your first page, or capture a quick thought and sort it out later.</p>}
      {recent.length > 0 && <><h3 className="home-h">Recently edited</h3><div className="grid home-grid">{recent.map((p, i) => <PageCard key={p.id} p={p} lead={i === 0} />)}</div></>}
      {missing.length > 0 && !readOnly && (
        <>
          <h3 className="home-h">Linked but not written yet</h3>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {missing.map(([name, from]) => (
              <button key={name} className="chip" onClick={() => useStore.getState().createPageFromName(name).then((p) => p && useStore.getState().navigate({ type: 'page', id: p.id }))}>
                {name} · {from.size}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function TagView({ tag }: { tag: string }) {
  const pages = useStore((s) => s.data.pages)
  const list = pages.filter((p) => p.tags.some((t) => t === tag || t.startsWith(`${tag}/`)))
  const writes = useStore((s) => s.user?.role !== 'viewer')
  const rename = async () => {
    const to = await askText('Rename or merge tag', { label: `New name for #${tag}. Tags under it move along. A name already in use merges the two.`, initial: tag, okLabel: 'Rename' })
    const name = to?.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-')
    if (!name || name === tag) return
    const st = useStore.getState()
    try {
      const r = await api.renameTag(st.wsId!, tag, name)
      await st.refresh()
      st.navigate({ type: 'tag', tag: name })
      if (r.skipped) alertDialog(`${r.skipped} ${r.skipped === 1 ? 'page keeps' : 'pages keep'} #${tag}: you can not change ${r.skipped === 1 ? 'it' : 'them'}.`, 'Some pages kept the old name')
    } catch (e: any) { alertDialog(e.message ?? String(e)) }
  }
  return (
    <div className="view">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow">#{tag}</h1>
        {writes && list.length > 0 && <button className="btn sm" onClick={rename}><Pencil size={14} /> Rename or merge</button>}
      </div>
      <div className="grid">{list.map((p) => <PageCard key={p.id} p={p} />)}</div>
      {!list.length && <p className="muted">No pages with this tag.</p>}
    </div>
  )
}

export function ZettelView() {
  const { data } = useStore()
  const canNotes = useCan('quicknotes')
  const [showDone, setShowDone] = useState(false)
  const [draft, setDraft] = useState('')
  const list = data.zettels.filter((z) => showDone || !z.processedAt)

  const promote = async (z: Zettel) => {
    const first = z.body.split('\n')[0].slice(0, 80)
    const title = await askText('Make page from zettel', { label: 'Title for the new page', initial: first, okLabel: 'Create' })
    if (title === null) return
    const content = { type: 'doc', content: z.body.split('\n').map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' })) }
    await useStore.getState().createPage({ title: title.trim() || first, content, tags: z.tags, sourceZettelId: z.id })
  }
  const toggle = async (z: Zettel) => {
    const processed = !z.processedAt
    useStore.getState().updateZettelLocal(z.id, { processedAt: processed ? Date.now() : null })
    await api.patchZettel(z.id, { processed })
  }
  const remove = async (z: Zettel) => {
    if (!(await confirmDialog('Delete this zettel?', { okLabel: 'Delete', danger: true }))) return
    useStore.getState().removeZettelLocal(z.id)
    await api.deleteZettel(z.id)
  }
  return (
    <div className="view">
      <h1>Zettelkasten</h1>
      {/* quick notes are each person's own, so a player who only reads the world keeps them too, if a GM lets them */}
      {canNotes && <div className="row" style={{ marginBottom: 16, alignItems: 'flex-start' }}>
        <textarea className="input" rows={2} placeholder="Capture a thought… (Ctrl+Enter to save)" aria-label="Capture a thought" value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && draft.trim()) { useStore.getState().addZettel(draft.trim(), []); setDraft('') } }} />
        <button className="btn primary" disabled={!draft.trim()} onClick={() => { useStore.getState().addZettel(draft.trim(), []); setDraft('') }}>Add</button>
      </div>}
      <label className="row muted" style={{ marginBottom: 12 }}><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show processed zettels</label>
      <div style={{ display: 'grid', gap: 8 }}>
        {list.map((z) => {
          const page = z.pageId ? data.pages.find((p) => p.id === z.pageId) : null
          return (
            <div key={z.id} className={`zettel ${z.processedAt ? 'done' : ''}`}>
              <p>{z.body}</p>
              <div className="row muted" style={{ fontSize: 12.5 }}>
                <span>{ago(z.createdAt)}</span>
                {z.tags.map((t) => <span key={t} className="chip">#{t}</span>)}
                {page && <a data-page-id={page.id} style={{ cursor: 'pointer' }} onClick={() => useStore.getState().navigate({ type: 'page', id: page.id })}>→ {page.title || 'Untitled'}</a>}
                <span className="grow" />
                {!z.pageId && <button className="btn sm" onClick={() => promote(z)}>Make page</button>}
                <button className="icon-btn" title={z.processedAt ? 'Mark unread' : 'Mark as read'} onClick={() => toggle(z)}>{z.processedAt ? <RotateCcw size={15} /> : <Check size={15} />}</button>
                <button className="icon-btn" title="Delete" onClick={() => remove(z)}><X size={15} /></button>
              </div>
            </div>
          )
        })}
        {!list.length && <p className="muted">Inbox zero. {data.zettels.length ? 'Tick “show processed” to see old zettels.' : 'Capture anything with Alt+C.'}</p>}
      </div>
    </div>
  )
}

export function TrashView() {
  const wsId = useStore((s) => s.wsId)!
  const [items, setItems] = useState<any[]>([])
  const load = () => api.trash(wsId).then(setItems)
  useEffect(() => { load() }, [wsId])
  const readOnly = useStore((s) => s.user?.role === 'viewer')
  return (
    <div className="view">
      <h1>Trash</h1>
      {readOnly && <p className="muted">Pages you made yourself can be brought back or deleted for good here.</p>}
      <table className="simple"><tbody>
        {items.map((p) => (
          <tr key={p.id}>
            <td>{p.title || 'Untitled'}</td>
            <td className="muted">deleted {ago(p.deletedAt)}</td>
            <td style={{ textAlign: 'right' }}>
              {(!readOnly || p.mine) && <>
                <button className="btn sm" onClick={async () => { await api.restorePage(p.id); await useStore.getState().refresh(); load() }}>Restore</button>{' '}
                <button className="btn sm danger" onClick={async () => { if (await confirmDialog('This page is deleted forever.', { title: 'Delete forever?', okLabel: 'Delete', danger: true })) { await api.purgePage(p.id); load() } }} title="Delete forever" aria-label="Delete forever"><Trash2 size={13} /></button>
              </>}
            </td>
          </tr>
        ))}
      </tbody></table>
      {!items.length && <p className="muted">Trash is empty.</p>}
    </div>
  )
}

function KeyEditor({ action }: { action: Action }) {
  const bindings = useStore((s) => s.bindings)
  const [rec, setRec] = useState(false)
  const set = (list: string[]) => useStore.getState().setBindings({ ...bindings, [action]: list })
  useEffect(() => {
    if (!rec) return
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') return setRec(false)
      const c = eventToCombo(e)
      if (!c) return
      set([...new Set([...bindings[action], c])])
      setRec(false)
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [rec, bindings])
  return (
    <tr>
      <td>{ACTION_LABELS[action]}</td>
      <td>
        {bindings[action].map((c) => (
          <span key={c} className="chip" style={{ marginRight: 4 }}>{prettyCombo(c)} <button onClick={() => set(bindings[action].filter((x) => x !== c))}>×</button></span>
        ))}
        <button className="btn sm" onClick={() => setRec(true)}>{rec ? 'Press keys… (Esc cancels)' : '+ Add'}</button>
        {JSON.stringify(bindings[action]) !== JSON.stringify(DEFAULT_BINDINGS[action]) && <button className="btn sm ghost" onClick={() => set(DEFAULT_BINDINGS[action])}>Reset</button>}
      </td>
    </tr>
  )
}

function SharedPages() {
  const wsId = useStore((s) => s.wsId)!
  const readOnly = useStore((s) => s.user?.role === 'viewer')
  const [rows, setRows] = useState<{ token: string; pageId: string; title: string }[]>([])
  const load = () => api.shares(wsId).then(setRows).catch(() => {})
  useEffect(() => { load() }, [wsId])
  return (
    <>
      {!rows.length && <p className="muted" style={{ fontSize: 13 }}>Nothing is shared. Use a page’s … menu → Share publicly.</p>}
      <table className="simple"><tbody>
        {rows.map((r) => (
          <tr key={r.token}>
            <td><a style={{ cursor: 'pointer' }} onClick={() => useStore.getState().navigate({ type: 'page', id: r.pageId })}>{r.title || 'Untitled'}</a></td>
            <td className="muted" style={{ fontSize: 12 }}>{location.origin}/s/{r.token}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <button className="btn sm" onClick={() => navigator.clipboard?.writeText(`${location.origin}/s/${r.token}`)}>Copy link</button>
              {!readOnly && <> <button className="btn sm danger" onClick={async () => { await api.unshare(r.pageId); load() }}>Stop</button></>}
            </td>
          </tr>
        ))}
      </tbody></table>
    </>
  )
}

function PasswordForm() {
  const [f, setF] = useState({ current: '', next: '', again: '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const submit = async () => {
    if (f.next !== f.again) return setMsg({ ok: false, text: 'The two new passwords differ' })
    try { await api.changePassword(f.current, f.next); setF({ current: '', next: '', again: '' }); setMsg({ ok: true, text: 'Password changed. Other devices were logged out.' }) }
    catch (e: any) { setMsg({ ok: false, text: e.message }) }
  }
  return (
    <>
      <h3 className="muted">Change my password</h3>
      <form className="row" style={{ flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input className="input" style={{ width: 170 }} type="password" autoComplete="current-password" placeholder="current password" aria-label="Current password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <input className="input" style={{ width: 170 }} type="password" autoComplete="new-password" placeholder="new (8+)" aria-label="New password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        <input className="input" style={{ width: 170 }} type="password" autoComplete="new-password" placeholder="new again" aria-label="New password confirmation" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} />
        <button className="btn" disabled={!f.current || !f.next}>Change</button>
      </form>
      {msg && <div className={msg.ok ? 'muted' : 'error'} style={{ marginTop: 6 }}>{msg.text}</div>}
    </>
  )
}

function FontPicker({ label, value, first, omit, onChange }: { label: string; value: string; first?: { id: string; name: string }[]; omit?: string[]; onChange: (v: string) => void }) {
  const known = FONTS.some((f) => f.id === value) || first?.some((e) => e.id === value)
  const [custom, setCustom] = useState(!known)
  return (
    <div className="field" style={{ minWidth: 230 }}>
      <span>{label}</span>
      <FontSelect label={label} value={custom ? '__custom' : value} first={first} omit={omit} custom onChange={(v) => {
        if (v === '__custom') { setCustom(true); onChange(known ? '' : value) } else { setCustom(false); onChange(v) }
      }} />
      {custom && <input className="input" style={{ marginTop: 4 }} value={value} placeholder='e.g. "Fira Sans", Arial' onChange={(e) => onChange(e.target.value)} />}
    </div>
  )
}

function FontSettings() {
  const [p, setP] = useState<FontPrefs>(loadFonts)
  const [hints, setHints] = useState(linkHintsOn)
  const set = (patch: Partial<FontPrefs>) => { const n = { ...p, ...patch }; setP(n); saveFonts(n) }
  return (
    <>
      <h3 className="muted" style={{ marginTop: 28 }}>Font</h3>
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 16 }}>
        <FontPicker label="Interface" value={p.ui} onChange={(v) => set({ ui: v })} />
        <FontPicker label="Page text" value={p.body} first={[{ id: 'system', name: "Default (the world's font)" }, { id: 'same', name: 'Same as interface' }]} omit={['system']} onChange={(v) => set({ body: v })} />
        <label className="field" style={{ width: 200 }}>
          <span>Text size: {p.size}%</span>
          <input type="range" min={80} max={140} step={5} value={p.size} onChange={(e) => set({ size: Number(e.target.value) })} />
        </label>
      </div>
      <p className="font-sample muted">The quick brown fox jumps over the lazy dog. 0123456789</p>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 0 }}>The fonts in the groups come with Chronicle and work offline. Custom names must be installed on this device. Stored per device, not per account. A GM can give a world its own fonts (World settings); the default page text follows them.</p>
      <h3 className="muted" style={{ marginTop: 28 }}>Writing</h3>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={hints} onChange={(e) => { setLinkHints(e.target.checked); setHints(e.target.checked) }} />
        Underline the names of other pages that are not linked yet (click one to link it). Takes effect when a page is opened again.
      </label>
    </>
  )
}

// The desktop app adds this token to its user agent; its window opens the address below to start an update check (see electron/main.js).
const IN_DESKTOP_APP = /ChronicleDesktop\//.test(navigator.userAgent)

function DesktopSettings() {
  if (!IN_DESKTOP_APP) return null
  return (
    <>
      <p>
        <button className="btn sm" onClick={() => window.open('chronicle-desktop://check-updates')}>Check for updates</button>
        <span className="muted" style={{ fontSize: 13, marginLeft: 8 }}>The app also looks by itself a few seconds after it starts and every six hours.</span>
      </p>
    </>
  )
}

function WorldOptions({ id }: { id: string }) {
  const world = useStore((s) => s.workspaces.find((w) => w.id === id))
  const gm = useIsGm()
  const readOnly = useStore((s) => s.user?.role === 'viewer')
  const owner = useStore((s) => s.account?.role === 'owner')
  const saved = world?.settings?.newPageTodo ?? 'Fill me'
  const [text, setText] = useState(saved)
  useEffect(() => setText(saved), [id, saved])
  if (!world) return null
  const save = () => {
    if (text === saved) return
    useStore.getState().setWorldSettings(id, { newPageTodo: text.trim() }).catch((e) => alertDialog(e.message))
  }
  return (
    <div style={{ marginTop: 14 }}>
      <label className="field" style={{ maxWidth: 420 }}>
        <span>Todo every new page starts with</span>
        <input className="input" value={text} disabled={readOnly} placeholder="Fill me" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Added to each new page in “{world.name}”. Leave it empty to start pages without one.</p>
      <label className="field" style={{ maxWidth: 420, marginTop: 14 }}>
        <span>Rules</span>
        <Select className="input" value={world.settings?.system ?? '5e'} disabled={readOnly} onChange={(v) => useStore.getState().setWorldSettings(id, { system: v as '5e' | '5e-2024' | 'pf2e' }).catch((e) => alertDialog(e.message))}>
          <option value="5e">D&amp;D 5e, 2014 rules</option>
          <option value="5e-2024">D&amp;D 5e, 2024 rules</option>
          <option value="pf2e">Pathfinder 2e</option>
        </Select>
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Decides how the tabletop rates a fight (XP thresholds and a multiplier in 5e 2014, an XP budget in 5e 2024, threat levels by creature level in Pathfinder 2e), how a roll against a difficulty class is read (success and failure, or four degrees), and which creature sheets and conditions are offered.</p>
      {gm && (
        <>
          <label className="row" style={{ marginTop: 14, gap: 8 }}>
            <input type="checkbox" checked={!!world.settings?.sharedOnly}
              onChange={(e) => useStore.getState().setWorldSettings(id, { sharedOnly: e.target.checked }).catch((err) => alertDialog(err.message))} />
            Players see only what is shared with them
          </label>
          <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>When on, a player sees a page or folder only if you opened it to them (Who can see this…), they play the character or they made it themselves. Leave it off and players read everything that is not hidden.</p>
        </>
      )}
      {gm && <WorldLookOptions id={id} />}
      <SystemPacks id={id} owner={owner} active={world.settings?.pack} />
      {owner && <div style={{ marginTop: 18 }}><InviteLinks id={id} name={world.name} on={!!world.settings?.invites} /></div>}
      {owner && (
        <p style={{ marginTop: 14 }}>
          <button className="btn sm danger" onClick={async () => {
            if (!(await confirmDialog(`Delete the world “${world.name}”? Its pages, maps, templates and everything else in it disappear from the app. Export it first if you may want it back.`, { okLabel: 'Delete world', danger: true }))) return
            useStore.getState().deleteWorkspace(id).catch((e) => alertDialog(e.message))
          }}>Delete this world</button>
        </p>
      )}
    </div>
  )
}

function AccountsSection() {
  const user = useStore((s) => s.user)
  const [users, setUsers] = useState<any[]>([])
  const [form, setForm] = useState({ username: '', password: '', role: 'viewer' })
  const [msg, setMsg] = useState('')
  const loadUsers = () => api.users().then(setUsers)
  useEffect(() => { loadUsers() }, [])
  return (
    <>
      <p className="muted" style={{ fontSize: 13, margin: '0 0 8px' }}>New accounts can open every world. To limit a person to some worlds, use the admin dashboard.</p>
      <table className="simple"><tbody>
        {users.map((u) => (
          <tr key={u.id}><td>{u.username}</td><td className="muted">{u.role}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{u.id !== user!.id && <button className="btn sm" onClick={async () => { const p = await askText(`New password for ${u.username}`, { label: '8+ characters. They will be logged out everywhere.', okLabel: 'Set password' }); if (p) { try { await api.setUserPassword(u.id, p); alertDialog('Password set.') } catch (e: any) { alertDialog(e.message) } } }}>Set password</button>}{' '}{u.id !== user!.id && <button className="btn sm danger" onClick={async () => { if (await confirmDialog(`Delete ${u.username}?`, { okLabel: 'Delete', danger: true })) { await api.deleteUser(u.id); loadUsers() } }}>Remove</button>}</td></tr>
        ))}
      </tbody></table>
      <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <input className="input" style={{ width: 150 }} placeholder="username" aria-label="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <input className="input" style={{ width: 170 }} type="password" placeholder="password (8+)" aria-label="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <Select className="input" style={{ width: 120 }} value={form.role} onChange={(v) => setForm({ ...form, role: v })} aria-label="User role" title="User role"><option value="viewer">Viewer</option><option value="editor">Editor</option></Select>
        <button className="btn primary" onClick={async () => { try { await api.createUser(form); setForm({ username: '', password: '', role: 'viewer' }); setMsg(''); loadUsers() } catch (e: any) { setMsg(e.message) } }}>Add account</button>
      </div>
      {msg && <div className="error">{msg}</div>}
    </>
  )
}

function AppearanceSection() {
  const [choice, setChoice] = useState(themeChoice)
  const [pair, setPair] = useState(autoPair)
  const [editing, setEditing] = useState<OwnCustom | null>(null)
  const [level, setLevel] = useState(atmosphereLevel)
  const [wl, setWl] = useState(worldLook)
  const worldName = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.name)
  const wsId = useStore((s) => s.wsId)
  useEffect(() => {
    const update = () => { setWl(worldLook()); setChoice(themeChoice()) }
    window.addEventListener('chronicle-look', update)
    return () => window.removeEventListener('chronicle-look', update)
  }, [])
  return (
    <>
      {wl && wsId && (
        <div className="world-look-note">
          {wl.follows
            ? <p>“{worldName}” has its own look, <b>{wl.theme.name}</b>, so you see it here instead of your theme.</p>
            : <p>“{worldName}” has its own look, <b>{wl.theme.name}</b>. You keep your own theme here.</p>}
          <button className="btn sm" onClick={() => followWorldLook(wsId, !wl.follows)}>{wl.follows ? 'Use my own theme here' : "Use the world's look"}</button>
        </div>
      )}
      <h3 className="muted">Theme</h3>
      <div className="swatches">
        <button className={`theme-card auto ${choice === 'auto' ? 'on' : ''}`} onClick={() => { applyTheme('auto'); setChoice('auto') }} aria-label={choice === 'auto' ? 'Selected: Auto' : 'Switch to Auto theme'} aria-pressed={choice === 'auto'}>
          <div className="tp-split"><ThemePreview id={pair.light} /><ThemePreview id={pair.dark} /></div>
          <span>Auto</span><small className="muted">Light or dark, as the device is set</small>
        </button>
      </div>
      {choice === 'auto' && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 16, marginTop: 10 }}>
          {(['light', 'dark'] as const).map((k) => (
            <label key={k} className="field" style={{ minWidth: 200 }}>
              <span>{k === 'light' ? 'Theme in light mode' : 'Theme in dark mode'}</span>
              <Select className="input" value={pair[k]} aria-label={k === 'light' ? 'Theme in light mode' : 'Theme in dark mode'} onChange={(v) => { const n = { ...pair, [k]: v }; setPair(n); applyAutoPair(n) }}>
                {allThemes().map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </label>
          ))}
        </div>
      )}
      {([['Light', allThemes().filter((t) => !t.dark && THEMES.includes(t))], ['Dark', allThemes().filter((t) => t.dark && THEMES.includes(t))], ['Your themes', allThemes().filter((t) => !THEMES.includes(t))]] as const).map(([group, list]) => (list.length || group === 'Your themes') && (
        <div key={group}>
          <h4 className="muted theme-group">{group}</h4>
          <div className="swatches">
            {list.map((t) => (
              <div key={t.id} className="theme-card-wrap">
                <button className={`theme-card ${choice === t.id ? 'on' : ''}`} onClick={() => { applyTheme(t.id); setChoice(t.id) }} aria-label={choice === t.id ? `Selected: ${t.name}` : `Switch to ${t.name} theme`} aria-pressed={choice === t.id} title={t.about}>
                  <ThemePreview id={t.id} />
                  <span>{t.name}</span>
                </button>
                {group === 'Your themes' && (
                  <span className="theme-card-tools">
                    <button className="icon-btn" title={`Change ${t.name}`} aria-label={`Change ${t.name}`} onClick={() => setEditing(customThemes().find((c) => c.id === t.id) ?? null)}><Pencil size={14} /></button>
                    <button className="icon-btn" title={`Delete ${t.name}`} aria-label={`Delete ${t.name}`} onClick={async () => { if (await confirmDialog(`Delete the theme “${t.name}”? It is only on this device and cannot be brought back.`, { okLabel: 'Delete theme', danger: true })) { deleteCustomTheme(t.id); setChoice(themeChoice()) } }}><Trash2 size={14} /></button>
                  </span>
                )}
              </div>
            ))}
            {group === 'Your themes' && (
              <button className="theme-card new" onClick={() => { const t = THEMES.find((x) => x.id === ownTheme()) ?? THEMES[0]; setEditing({ id: `custom-${Math.random().toString(36).slice(2, 10)}`, name: '', base: t.id, bg: t.swatch[0], accent: t.swatch[1], text: t.swatch[2] }) }}>
                <span className="tp-new"><Plus size={20} /></span><span>New theme</span>
              </button>
            )}
          </div>
        </div>
      ))}
      {editing && (
        <ThemeEditor title={customThemes().some((c) => c.id === editing.id) ? 'Change theme' : 'New theme'} start={editing} onClose={() => setEditing(null)}
          onSave={(c) => { saveCustomTheme({ ...c, id: editing.id }); applyTheme(editing.id); setChoice(editing.id); setEditing(null) }} />
      )}
      <h3 className="muted" style={{ marginTop: 28 }}>Atmosphere</h3>
      <p className="muted" style={{ fontSize: 13, margin: '0 0 8px', maxWidth: '62ch' }}>
        Every theme comes with textured surfaces, ornaments on pages and a moving background, and a GM's mood shows over it. Still keeps the look without the movement. Off shows every theme in flat colours, with no mood.
      </p>
      <div className="seg" role="group" aria-label="Atmosphere">
        {ATMOSPHERES.map(([id, label]) => (
          <button key={id} className={level === id ? 'on' : ''} aria-pressed={level === id} onClick={() => { applyAtmosphere(id); setLevel(id) }}>{label}</button>
        ))}
      </div>
      <FontSettings />
    </>
  )
}

function WorldsSection() {
  const { user, workspaces, wsId } = useStore()
  const gm = useIsGm()
  const importOn = useFeature('import'), exportOn = useFeature('worldexport')
  return (
    <>
      <h3 className="muted">Your worlds</h3>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {workspaces.map((w) => <button key={w.id} className={`btn ${w.id === wsId ? 'primary' : ''}`} onClick={() => useStore.getState().selectWorkspace(w.id)}>{w.name}</button>)}
        {user?.role !== 'viewer' && <button className="btn ghost" onClick={async () => { const n = await askText('New world', { label: 'World name', okLabel: 'Create' }); if (n?.trim()) useStore.getState().createWorkspace(n.trim()) }}>+ New world</button>}
      </div>
      {wsId && <WorldOptions id={wsId} />}
      {wsId && user?.role !== 'viewer' && importOn && (
        <p style={{ marginTop: 10 }}>
          <button className="btn sm" onClick={() => useStore.getState().setUi({ importOpen: true })}><Upload size={13} style={{ verticalAlign: -2 }} /> Import pages…</button>
          <span className="muted" style={{ fontSize: 13, marginLeft: 8 }}>From Obsidian, Notion, Logseq, LegendKeeper, World Anvil, Roam, or Markdown, HTML and text files.</span>
        </p>
      )}
      {wsId && gm && exportOn && (
        <p style={{ marginTop: 10 }}>
          <a className="btn sm" href={`/api/workspaces/${wsId}/export`} download><Download size={13} style={{ verticalAlign: -2 }} /> Export this world (.zip)</a>
          <span className="muted" style={{ fontSize: 13, marginLeft: 8 }}>Markdown pages in their folders, images, and world.json with everything else.</span>
        </p>
      )}
    </>
  )
}

function ShortcutsSection() {
  return (
    <>
      <p className="muted" style={{ fontSize: 13 }}>On a German keyboard AltGr counts as Ctrl+Alt, so typing <kbd>{'{'}</kbd> and <kbd>{'}'}</kbd> never triggers shortcuts that need other keys. Mouse back/forward buttons also work.</p>
      <table className="simple"><tbody>{(Object.keys(ACTION_LABELS) as Action[]).map((a) => <KeyEditor key={a} action={a} />)}</tbody></table>
    </>
  )
}

function MyAccountSection() {
  const user = useStore((s) => s.user)
  return (
    <>
      <PasswordForm />
      <div style={{ marginTop: 28 }}><button className="btn" onClick={() => useStore.getState().logout()}>Log out ({user?.username})</button></div>
    </>
  )
}

type Section = { id: string; label: string; show: boolean; body: ReactNode }

export function SettingsView({ section }: { section?: string }) {
  const user = useStore((s) => s.user)
  const owner = user?.role === 'owner'
  const gm = useIsGm()
  const wsId = useStore((s) => s.wsId)
  const sections: Section[] = [
    { id: 'appearance', label: 'Appearance', show: true, body: <AppearanceSection /> },
    { id: 'shortcuts', label: 'Keyboard shortcuts', show: true, body: <ShortcutsSection /> },
    { id: 'worlds', label: 'Worlds', show: true, body: <WorldsSection /> },
    { id: 'people', label: 'People', show: true, body: <WorldPeople /> },
    { id: 'sharing', label: 'Sharing', show: true, body: <SharedPages /> },
    { id: 'features', label: 'Features', show: gm && !!wsId, body: <FeaturesSection /> },
    { id: 'accounts', label: 'Accounts', show: owner, body: <AccountsSection /> },
    { id: 'backups', label: 'Backups', show: owner, body: <BackupsSection /> },
    { id: 'plugins', label: 'Plugins', show: owner, body: <PluginsSection /> },
    { id: 'sheetpdf', label: 'Character sheet PDF', show: owner, body: <SheetPdfSection /> },
    { id: 'desktop', label: 'Desktop app', show: IN_DESKTOP_APP, body: <DesktopSettings /> },
    { id: 'me', label: 'My account', show: true, body: <MyAccountSection /> },
  ].filter((s) => s.show)
  const [current, setCurrent] = useState(section ?? 'appearance')
  useEffect(() => { if (section) setCurrent(section) }, [section])
  const active = sections.find((s) => s.id === current) ?? sections[0]
  return (
    <div className="view settings-view">
      <h1>Settings</h1>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {sections.map((s) => (
            <button key={s.id} className={s.id === active.id ? 'on' : ''} aria-current={s.id === active.id ? 'page' : undefined} onClick={() => setCurrent(s.id)}>{s.label}</button>
          ))}
        </nav>
        <section className="settings-body" aria-label={active.label}>
          <h2>{active.label}</h2>
          {active.body}
        </section>
      </div>
    </div>
  )
}
