import { FileText, Link2, Palette, Plus, StickyNote, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, type Board, type BoardCard, type BoardData } from '../api'
import { useCan } from '../lib/access'
import { liveBus } from '../lib/bus'
import { ago } from '../lib/data'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { useDismiss } from '../lib/useDismiss'
import { useStore } from '../store'
import { PagePicker } from './PagePicker'
import { excerpt } from './Views'
import { PageIcon } from './TypeIcon'

const W = 3200, H = 2200, CARD_W = 200
const COLORS = 6
const newId = () => Math.random().toString(36).slice(2, 10)

/** Every board of the world, and a button for a new one. */
export function BoardsView() {
  const wsId = useStore((s) => s.wsId)!
  const navigate = useStore((s) => s.navigate)
  const can = useCan('boards')
  const [list, setList] = useState<{ id: string; name: string; cards: number; updatedAt: number }[] | null>(null)
  useEffect(() => {
    const load = () => api.boards(wsId).then(setList).catch((e) => alertDialog(e.message))
    load()
    return liveBus.on((c) => { if (c.area === 'boards') load() })
  }, [wsId])
  const add = async () => {
    const name = await askText('New board', { label: 'What is it for?', placeholder: 'Who killed the harbourmaster?', okLabel: 'Create' })
    if (!name?.trim()) return
    try { const b = await api.createBoard(wsId, name.trim()); navigate({ type: 'board', id: b.id }) } catch (e: any) { alertDialog(e.message) }
  }
  return (
    <div className="view">
      <div className="row" style={{ alignItems: 'baseline' }}>
        <h1 className="grow" style={{ marginTop: 0 }}><StickyNote size={26} style={{ verticalAlign: -3 }} /> Boards</h1>
        {can && <button className="btn sm primary" onClick={add}><Plus size={14} /> New board</button>}
      </div>
      <p className="muted">Notes and pages on a wall, joined by strings: for a mystery, a web of factions or a heist plan. Drag pages from the sidebar onto a board.</p>
      {list && !list.length && <div className="muted">No boards yet.</div>}
      <div className="board-list">
        {list?.map((b) => (
          <a key={b.id} className="board-tile" onClick={(e) => navigate({ type: 'board', id: b.id }, { newTab: e.ctrlKey || e.metaKey })}>
            <b>{b.name}</b>
            <span className="muted">{b.cards} {b.cards === 1 ? 'card' : 'cards'} · {ago(b.updatedAt)}</span>
          </a>
        ))}
      </div>
    </div>
  )
}

/** Picks a page for a card: a filter field and the pages that fit. */
function PageChooser({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useDismiss(box, true, onClose)
  return (
    <div ref={box} className="board-picker" role="dialog" aria-label="Add a page">
      <PagePicker autoFocus onPick={(p) => onPick(p.id)} />
    </div>
  )
}

export function BoardView({ id }: { id: string }) {
  const navigate = useStore((s) => s.navigate)
  const pages = useStore((s) => s.data.pages)
  const can = useCan('boards')
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState('')
  const [connecting, setConnecting] = useState<string | null>(null)
  const [selectedLink, setSelectedLink] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const dirty = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const load = () => { if (!dirty.current) api.board(id).then((b) => { setBoard(b); setError('') }).catch((e) => setError(e.message)) }
    load()
    return liveBus.on((c) => { if (c.area === 'boards') load() })
  }, [id])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const save = (data: BoardData) => {
    dirty.current = true
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      api.patchBoard(id, { data }).then(() => { dirty.current = false }).catch((e) => { dirty.current = false; alertDialog(e.message) })
    }, 500)
  }
  const change = (f: (d: BoardData) => BoardData) => setBoard((b) => { if (!b) return b; const data = f(b.data); save(data); return { ...b, data } })
  const patchCard = (cid: string, p: Partial<BoardCard>) => change((d) => ({ ...d, cards: d.cards.map((c) => (c.id === cid ? { ...c, ...p } : c)) }))

  // where a new card goes: the middle of what is in view, or the nearest place beside it that no card covers
  const spot = () => {
    const el = stage.current
    const x0 = el ? el.scrollLeft + el.clientWidth / 2 - CARD_W / 2 : 200
    const y0 = el ? el.scrollTop + el.clientHeight / 2 - 60 : 200
    const cards = board?.data.cards ?? []
    const free = (x: number, y: number) => cards.every((c) => Math.abs(c.x - x) > (c.w ?? CARD_W) + 16 || Math.abs(c.y - y) > 140)
    for (let ring = 0; ring < 6; ring++) {
      for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const x = Math.round(Math.max(0, Math.min(W - CARD_W, x0 + dx * (CARD_W + 24))))
        const y = Math.round(Math.max(0, Math.min(H - 120, y0 + dy * 160)))
        if (free(x, y)) return { x, y }
      }
    }
    return { x: Math.round(x0), y: Math.round(y0) }
  }
  const addNote = () => change((d) => ({ ...d, cards: [...d.cards, { id: newId(), kind: 'note', text: '', ...spot(), color: 0 }] }))
  const addPage = (pageId: string, at?: { x: number; y: number }) => {
    setPicking(false)
    change((d) => ({ ...d, cards: [...d.cards, { id: newId(), kind: 'page', pageId, ...(at ?? spot()) }] }))
  }
  const removeCard = (cid: string) => change((d) => ({ cards: d.cards.filter((c) => c.id !== cid), links: d.links.filter((l) => l.from !== cid && l.to !== cid) }))
  const clickCard = (cid: string) => {
    if (!connecting) return
    if (connecting !== cid && !board?.data.links.some((l) => (l.from === connecting && l.to === cid) || (l.from === cid && l.to === connecting))) {
      change((d) => ({ ...d, links: [...d.links, { id: newId(), from: connecting, to: cid }] }))
    }
    setConnecting(null)
  }
  const removeLink = (lid: string) => { change((d) => ({ ...d, links: d.links.filter((l) => l.id !== lid) })); setSelectedLink(null) }
  const labelLink = async (lid: string) => {
    const l = board?.data.links.find((x) => x.id === lid)
    const label = await askText('Label of the string', { initial: l?.label ?? '', placeholder: 'paid off', okLabel: 'Save' })
    if (label !== null) change((d) => ({ ...d, links: d.links.map((x) => (x.id === lid ? { ...x, label: label.trim() || undefined } : x)) }))
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, [contenteditable=true]')) return
      if (e.key === 'Escape') { setConnecting(null); setSelectedLink(null) }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLink && can) removeLink(selectedLink)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  // moving a card by its top bar
  const drag = (c: BoardCard) => (e: React.PointerEvent) => {
    if (!can || e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const sx = e.clientX, sy = e.clientY, ox = c.x, oy = c.y
    const el = (e.currentTarget as HTMLElement).closest('.board-card') as HTMLElement
    const move = (ev: PointerEvent) => {
      el.style.left = `${Math.max(0, Math.min(W - 80, ox + ev.clientX - sx))}px`
      el.style.top = `${Math.max(0, Math.min(H - 40, oy + ev.clientY - sy))}px`
      setBoard((b) => b && ({ ...b, data: { ...b.data, cards: b.data.cards.map((x) => (x.id === c.id ? { ...x, x: Math.max(0, Math.min(W - 80, ox + ev.clientX - sx)), y: Math.max(0, Math.min(H - 40, oy + ev.clientY - sy)) } : x)) } }))
    }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
      setBoard((b) => { if (b) save(b.data); return b })
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }

  const rename = async () => {
    if (!board) return
    const name = await askText('Rename board', { initial: board.name, okLabel: 'Rename' })
    if (!name?.trim()) return
    setBoard({ ...board, name: name.trim() })
    api.patchBoard(id, { name: name.trim() }).catch((e) => alertDialog(e.message))
  }
  const remove = async () => {
    if (!(await confirmDialog(`Delete the board "${board?.name}"? Its notes go with it; the pages stay.`, { okLabel: 'Delete', danger: true }))) return
    await api.deleteBoard(id)
    navigate({ type: 'boards' })
  }

  if (error) return <div className="view"><div className="error">{error}</div></div>
  if (!board) return <div className="view muted">Loading…</div>
  const byId = new Map(board.data.cards.map((c) => [c.id, c]))
  const center = (c: BoardCard) => ({ x: c.x + (c.w ?? CARD_W) / 2, y: c.y + 40 })

  return (
    <div className="board-view">
      <div className="board-bar">
        <a className="muted" onClick={() => navigate({ type: 'boards' })}>Boards</a>
        <span className="muted">/</span>
        <b className="grow ellipsis" onDoubleClick={can ? rename : undefined}>{board.name}</b>
        {connecting && <span className="board-hint">Click the card the string goes to. Escape stops.</span>}
        {selectedLink && can && (
          <>
            <button className="btn sm" onClick={() => labelLink(selectedLink)}>Label</button>
            <button className="btn sm" onClick={() => removeLink(selectedLink)}><Trash2 size={13} /> Cut string</button>
          </>
        )}
        {can && (
          <>
            <button className="btn sm" onClick={addNote}><StickyNote size={14} /> Note</button>
            <span style={{ position: 'relative' }}>
              <button className="btn sm" aria-expanded={picking} onClick={() => setPicking(!picking)}><FileText size={14} /> Page</button>
              {picking && <PageChooser onPick={(pid) => addPage(pid)} onClose={() => setPicking(false)} />}
            </span>
            <button className="btn sm" onClick={rename}>Rename</button>
            <button className="icon-btn" aria-label="Delete board" title="Delete board" onClick={remove}><Trash2 size={15} /></button>
          </>
        )}
      </div>
      <div
        ref={stage}
        className={`board-stage${connecting ? ' connecting' : ''}`}
        onDragOver={(e) => { if (can && e.dataTransfer.types.includes('page')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
        onDrop={(e) => {
          const pid = e.dataTransfer.getData('page')
          if (!can || !pid) return
          e.preventDefault()
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const el = e.currentTarget as HTMLElement
          addPage(pid, { x: Math.round(e.clientX - r.left + el.scrollLeft - CARD_W / 2), y: Math.round(e.clientY - r.top + el.scrollTop - 20) })
        }}
        onMouseDown={(e) => { if (e.target === e.currentTarget || (e.target as Element).classList.contains('board-canvas')) setSelectedLink(null) }}
      >
        <div className="board-canvas" style={{ width: W, height: H }}>
          <svg className="board-strings" width={W} height={H} aria-hidden={!board.data.links.length}>
            {board.data.links.map((l) => {
              const a = byId.get(l.from), b = byId.get(l.to)
              if (!a || !b) return null
              const p = center(a), q = center(b)
              const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2 + Math.min(60, Math.abs(p.x - q.x) / 8)
              return (
                <g key={l.id} className={`board-string${selectedLink === l.id ? ' selected' : ''}`} onClick={() => setSelectedLink(l.id)} onDoubleClick={() => can && labelLink(l.id)}>
                  <path d={`M${p.x},${p.y} Q${mx},${my} ${q.x},${q.y}`} className="hit" />
                  <path d={`M${p.x},${p.y} Q${mx},${my} ${q.x},${q.y}`} />
                  {l.label && <text x={(p.x + 2 * mx + q.x) / 4} y={(p.y + 2 * my + q.y) / 4 - 6} textAnchor="middle">{l.label}</text>}
                </g>
              )
            })}
          </svg>
          {board.data.cards.map((c) => {
            const page = c.kind === 'page' ? pages.find((p) => p.id === c.pageId) : null
            return (
              <div key={c.id} className={`board-card c${c.color ?? 0}${connecting === c.id ? ' from' : ''}`} style={{ left: c.x, top: c.y, width: c.w ?? CARD_W }} onClick={() => clickCard(c.id)}>
                <div className="board-card-bar" onPointerDown={drag(c)}>
                  {page ? <PageIcon page={page} size={13} /> : <StickyNote size={13} />}
                  <span className="grow" />
                  {can && (
                    <>
                      <button type="button" aria-label="String to another card" title="String to another card" onClick={(e) => { e.stopPropagation(); setConnecting(connecting === c.id ? null : c.id) }}><Link2 size={13} /></button>
                      {c.kind === 'note' && <button type="button" aria-label="Colour" title="Colour" onClick={(e) => { e.stopPropagation(); patchCard(c.id, { color: ((c.color ?? 0) + 1) % COLORS }) }}><Palette size={13} /></button>}
                      <button type="button" aria-label="Remove card" title="Remove from the board" onClick={(e) => { e.stopPropagation(); removeCard(c.id) }}><X size={13} /></button>
                    </>
                  )}
                </div>
                {c.kind === 'note' ? (
                  can ? <textarea className="board-note" value={c.text ?? ''} placeholder="Write a clue, a name, a question…" onChange={(e) => patchCard(c.id, { text: e.target.value })} rows={Math.max(2, Math.min(12, (c.text ?? '').split('\n').length + 1))} />
                    : <div className="board-note">{c.text}</div>
                ) : page ? (
                  <div className="board-page">
                    <a data-page-id={page.id} onClick={(e) => { e.stopPropagation(); if (!connecting) navigate({ type: 'page', id: page.id }, { newTab: e.ctrlKey || e.metaKey }) }}>{page.title || 'Untitled'}</a>
                    {page.portrait && <img src={page.portrait} alt="" loading="lazy" />}
                    {excerpt(page, 140) && <div className="muted board-page-text">{excerpt(page, 140)}</div>}
                  </div>
                ) : <div className="muted board-note">This page is gone.</div>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
