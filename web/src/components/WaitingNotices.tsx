import { dismiss, useNotices } from '../lib/notices'
import { useStore } from '../store'
import { useFeature } from '../lib/useFeature'
import { rememberTable } from '../tabletop/state'

// On the home page: what tables played by post have waiting for this person in this world, with a way to the table.

export function WaitingNotices() {
  const wsId = useStore((s) => s.wsId)
  const list = useNotices((s) => s.list.filter((n) => n.ws === wsId))
  const on = useFeature('tabletop')
  if (!list.length || !on || !wsId) return null
  const go = (table: string | null) => { rememberTable(wsId, table); useStore.getState().navigate({ type: 'tabletop' }) }
  return (
    <section className="card" aria-label="Waiting for you" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <b>Waiting for you</b>
      <ul className="notice-list">
        {list.slice(0, 8).map((n) => (
          <li key={n.id}>
            <span className="grow">{n.text}</span>
            <button className="btn sm" onClick={() => go(n.table)}>Go to the table</button>
            <button className="btn ghost sm" aria-label="Dismiss" onClick={() => dismiss([n.id])}>Dismiss</button>
          </li>
        ))}
      </ul>
    </section>
  )
}
