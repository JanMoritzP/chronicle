import { useEffect, useState } from 'react'
import { formatDistance, measure } from '../tabletop/grid'
import { isLightSource, useTable } from '../tabletop/state'

/** How long the mouse rests on a token before its card shows, in milliseconds. */
const DELAY = 350

/**
 * A small card next to the mouse when it rests on a token: its hit points (or how hurt it looks), armor class, speed, height,
 * conditions and effects, and how far it is from one's own token. It shows only what this person was sent, so nothing
 * kept from a player can show here.
 */
export function TokenHover({ hover }: { hover: { id: string; x: number; y: number } | null }) {
  const [shown, setShown] = useState<{ id: string; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!hover) { setShown(null); return }
    if (shown?.id === hover.id) { setShown(hover); return }
    const t = window.setTimeout(() => setShown(hover), DELAY)
    return () => clearTimeout(t)
  }, [hover?.id, hover?.x, hover?.y])
  const token = useTable((s) => (shown ? s.tokens.find((t) => t.id === shown.id) ?? null : null))
  const from = useTable((s) => {
    if (!token) return null
    const me = s.you?.id
    const picked = s.tokens.find((t) => s.selected.includes(t.id) && t.id !== token.id && !isLightSource(t))
    return picked ?? s.tokens.find((t) => !!me && t.owners.includes(me) && t.id !== token.id && !isLightSource(t)) ?? null
  })
  const scene = useTable((s) => s.scenes.find((x) => x.id === s.sceneId) ?? null)
  const combat = useTable((s) => s.combat)
  const gm = useTable((s) => s.role === 'gm')
  if (!shown || !token || isLightSource(token)) return null
  const d = token.data as Record<string, any>
  const hp = d.hp as { value?: number; max?: number; temp?: number } | undefined
  const conditions = (d.conditions ?? []) as string[]
  const effects = (d.effects ?? []) as { id: string; name: string; rounds?: number | null }[]
  const init = combat.list.find((x) => x.tokenId === token.id)?.init
  const distance = from && scene ? formatDistance(measure([{ x: from.x, y: from.y }, { x: token.x, y: token.y }], scene).distance, scene.unit) : null
  const rows: [string, string][] = []
  if (hp && (hp.max ?? 0) > 0) rows.push(['Hit points', `${hp.value ?? 0} of ${hp.max}${hp.temp ? `, ${hp.temp} temporary` : ''}`])
  else if (typeof d.health === 'string') rows.push(['Looks', d.health.toLowerCase()])
  if (typeof d.ac === 'number') rows.push(['Armor class', String(d.ac)])
  if (typeof d.speed === 'number' && scene) rows.push(['Speed', `${d.speed} ${scene.unit}`])
  if (typeof d.elevation === 'number' && d.elevation !== 0 && scene) rows.push([d.elevation > 0 ? 'Up' : 'Down', `${Math.abs(d.elevation)} ${scene.unit}`])
  if (combat.active && init != null) rows.push(['Initiative', String(init)])
  if (distance) rows.push(['From ' + (from!.name || 'your token'), distance])
  // kept on screen: to the left of the mouse near the right edge, above it near the bottom
  const left = Math.min(shown.x + 18, window.innerWidth - 260)
  const top = Math.min(shown.y + 18, window.innerHeight - 40 - rows.length * 20 - (conditions.length || effects.length ? 48 : 0))
  return (
    <div className="tt-hover" role="tooltip" style={{ left, top }}>
      <b className="ellipsis">{token.name || 'Unnamed'}{gm && token.hidden ? <small className="muted"> hidden</small> : null}</b>
      {rows.length > 0 && (
        <dl>
          {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      {(conditions.length > 0 || effects.length > 0) && (
        <div className="tt-hover-chips">
          {conditions.map((c) => <span key={c} className="tt-chip on">{c}</span>)}
          {effects.map((e) => <span key={e.id} className="tt-chip">{e.name}{e.rounds != null ? ` (${e.rounds})` : ''}</span>)}
        </div>
      )}
    </div>
  )
}
