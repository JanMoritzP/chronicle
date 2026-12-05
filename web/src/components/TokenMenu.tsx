import { ArrowDownToLine, ArrowUpToLine, Copy, Crosshair, Eye, EyeOff, FileText, HeartPulse, Lock, LockOpen, RotateCw, SlidersHorizontal, Swords, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { askText, confirmDialog } from '../lib/dialog'
import { nextName } from '../lib/tokenNames'
import { useStore } from '../store'
import { sendTable, toggleTargets, useTable } from '../tabletop/state'

// The menu a right-click on a token opens (a long press on a touch screen): the things one does to a token most,
// without looking for them in the side panel. With more tokens selected, it acts on all of them where that makes sense.

export function TokenMenu({ id, x, y, onClose, onEdit }: { id: string; x: number; y: number; onClose: () => void; onEdit: () => void }) {
  const token = useTable((s) => s.tokens.find((t) => t.id === id))
  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const role = useTable((s) => s.role)
  const you = useTable((s) => s.you)
  const settings = useTable((s) => s.settings)
  const combat = useTable((s) => s.combat)
  const sceneId = useTable((s) => s.sceneId)
  const gridSize = useTable((s) => s.scenes.find((x) => x.id === s.sceneId)?.gridSize ?? 70)
  const box = useRef<HTMLDivElement>(null)
  // the right-click that opened the menu is followed by the browser's own context menu event; that one must not close it
  const opened = useRef(performance.now())
  // keep the whole menu on the screen
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.right > window.innerWidth - 8) el.style.left = `${Math.max(8, window.innerWidth - r.width - 8)}px`
    if (r.bottom > window.innerHeight - 8) el.style.top = `${Math.max(8, window.innerHeight - r.height - 8)}px`
  }, [x, y])
  if (!token) return null
  const gm = role === 'gm'
  const mine = !!you && token.owners.includes(you.id)
  const canStats = gm || (role === 'player' && settings.playersEditOwnStats && mine)
  const group = selected.includes(id) ? tokens.filter((t) => selected.includes(t.id)) : [token]
  const many = group.length > 1
  const inFight = new Set(combat.list.map((c) => c.tokenId))
  const outOfFight = group.filter((t) => !inFight.has(t.id))
  const hasHp = !!(token.data.hp as { max?: number } | undefined)?.max
  const act = (f: () => unknown) => () => { onClose(); void f() }
  const patchAll = (p: Record<string, unknown>) => { for (const t of group) sendTable({ t: 'token.update', id: t.id, patch: p }) }
  const hp = async (sign: 1 | -1) => {
    const raw = await askText(sign === 1 ? 'Damage taken' : 'Healing received', { label: many ? `Amount for each of the ${group.length}` : 'Amount', placeholder: '7', okLabel: sign === 1 ? 'Take damage' : 'Heal' })
    const n = Math.abs(parseInt(raw ?? '', 10))
    if (n) for (const t of group) if (gm || t.owners.includes(you?.id ?? '')) sendTable({ t: 'token.stat', id: t.id, damage: sign * n })
  }
  const duplicate = () => {
    if (!sceneId) return
    const taken = tokens.map((t) => t.name)
    for (const t of group) {
      const name = t.name ? nextName(t.name, taken) : ''
      taken.push(name)
      sendTable({ t: 'token.add', sceneId, token: { name, x: t.x + gridSize, y: t.y, size: t.size, rotation: t.rotation, image: t.image, color: t.color, hidden: t.hidden, owners: t.owners, data: t.data, ...(t.pageId ? { pageId: t.pageId } : {}) } })
    }
  }
  const myTargets = useTable.getState().targets[you?.id ?? ''] ?? []
  const targeted = group.every((t) => myTargets.includes(t.id))
  const title = many ? `${group.length} tokens` : token.name || 'Token'
  return (
    <div className="overlay" style={{ background: 'transparent', padding: 0 }} onMouseDown={onClose} onContextMenu={(e) => { e.preventDefault(); if (performance.now() - opened.current > 400) onClose() }}>
      <div className="menu tt-token-menu" role="menu" aria-label={`${title}: actions`} ref={box} style={{ left: x, top: y }} onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
        <div className="tt-menu-title ellipsis">{title}</div>
        {canStats && hasHp && <button role="menuitem" onClick={act(() => hp(1))}><HeartPulse size={14} /> Damage…</button>}
        {canStats && hasHp && <button role="menuitem" onClick={act(() => hp(-1))}><HeartPulse size={14} /> Heal…</button>}
        {!many && token.pageId && <button role="menuitem" onClick={act(() => useStore.getState().navigate({ type: 'page', id: token.pageId! }))}><FileText size={14} /> Open the page</button>}
        {role !== 'spectator' && <button role="menuitem" onClick={act(() => toggleTargets(group.map((t) => t.id)))}><Crosshair size={14} /> {targeted ? 'Stop targeting' : 'Target'}</button>}
        {role !== 'spectator' && myTargets.length > 0 && !targeted && <button role="menuitem" onClick={act(() => toggleTargets([], true))}><Crosshair size={14} /> Clear my targets</button>}
        <button role="menuitem" onClick={act(onEdit)}><SlidersHorizontal size={14} /> Conditions and more…</button>
        {gm && outOfFight.length > 0 && <button role="menuitem" onClick={act(() => sendTable({ t: 'combat.add', tokenIds: outOfFight.map((t) => t.id) }))}><Swords size={14} /> Add to the fight</button>}
        {gm && outOfFight.length === 0 && <button role="menuitem" onClick={act(() => sendTable({ t: 'combat.remove', ids: combat.list.filter((c) => c.tokenId && group.some((t) => t.id === c.tokenId)).map((c) => c.id) }))}><Swords size={14} /> Take out of the fight</button>}
        {(gm || mine) && <button role="menuitem" onClick={act(() => { for (const t of group) if (gm || t.owners.includes(you?.id ?? '')) sendTable({ t: 'token.update', id: t.id, patch: { rotation: (t.rotation + 45) % 360 } }) })}><RotateCw size={14} /> Turn 45°</button>}
        {gm && <>
          <div className="menu-sep" />
          <button role="menuitem" onClick={act(() => patchAll({ hidden: !token.hidden }))}>{token.hidden ? <><Eye size={14} /> Show to the players</> : <><EyeOff size={14} /> Hide from the players</>}</button>
          <button role="menuitem" onClick={act(() => patchAll({ locked: !token.locked }))}>{token.locked ? <><LockOpen size={14} /> Unlock</> : <><Lock size={14} /> Lock in place</>}</button>
          <button role="menuitem" onClick={act(() => patchAll({ z: Math.min(1000, Math.max(...tokens.map((t) => t.z)) + 1) }))}><ArrowUpToLine size={14} /> Bring to front</button>
          <button role="menuitem" onClick={act(() => patchAll({ z: Math.max(-1000, Math.min(...tokens.map((t) => t.z)) - 1) }))}><ArrowDownToLine size={14} /> Send to back</button>
          <button role="menuitem" onClick={act(duplicate)}><Copy size={14} /> Duplicate</button>
          <div className="menu-sep" />
          <button role="menuitem" className="danger" onClick={act(async () => { if (await confirmDialog(many ? `${group.length} tokens are removed from the scene for everyone.` : `“${token.name || 'This token'}” is removed from the scene for everyone.`, { title: many ? 'Delete tokens' : 'Delete token', okLabel: 'Delete', danger: true })) sendTable({ t: 'token.delete', ids: group.map((t) => t.id) }) })}><Trash2 size={14} /> Delete</button>
        </>}
      </div>
    </div>
  )
}
