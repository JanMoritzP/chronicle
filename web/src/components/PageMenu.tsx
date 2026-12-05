import { ChevronLeft, Copy, Download, ExternalLink, FolderInput, Link2, PanelRightOpen, Pencil, Star, StarOff, Trash2 } from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useCan, useIsGm } from '../lib/access'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { usePrefs } from '../lib/prefs'
import { useDismiss } from '../lib/useDismiss'
import { useFeature } from '../lib/useFeature'
import { useStore } from '../store'
import type { Folder } from '../types'

/** Downloads a page as a Markdown file (as this person reads it: secrets kept from them are left out by the server). */
export async function downloadMarkdown(pageId: string) {
  const res = await fetch(`/api/pages/${pageId}/markdown`, { credentials: 'same-origin' })
  if (!res.ok) { alertDialog('Could not export the page.'); return }
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'page.md')
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Folders as an indented list, top level first. */
function folderList(folders: Folder[]): { f: Folder; depth: number }[] {
  const out: { f: Folder; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parent).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))) { out.push({ f, depth }); walk(f.id, depth + 1) }
  }
  walk(null, 0)
  return out
}

/** The menu of a page in the sidebar (right click): open it elsewhere, keep it as a favourite, rename, copy, move, export, delete. */
export function PageMenu({ x, y, pageId, onClose }: { x: number; y: number; pageId: string; onClose: () => void }) {
  const page = useStore((s) => s.data.pages.find((p) => p.id === pageId))
  const folders = useStore((s) => s.data.folders)
  const viewer = useStore((s) => s.user?.role === 'viewer')
  const gm = useIsGm()
  const canPages = useCan('pages')
  const fav = usePrefs((s) => !!s.prefs?.favourites.includes(pageId))
  const favouritesOn = useFeature('favourites'), exportOn = useFeature('export')
  const [moving, setMoving] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useDismiss(box, true, useCallback(onClose, [onClose]))
  // keep the menu on the screen near the bottom and the right edge
  useLayoutEffect(() => {
    const r = box.current?.getBoundingClientRect()
    if (r) setPos({ left: Math.max(4, Math.min(x, innerWidth - r.width - 4)), top: Math.max(4, Math.min(y, innerHeight - r.height - 4)) })
  }, [x, y, moving])
  if (!page) return null
  const nav = useStore.getState().navigate
  const canEdit = !viewer && (gm || page.level === 'edit' || page.mine || page.level === undefined)
  const run = (f: () => unknown) => () => { onClose(); Promise.resolve(f()).catch((e) => alertDialog(e?.message ?? String(e))) }

  return (
    <div ref={box} className="menu page-menu" role="menu" aria-label={`Page ${page.title || 'Untitled'}`} style={pos}>
      {moving ? <>
        <button role="menuitem" onClick={() => setMoving(false)}><ChevronLeft size={14} /> Move to…</button>
        <div className="menu-sep" />
        <div className="page-menu-folders">
          <button role="menuitem" disabled={!page.folderId} onClick={run(() => api.patchPage(pageId, { folderId: null }).then(() => useStore.getState().refresh()))}>Top level</button>
          {folderList(folders).map(({ f, depth }) => (
            <button key={f.id} role="menuitem" disabled={f.id === page.folderId} style={{ paddingLeft: 10 + depth * 14 }}
              onClick={run(() => api.patchPage(pageId, { folderId: f.id }).then(() => useStore.getState().refresh()))}>{f.name}</button>
          ))}
        </div>
      </> : <>
        <button role="menuitem" onClick={run(() => nav({ type: 'page', id: pageId }, { newTab: true }))}><ExternalLink size={14} /> Open in a new tab</button>
        <button role="menuitem" onClick={run(() => nav({ type: 'page', id: pageId }, { split: true }))}><PanelRightOpen size={14} /> Open in split view</button>
        {favouritesOn && <button role="menuitem" onClick={run(() => usePrefs.getState().toggleFavourite(pageId))}>{fav ? <><StarOff size={14} /> Remove from favourites</> : <><Star size={14} /> Add to favourites</>}</button>}
        <div className="menu-sep" />
        {canEdit && <button role="menuitem" onClick={run(async () => {
          const t = await askText('Rename page', { label: 'Title', initial: page.title, okLabel: 'Rename' })
          if (t?.trim() && t.trim() !== page.title) { await api.patchPage(pageId, { title: t.trim() }); await useStore.getState().refresh() }
        })}><Pencil size={14} /> Rename…</button>}
        {canPages && !viewer && <button role="menuitem" onClick={run(() => useStore.getState().duplicatePage(pageId))}><Copy size={14} /> Duplicate</button>}
        {canEdit && (gm || !page.mine) && <button role="menuitem" onClick={() => setMoving(true)}><FolderInput size={14} /> Move to…</button>}
        <button role="menuitem" onClick={run(async () => { await navigator.clipboard.writeText(`{{${page.title}}}`); })}><Link2 size={14} /> Copy link</button>
        {exportOn && <button role="menuitem" onClick={run(() => downloadMarkdown(pageId))}><Download size={14} /> Export as Markdown</button>}
        {canEdit && <>
          <div className="menu-sep" />
          <button role="menuitem" className="danger" onClick={run(async () => {
            if (await confirmDialog('It goes to the trash, where it can be brought back.', { title: `Move “${page.title || 'Untitled'}” to the trash?`, okLabel: 'Move to trash', danger: true })) await useStore.getState().deletePage(pageId)
          })}><Trash2 size={14} /> Move to trash</button>
        </>}
      </>}
    </div>
  )
}
