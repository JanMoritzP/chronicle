import { useNotices } from '../lib/notices'
import { useUnreadComments } from './Comments'
import {
  BookOpen, Swords, CalendarDays, Check, ChevronDown, ChevronRight, ChevronsUpDown, CircleHelp, FilePlus2, FolderPlus, Hash, Home, Inbox, LayoutTemplate, Library, ListTodo, Lock, Map as MapIcon, MessageSquare, Network, Plus, ScrollText, Search, Settings, Shapes, Trash2, Upload, Users, Zap,
  HeartPulse, ShieldCheck, UserPlus, Star, ArrowDownAZ, Flag, StickyNote, Dices,
} from 'lucide-react'
import { usePrefs } from '../lib/prefs'
import { PageMenu } from './PageMenu'
import { useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { hasRule, useIsGm, useCan } from '../lib/access'
import { useFeature } from '../lib/useFeature'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { buildTagTree, type TagNode } from '../lib/data'
import { currentView, useStore, type View } from '../store'
import type { PageMeta } from '../types'
import { AccessDialog } from './AccessDialog'
import { PageIcon, TypeIcon, useTypes } from './TypeIcon'

function TagItem({ node, depth }: { node: TagNode; depth: number }) {
  const [open, setOpen] = useState(false)
  const navigate = useStore((s) => s.navigate)
  return (
    <>
      <div className="side-item" style={{ paddingLeft: 8 + depth * 14 }} tabIndex={0} role="button" aria-label={`Tag ${node.name}`} onClick={() => navigate({ type: 'tag', tag: node.full })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ type: 'tag', tag: node.full }) } }}>
        {node.children.length ? (
          <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-label={open ? `Collapse ${node.name}` : `Expand ${node.name}`} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--muted)', display: 'inline-flex', alignItems: 'center' }}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
        ) : <Hash size={13} className="muted" />}
        <span className="grow ellipsis">{node.name}</span>
        <span className="muted" style={{ fontSize: 12 }}>{node.count}</span>
      </div>
      {open && node.children.map((c) => <TagItem key={c.full} node={c} depth={depth + 1} />)}
    </>
  )
}

// Editor views belong to the list they were opened from, so the list stays highlighted.
/** Moves a menu opened near the bottom or right edge back into the window. */
const fitMenu = (el: HTMLDivElement | null) => {
  if (!el) return
  const r = el.getBoundingClientRect()
  if (r.bottom > innerHeight - 4) el.style.top = `${Math.max(4, innerHeight - r.height - 4)}px`
  if (r.right > innerWidth - 4) el.style.left = `${Math.max(4, innerWidth - r.width - 4)}px`
}

const NAV_PARENT: Partial<Record<View['type'], View['type']>> = { template: 'templates', pagetype: 'pagetypes', stattemplate: 'stattemplates' }

function NavItem({ icon, label, to, badge = 0, badgeTitle, feature = '' }: { icon: React.ReactNode; label: string; to: View; badge?: number; badgeTitle?: string; feature?: string }) {
  const navigate = useStore((s) => s.navigate)
  const tab = useStore((s) => s.tabs.find((t) => t.id === s.activeTab) ?? s.tabs[0])
  const on = useFeature(feature)
  const type = currentView(tab).type
  const active = (NAV_PARENT[type] ?? type) === to.type
  if (!on) return null
  return (
    <div className={`side-item nav ${active ? 'active' : ''}`} tabIndex={0} role="button" aria-label={label} aria-current={active ? 'page' : undefined}
      onClick={() => navigate(to)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(to) } }}>
      {icon} <span className="grow">{label}</span>
      {badge > 0 && <span className="chip" title={badgeTitle}>{badge}</span>}
    </div>
  )
}

export function Sidebar() {
  const { data, tabs, activeTab, user, workspaces, wsId } = useStore()
  const navigate = useStore((s) => s.navigate)
  const readOnly = user?.role === 'viewer'
  const worldGm = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.role === 'gm')
  const waiting = useNotices((s) => s.list.filter((n) => n.ws === wsId).length)
  const world = workspaces.find((w) => w.id === wsId)
  const [worldMenu, setWorldMenu] = useState<{ x: number; y: number; w: number } | null>(null)
  const types = useTypes()
  const [open, setOpen] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem('folders-open') ?? '{}'))
  const [dropFolder, setDropFolder] = useState<string | null | undefined>(undefined)
  const [menu, setMenu] = useState<{ x: number; y: number; folderId: string } | null>(null)
  const [typeMenu, setTypeMenu] = useState<{ x: number; y: number; folderId: string | null } | null>(null)
  const gm = useIsGm()
  const canPages = useCan('pages'), canCharacters = useCan('characters'), canFolders = useCan('folders'), canNotes = useCan('quicknotes')
  const [accessFor, setAccessFor] = useState<string | null>(null)
  const zettelsOn = useFeature('zettels'), favouritesOn = useFeature('favourites'), tagsOn = useFeature('tags'), newsOn = useFeature('whatsnew')
  const designerOn = useFeature('pagetypes'), importOn = useFeature('import'), copyOn = useFeature('copy')
  const capture = canNotes && zettelsOn
  const [pageMenu, setPageMenu] = useState<{ x: number; y: number; pageId: string } | null>(null)
  const favIds = usePrefs((s) => s.prefs?.favourites)
  const favourites = useMemo(() => (favIds ?? []).map((id) => data.pages.find((p) => p.id === id)).filter((p): p is PageMeta => !!p), [favIds, data.pages])
  const newsPages = usePrefs((s) => s.news?.pages)
  const news = useMemo(() => new Set((newsPages ?? []).map((n) => n.pageId)), [newsPages])
  const tab = tabs.find((t) => t.id === activeTab) ?? tabs[0]
  const view = currentView(tab)
  const activeId = view.type === 'page' ? view.id : null
  const unprocessed = data.zettels.filter((z) => !z.processedAt).length
  const openTodos = data.pages.reduce((n, p) => n + (p.todos ?? 0), 0)
  const unreadComments = useUnreadComments()

  const tagTree = useMemo(() => buildTagTree(data.pages), [data.pages])
  const byFolder = useMemo(() => {
    const m = new Map<string | null, PageMeta[]>()
    for (const p of data.pages) {
      const k = p.folderId && data.folders.some((f) => f.id === p.folderId) ? p.folderId : null
      ;(m.get(k) ?? m.set(k, []).get(k)!).push(p)
    }
    // pages put in order by hand first, in that order, then the rest A to Z
    for (const list of m.values()) list.sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || (a.title || 'zzz').localeCompare(b.title || 'zzz'))
    return m
  }, [data.pages, data.folders])

  const toggle = (id: string) => {
    const next = { ...open, [id]: !open[id] }
    setOpen(next)
    localStorage.setItem('folders-open', JSON.stringify(next))
  }

  /** Puts a dragged page just before another one (into that page's folder if it was elsewhere), and keeps that order. */
  const placeBefore = async (pageId: string, beforeId: string) => {
    if (pageId === beforeId) return
    const st = useStore.getState()
    const target = st.data.pages.find((p) => p.id === beforeId)
    if (!target || !st.wsId) return
    const folderId = target.folderId && st.data.folders.some((f) => f.id === target.folderId) ? target.folderId : null
    await movePage(pageId, folderId)
    const order = (byFolder.get(folderId) ?? []).map((p) => p.id).filter((id) => id !== pageId)
    order.splice(order.indexOf(beforeId), 0, pageId)
    order.forEach((id, i) => st.patchPageMeta(id, { position: i + 1 }))
    try { await api.pageOrder(st.wsId, folderId, order) } catch (e: any) { alertDialog(e.message ?? 'Could not change the order') }
    await st.refresh()
  }

  const movePage = async (pageId: string, folderId: string | null) => {
    const cur = useStore.getState().data.pages.find((p) => p.id === pageId)
    if (!cur || (cur.folderId ?? null) === folderId) return
    useStore.getState().patchPageMeta(pageId, { folderId })
    try { await api.patchPage(pageId, { folderId }) } catch (e: any) { alertDialog(e.message ?? 'Could not move the page'); await useStore.getState().refresh() }
  }
  const moveFolder = async (folderId: string, parentId: string | null) => {
    const cur = useStore.getState().data.folders.find((f) => f.id === folderId)
    if (!cur || (cur.parentId ?? null) === parentId || folderId === parentId) return
    try { await api.patchFolder(folderId, { parentId }) } catch (e: any) { alertDialog(e.message ?? 'Could not move the folder') }
    await useStore.getState().refresh()
  }

  // What is being dragged is remembered here: dataTransfer contents are unreadable during dragover.
  const dragging = useRef<{ kind: 'page' | 'folder'; id: string } | null>(null)
  const startDrag = (kind: 'page' | 'folder', id: string) => (e: React.DragEvent) => {
    e.stopPropagation()
    dragging.current = { kind, id }
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData(kind, id)
    e.dataTransfer.setData('text/plain', id)
  }
  const endDrag = () => { dragging.current = null; setDropFolder(undefined) }
  // Rows and the top-level list are drop targets for "a folder id, or null for the top level". Handlers stop
  // propagation so a drop on a folder is not also handled by the surrounding top-level zone, which used to undo the move.
  const dragProps = (folderId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (readOnly || !dragging.current) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      if (dropFolder !== folderId) setDropFolder(folderId)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      setDropFolder((cur) => (cur === folderId ? undefined : cur))
    },
    onDrop: (e: React.DragEvent) => {
      const d = dragging.current
      if (!d || readOnly) return
      e.preventDefault()
      e.stopPropagation()
      endDrag()
      if (d.kind === 'page') movePage(d.id, folderId)
      else moveFolder(d.id, folderId)
    },
  })

  const renderFolder = (parent: string | null, depth: number): React.ReactNode =>
    data.folders.filter((f) => f.parentId === parent).map((f) => {
      const isOpen = open[f.id]
      return (
        <div key={f.id}>
          <div
            className={`side-item ${dropFolder === f.id ? 'drop' : ''}`}
            style={{ paddingLeft: 8 + depth * 14 }}
            tabIndex={0} role="button" aria-label={f.name}
            draggable={!readOnly}
            onDragStart={startDrag('folder', f.id)}
            onDragEnd={endDrag}
            onClick={() => toggle(f.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(f.id) } }}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, folderId: f.id }) }}
            {...dragProps(f.id)}
          >
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <span className="grow ellipsis">{f.name}</span>
            {gm && hasRule(f.access) && <Lock size={12} className="muted" aria-label="Has its own access setting" />}
            {!readOnly && (
              <span className="actions">
                <button className="icon-btn" style={{ width: 22, height: 22 }} title="New page here" onClick={(e) => { e.stopPropagation(); setOpen({ ...open, [f.id]: true }); useStore.getState().createPage({ folderId: f.id }) }}><FilePlus2 size={14} /></button>
              </span>
            )}
          </div>
          {isOpen && (
            <>
              {renderFolder(f.id, depth + 1)}
              {(byFolder.get(f.id) ?? []).map((p) => pageRow(p, depth + 1))}
            </>
          )}
        </div>
      )
    })

  const pageRow = (p: PageMeta, depth: number) => (
    <div
      key={p.id}
      className={`side-item ${activeId === p.id ? 'active' : ''}`}
      tabIndex={0} role="button" aria-label={p.title || 'Untitled'} aria-current={activeId === p.id ? 'page' : undefined}
      style={{ paddingLeft: 22 + depth * 14 }}
      data-page-id={p.id}
      draggable={!readOnly}
      onDragStart={startDrag('page', p.id)}
      onDragEnd={endDrag}
      {...dragProps(p.folderId && data.folders.some((f) => f.id === p.folderId) ? p.folderId : null)}
      onDrop={(e) => {
        // a page dropped on a page goes just before it; a folder dropped on a page goes into that page's folder
        const d = dragging.current
        if (!d || readOnly) return
        e.preventDefault(); e.stopPropagation(); endDrag()
        if (d.kind === 'page') void placeBefore(d.id, p.id)
        else void moveFolder(d.id, p.folderId && data.folders.some((f) => f.id === p.folderId) ? p.folderId : null)
      }}
      onContextMenu={(e) => { e.preventDefault(); setPageMenu({ x: e.clientX, y: e.clientY, pageId: p.id }) }}
      onClick={() => navigate({ type: 'page', id: p.id })}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ type: 'page', id: p.id }) } }}
      onAuxClick={(e) => { if (e.button === 1) navigate({ type: 'page', id: p.id }, { newTab: true }) }}
    >
      <PageIcon page={p} />
      <span className="grow ellipsis">{p.title || 'Untitled'}</span>
      {newsOn && news.has(p.id) && <span className="new-dot" title="Changed since your last visit" aria-label="Changed since your last visit" />}
      {(gm || p.mine) && hasRule(p.access) && <Lock size={12} className="muted" aria-label="Has its own access setting" />}
    </div>
  )

  const newFolder = async (parentId: string | null) => {
    const name = await askText('New folder', { label: 'Folder name', okLabel: 'Create' })
    if (name?.trim()) await useStore.getState().addFolder(name.trim(), parentId).catch((e) => alertDialog(e.message))
  }

  return (
    <>
      <div className="sidebar-head head">
        <button className="world-head" aria-label={`World: ${world?.name ?? 'none'}. Switch world`} aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setWorldMenu({ x: r.left, y: r.bottom + 4, w: r.width }) }}>
          <span className="world-mark" aria-hidden="true">{(world?.name ?? 'C').trim().charAt(0).toUpperCase()}</span>
          <span className="grow ellipsis world-name">{world?.name ?? 'Chronicle'}</span>
          <ChevronsUpDown size={14} className="muted" />
        </button>
        <button className="search-trigger" onClick={() => useStore.getState().setUi({ searchOpen: true, searchInitial: '' })}>
          <Search size={15} /> <span className="grow">Search</span> <kbd className="kbd">Ctrl K</kbd>
        </button>
        {(canPages || canCharacters || canFolders || capture) && (
          // what a GM lets this person make (permissions.ts); a player who reads the world gets notes and characters of their own
          <div className="side-actions">
            {canPages && <button className="btn primary new-page" onClick={() => useStore.getState().createPage().catch((e) => alertDialog(e.message))}><FilePlus2 size={15} /> {readOnly ? 'New note' : 'New page'}</button>}
            {canCharacters && (readOnly || !canPages) && <button className="btn square" title="New character" aria-label="New character" onClick={() => useStore.getState().createPage({ type: 'pc' }).catch((e) => alertDialog(e.message))}><UserPlus size={15} /></button>}
            {canPages && !readOnly && <button className="btn square" title="New special page (person, monster, location…)" aria-label="New special page" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTypeMenu({ x: r.left, y: r.bottom + 4, folderId: null }) }}><Shapes size={15} /></button>}
            {canFolders && <button className="btn square" title="New folder" aria-label="New folder" onClick={() => newFolder(null)}><FolderPlus size={15} /></button>}
            {capture && <button className="btn square" title="Quick capture (Alt+C)" aria-label="Quick capture" onClick={() => useStore.getState().setUi({ captureOpen: true })}><Zap size={15} /></button>}
          </div>
        )}
      </div>
      <div className="scroll">
        <nav className="nav-group" aria-label="Play">
          <NavItem icon={<Inbox size={15} />} label="Zettelkasten" feature="zettels" badge={unprocessed} to={{ type: 'zettels' }} />
          <NavItem icon={<Swords size={15} />} label="Tabletop" feature="tabletop" to={{ type: 'tabletop' }} badge={waiting} badgeTitle="Waiting for you at the table" />
          <NavItem icon={<BookOpen size={15} />} label="Sessions" feature="sessions" to={{ type: 'sessions' }} />
          {worldGm && <NavItem icon={<HeartPulse size={15} />} label="Party" feature="party" to={{ type: 'party' }} />}
          {worldGm && <NavItem icon={<ShieldCheck size={15} />} label="Permissions" to={{ type: 'permissions' }} />}
          <NavItem icon={<ListTodo size={15} />} label="Todos" feature="todos" badge={openTodos} to={{ type: 'todos' }} />
          <NavItem icon={<Flag size={15} />} label="Quest log" feature="quests" to={{ type: 'quests' }} />
          <NavItem icon={<MessageSquare size={15} />} label="Comments" feature="comments" badge={unreadComments} badgeTitle="Open comments for you" to={{ type: 'comments' }} />
        </nav>
        <nav className="nav-group" aria-label="World">
          <NavItem icon={<Network size={15} />} label="Graph" feature="graph" to={{ type: 'graph' }} />
          <NavItem icon={<MapIcon size={15} />} label="Maps" feature="maps" to={{ type: 'maps' }} />
          <NavItem icon={<CalendarDays size={15} />} label="Timeline" feature="timeline" to={{ type: 'timeline' }} />
          <NavItem icon={<Users size={15} />} label="Relations" feature="relations" to={{ type: 'relations' }} />
          <NavItem icon={<StickyNote size={15} />} label="Boards" feature="boards" to={{ type: 'boards' }} />
        </nav>
        <nav className="nav-group" aria-label="Toolkit">
          <NavItem icon={<Library size={15} />} label="Library" feature="library" to={{ type: 'library' }} />
          <NavItem icon={<LayoutTemplate size={15} />} label="Templates" feature="templates" to={{ type: 'templates' }} />
          <NavItem icon={<Dices size={15} />} label="Generators" feature="generators" to={{ type: 'generators' }} />
          <NavItem icon={<Shapes size={15} />} label="Special pages" feature="pagetypes" to={{ type: 'pagetypes' }} />
          <NavItem icon={<ScrollText size={15} />} label="Stat block forms" feature="statforms" to={{ type: 'stattemplates' }} />
        </nav>

        {favouritesOn && favourites.length > 0 && (
          <>
            <div className="side-label">Favourites</div>
            <div role="list" aria-label="Favourites">
              {favourites.map((p, i) => (
                <div key={p.id} role="listitem" className={`side-item ${activeId === p.id ? 'active' : ''}`} tabIndex={0} aria-label={p.title || 'Untitled'}
                  draggable onDragStart={(e) => { e.dataTransfer.setData('fav', p.id); e.dataTransfer.effectAllowed = 'move' }}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes('fav')) e.preventDefault() }}
                  onDrop={(e) => { const id = e.dataTransfer.getData('fav'); if (id) { e.preventDefault(); void usePrefs.getState().moveFavourite(id, i) } }}
                  onClick={() => navigate({ type: 'page', id: p.id })}
                  onAuxClick={(e) => { if (e.button === 1) navigate({ type: 'page', id: p.id }, { newTab: true }) }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate({ type: 'page', id: p.id }) } }}
                  onContextMenu={(e) => { e.preventDefault(); setPageMenu({ x: e.clientX, y: e.clientY, pageId: p.id }) }}>
                  <Star size={14} className="fav-star" />
                  <span className="grow ellipsis">{p.title || 'Untitled'}</span>
                  {newsOn && news.has(p.id) && <span className="new-dot" title="Changed since your last visit" />}
                </div>
              ))}
            </div>
          </>
        )}

        <div className="side-label">Pages</div>
        <div {...dragProps(null)} className={dropFolder === null ? 'side-item drop' : ''} style={{ display: 'block', padding: 0, minHeight: 40 }}>
          {renderFolder(null, 0)}
          {(byFolder.get(null) ?? []).map((p) => pageRow(p, -0.5))}
          {!data.pages.length && <div className="muted" style={{ padding: '6px 10px', fontSize: 13 }}>No pages yet.</div>}
        </div>

        {tagsOn && tagTree.length > 0 && (
          <>
            <div className="side-label">Tags</div>
            {tagTree.map((n) => <TagItem key={n.full} node={n} depth={0} />)}
          </>
        )}
      </div>
      <div className="foot">
        <button className="icon-btn" title="Trash" aria-label="Trash" onClick={() => navigate({ type: 'trash' })}><Trash2 size={16} /></button>
        <button className="icon-btn" title="Manual" aria-label="Manual" onClick={() => navigate({ type: 'manual' })}><CircleHelp size={16} /></button>
        <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => navigate({ type: 'settings' })}><Settings size={16} /></button>
      </div>
      {worldMenu && (
        <div className="overlay" style={{ background: 'transparent', padding: 0 }} onMouseDown={() => setWorldMenu(null)}>
          <div className="menu world-menu" role="menu" style={{ left: worldMenu.x, top: worldMenu.y, minWidth: worldMenu.w }} onMouseDown={(e) => e.stopPropagation()}>
            <div className="world-list">
              {workspaces.map((w) => (
                <button key={w.id} role="menuitemradio" aria-checked={w.id === wsId} onClick={() => { setWorldMenu(null); if (w.id !== wsId) useStore.getState().selectWorkspace(w.id) }}>
                  <span className="grow ellipsis">{w.name}</span>{w.id === wsId && <Check size={14} />}
                </button>
              ))}
            </div>
            <div className="menu-sep" />
            <button role="menuitem" onClick={() => { setWorldMenu(null); navigate({ type: 'home' }) }}><Home size={14} /> Home</button>
            {!readOnly && (
              <button role="menuitem" onClick={async () => {
                setWorldMenu(null)
                const n = await askText('New world', { label: 'World name', okLabel: 'Create' })
                if (n?.trim()) useStore.getState().createWorkspace(n.trim()).catch((e) => alertDialog(e.message))
              }}><Plus size={14} /> New world</button>
            )}
            {!readOnly && importOn && <button role="menuitem" onClick={() => { setWorldMenu(null); useStore.getState().setUi({ importOpen: true }) }}><Upload size={14} /> Import pages…</button>}
          </div>
        </div>
      )}
      {typeMenu && (
        <div className="overlay" style={{ background: 'transparent', padding: 0 }} onMouseDown={() => setTypeMenu(null)}>
          <div className="menu" ref={fitMenu} style={{ left: typeMenu.x, top: typeMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {types.map((t) => (
              <button key={t.id} onClick={() => { const folderId = typeMenu.folderId; setTypeMenu(null); useStore.getState().createPage({ type: t.id, folderId }).catch((e) => alertDialog(e.message)) }}>
                <TypeIcon name={t.icon} size={15} /> {t.name}
              </button>
            ))}
            {designerOn && <button onClick={() => { setTypeMenu(null); navigate({ type: 'pagetypes' }) }} style={{ color: 'var(--muted)', borderTop: '1px solid var(--border)' }}>Manage types…</button>}
          </div>
        </div>
      )}
      {menu && (
        <div className="overlay" style={{ background: 'transparent', padding: 0 }} onMouseDown={() => setMenu(null)}>
          <div className="menu" ref={fitMenu} style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            {!readOnly && <>
              <button onClick={() => { const id = menu.folderId; setTypeMenu({ x: menu.x, y: menu.y, folderId: id }); setMenu(null) }}>New special page here…</button>
              {canFolders && <button onClick={() => { newFolder(menu.folderId); setMenu(null) }}>New subfolder</button>}
              {copyOn && <button onClick={() => {
                const inside = new Set([menu.folderId])
                for (let grew = true; grew;) { grew = false; for (const f of data.folders) if (f.parentId && inside.has(f.parentId) && !inside.has(f.id)) { inside.add(f.id); grew = true } }
                const ids = data.pages.filter((p) => p.folderId && inside.has(p.folderId)).map((p) => p.id)
                setMenu(null)
                if (ids.length) useStore.getState().setUi({ copyPages: ids }); else alertDialog('This folder has no pages.')
              }}>Copy folder to another world…</button>}
              <button onClick={async () => {
                const id = menu.folderId
                setMenu(null)
                const n = await askText('Rename folder', { label: 'Folder name', initial: data.folders.find((f) => f.id === id)?.name ?? '', okLabel: 'Rename' })
                if (n?.trim()) { await api.patchFolder(id, { name: n.trim() }); await useStore.getState().refresh() }
              }} hidden={!canFolders}>Rename</button>
              <button onClick={async () => {
                const id = menu.folderId
                setMenu(null)
                if (await confirmDialog('Its pages and subfolders move up one level.', { title: 'Delete folder?', okLabel: 'Delete', danger: true })) { await api.deleteFolder(id); await useStore.getState().refresh() }
              }} hidden={!canFolders}>Delete</button>
            </>}
            {!readOnly && <button onClick={async () => {
              const id = menu.folderId
              setMenu(null)
              if (wsId) { await api.pageOrder(wsId, id, [], true).catch((e) => alertDialog(e.message)); await useStore.getState().refresh() }
            }}><ArrowDownAZ size={14} /> Sort pages A to Z</button>}
            {gm && <button onClick={() => { setAccessFor(menu.folderId); setMenu(null) }}><Lock size={14} /> Who can see this…</button>}
          </div>
        </div>
      )}
      {pageMenu && <PageMenu {...pageMenu} onClose={() => setPageMenu(null)} />}
      {accessFor && <AccessDialog kind="folder" id={accessFor} onClose={() => setAccessFor(null)} />}
    </>
  )
}
