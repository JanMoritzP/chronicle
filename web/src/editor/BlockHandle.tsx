import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { ArrowRightToLine, Copy, GripVertical, Link2, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { api } from '../api'
import { FontSelect } from '../components/FontSelect'
import { PagePicker } from '../components/PagePicker'
import { useIsGm } from '../lib/access'
import { alertDialog } from '../lib/dialog'
import { FONT_BLOCKS } from './blockFont'

interface Hit { pos: number; top: number; left: number; dom: HTMLElement }

/** What a block can be turned into from its handle's menu. */
const TURN_INTO: { id: string; label: string; gm?: boolean }[] = [
  { id: 'text', label: 'Text' }, { id: 'h1', label: 'Heading 1' }, { id: 'h2', label: 'Heading 2' }, { id: 'h3', label: 'Heading 3' },
  { id: 'bullet', label: 'Bullet list' }, { id: 'number', label: 'Numbered list' }, { id: 'check', label: 'Checklist' },
  { id: 'quote', label: 'Quote' }, { id: 'code', label: 'Code block' },
  { id: 'info', label: 'Note box' }, { id: 'warning', label: 'Warning box' }, { id: 'aloud', label: 'Read-aloud box' }, { id: 'secret', label: 'Secret', gm: true },
]
const BOXES = ['info', 'warning', 'aloud', 'secret']

/** Turns the top-level block at `pos` into another kind: its text stays, its wrapping changes. */
export function turnInto(editor: Editor, pos: number, kind: string) {
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  if (node.type.name === 'callout' && BOXES.includes(kind)) {
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, kind }))
    return
  }
  const range = node.isTextblock ? pos + 1 : { from: pos + 1, to: pos + node.nodeSize - 1 }
  const c = editor.chain().focus().setTextSelection(range).clearNodes()
  if (kind === 'text') c.setParagraph()
  else if (/^h[1-3]$/.test(kind)) c.setHeading({ level: Number(kind[1]) as 1 | 2 | 3 })
  else if (kind === 'bullet') c.toggleBulletList()
  else if (kind === 'number') c.toggleOrderedList()
  else if (kind === 'check') c.toggleTaskList()
  else if (kind === 'quote') c.toggleBlockquote()
  else if (kind === 'code') c.toggleCodeBlock()
  else if (BOXES.includes(kind)) c.wrapIn('callout', { kind })
  c.run()
}

/** The top-level block under the pointer. Floating pictures and side boxes share their line with the text beside them, so the one under x wins. */
function blockAt(editor: Editor, x: number, y: number): { pos: number; dom: HTMLElement } | null {
  const view = editor.view
  let best: { pos: number; dom: HTMLElement } | null = null
  view.state.doc.forEach((_node, offset) => {
    const dom = view.nodeDOM(offset)
    if (!(dom instanceof HTMLElement)) return
    const r = dom.getBoundingClientRect()
    if (y < r.top - 4 || y > r.bottom + 4) return
    const inX = x >= r.left - 40 && x <= r.right
    if (!best || (inX && getComputedStyle(dom).float !== 'none')) best = { pos: offset, dom }
  })
  return best
}

/**
 * The handle left of the block under the pointer: drag it to move the block, click it to select the block and open its menu
 * (turn into, font, duplicate, copy a link, move to another page, delete), or press + to add a block below with the command menu open.
 */
export function BlockHandle({ editor, pageId, title }: { editor: Editor | null; pageId?: string; title?: string }) {
  const [hit, setHit] = useState<Hit | null>(null)
  const [menu, setMenu] = useState<{ pos: number; top: number; left: number } | null>(null)
  const [moving, setMoving] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  // the handle sits in the margin left of the text: crossing that gap leaves the editor, so hiding waits a moment
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keep = () => { if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null } }
  const hideSoon = () => { keep(); hideTimer.current = setTimeout(() => { hideTimer.current = null; setHit(null) }, 400) }
  const gm = useIsGm()

  useEffect(() => {
    if (!editor) return
    const layer = box.current
    const surface = layer?.parentElement
    if (!layer || !surface) return
    const onMove = (e: MouseEvent) => {
      if (!editor.isEditable) return
      keep()
      if ((e.target as HTMLElement).closest('.block-handle, .block-menu')) return
      const b = blockAt(editor, e.clientX, e.clientY)
      if (!b) { setHit(null); return }
      // the layer sits at the top left of the text; the handle is placed relative to it
      const s = layer.getBoundingClientRect()
      const r = b.dom.getBoundingClientRect()
      // line the handle up with the first line of text, not the block's top margin
      const line = parseFloat(getComputedStyle(b.dom).lineHeight) || 24
      const first = Math.min(r.height, line)
      setHit({ pos: b.pos, dom: b.dom, top: r.top - s.top + Math.max(0, (first - 24) / 2), left: r.left - s.left })
    }
    const onLeave = (e: MouseEvent) => { if (!surface.contains(e.relatedTarget as Node | null)) hideSoon() }
    surface.addEventListener('mousemove', onMove)
    surface.addEventListener('mouseleave', onLeave)
    const clear = () => setHit(null)
    editor.on('update', clear)
    return () => { keep(); surface.removeEventListener('mousemove', onMove); surface.removeEventListener('mouseleave', onLeave); editor.off('update', clear) }
  }, [editor])

  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLElement>('button')?.focus()
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      // the font list opens outside the menu
      if (menuRef.current?.contains(t) || t.closest('.select-list')) return
      setMenu(null)
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); editor?.commands.focus() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [menu, editor])

  const select = () => {
    if (!editor || !hit) return null
    const sel = NodeSelection.create(editor.state.doc, hit.pos)
    editor.view.dispatch(editor.state.tr.setSelection(sel))
    return sel
  }

  const onDragStart = (e: DragEvent) => {
    if (!editor || !hit) return
    const sel = select()
    if (!sel) return
    const slice = sel.content()
    const { dom, text } = editor.view.serializeForClipboard(slice)
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', dom.innerHTML)
    e.dataTransfer.setData('text/plain', text)
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setDragImage(hit.dom, 0, 0)
    // ProseMirror's own drop handling moves the selected block when it finds this
    editor.view.dragging = { slice, move: true }
  }

  const add = () => {
    if (!editor || !hit) return
    const node = editor.state.doc.nodeAt(hit.pos)
    if (!node) return
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      editor.chain().focus().setTextSelection(hit.pos + 1).insertContent('/').run()
      return
    }
    const at = hit.pos + node.nodeSize
    editor.chain().focus().insertContentAt(at, { type: 'paragraph' }).setTextSelection(at + 1).insertContent('/').run()
  }

  const menuNode = menu && editor ? editor.state.doc.nodeAt(menu.pos) : null
  const done = (fn: () => void) => { fn(); setMenu(null) }
  const duplicate = (pos: number) => {
    const node = editor?.state.doc.nodeAt(pos)
    if (editor && node) editor.chain().focus().insertContentAt(pos + node.nodeSize, node.toJSON()).run()
  }
  const remove = (pos: number) => {
    const node = editor?.state.doc.nodeAt(pos)
    if (editor && node) editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run()
  }
  const copyLink = (pos: number) => {
    const node = editor?.state.doc.nodeAt(pos)
    if (!node) return
    navigator.clipboard?.writeText(`{{${title || 'Untitled'}#${node.textContent}}}`).catch(() => alertDialog('The clipboard is not available here.'))
  }
  const moveTo = async (target: string) => {
    const pos = moving
    setMoving(null)
    const node = pos !== null ? editor?.state.doc.nodeAt(pos) : null
    if (!editor || pos === null || !node || target === pageId) return
    try {
      await api.appendToPage(target, [node.toJSON()])
      editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run()
    } catch (e: any) { alertDialog(e.message) }
  }

  return (
    <div ref={box} className="block-handle-layer">
      {hit && editor?.isEditable && (
        <div className="block-handle" style={{ top: hit.top, left: hit.left }} contentEditable={false} onMouseEnter={keep}
          onMouseLeave={(e) => { if (!box.current?.parentElement?.contains(e.relatedTarget as Node | null)) hideSoon() }}>
          <button type="button" className="icon-btn" title="Add a block below" onMouseDown={(e) => e.preventDefault()} onClick={add}><Plus size={15} /></button>
          <button type="button" className="icon-btn grip" title="Drag to move. Click for the block menu." draggable aria-haspopup="menu" aria-expanded={!!menu}
            onDragStart={onDragStart} onDragEnd={() => setHit(null)}
            onClick={() => { if (!hit) return; select(); setMenu(menu ? null : { pos: hit.pos, top: hit.top, left: hit.left }) }}><GripVertical size={15} /></button>
        </div>
      )}
      {menu && menuNode && editor && (
        <div ref={menuRef} className="menu block-menu" role="menu" aria-label="Block" contentEditable={false} style={{ position: 'absolute', top: menu.top + 28, left: Math.max(0, menu.left - 46) }}>
          <div className="menu-label first">Turn into</div>
          <div className="block-menu-kinds">
            {TURN_INTO.filter((k) => !k.gm || gm).map((k) => (
              <button key={k.id} type="button" role="menuitem" onClick={() => done(() => turnInto(editor, menu.pos, k.id))}>{k.label}</button>
            ))}
          </div>
          {FONT_BLOCKS.includes(menuNode.type.name) && (
            <div className="block-menu-font">
              <span className="muted">Font</span>
              <FontSelect label="Font of this block" value={menuNode.attrs.font ?? ''} first={[{ id: '', name: "The page's font" }]}
                onChange={(v) => done(() => editor.view.dispatch(editor.state.tr.setNodeMarkup(menu.pos, undefined, { ...menuNode.attrs, font: v || null })))} />
            </div>
          )}
          <div className="menu-label">Block</div>
          <button type="button" role="menuitem" onClick={() => done(() => duplicate(menu.pos))}><Copy size={15} /> Duplicate</button>
          {menuNode.type.name === 'heading' && <button type="button" role="menuitem" onClick={() => done(() => copyLink(menu.pos))}><Link2 size={15} /> Copy link to this section</button>}
          {pageId && <button type="button" role="menuitem" onClick={() => { setMoving(menu.pos); setMenu(null) }}><ArrowRightToLine size={15} /> Move to another page…</button>}
          <button type="button" role="menuitem" className="danger" onClick={() => done(() => remove(menu.pos))}><Trash2 size={15} /> Delete</button>
        </div>
      )}
      {moving !== null && (
        <div className="overlay" onMouseDown={() => setMoving(null)} onKeyDown={(e) => { if (e.key === 'Escape') setMoving(null) }}>
          <div className="dialog" role="dialog" aria-label="Move the block to another page" style={{ padding: 14, width: 'min(420px, 92vw)', display: 'grid', gap: 10 }} onMouseDown={(e) => e.stopPropagation()}>
            <b>Move the block to the end of…</b>
            <PagePicker autoFocus placeholder="Find a page…" onPick={(p) => moveTo(p.id)} />
          </div>
        </div>
      )}
    </div>
  )
}
