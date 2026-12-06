import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { liveBus } from '../lib/bus'
import { alertDialog } from '../lib/dialog'
import { useStore } from '../store'
import { Select } from './Select'

// Fog of war for the wiki: pages the players came upon at the table (a token of the page shown, a pin that opens it, a
// handout naming it). The GM sets how the world handles them and answers the ones that wait.

type Found = Awaited<ReturnType<typeof api.discoveries>>[number]

export function DiscoverSetting({ wsId }: { wsId: string }) {
  const mode = useStore((s) => s.workspaces.find((w) => w.id === wsId)?.settings?.discover ?? 'off')
  return (
    <label className="row perms-shared">
      Pages found at the table
      <Select className="input" value={mode} title="What happens when the players come upon a page at the table" onChange={(v) => useStore.getState().setWorldSettings(wsId, { discover: v as 'off' | 'ask' | 'auto' }).catch((e) => alertDialog(e.message))}>
        <option value="off">Nothing happens</option>
        <option value="ask">Ask me before players can read them</option>
        <option value="auto">Players can read them at once</option>
      </Select>
      <span className="muted">(a token of the page shown on the map, a pin that opens it, a handout that names it; secret boxes stay secret)</span>
    </label>
  )
}

/** The pages found at the table. With `waiting`, only those the GM has not answered (for the table's panel). */
export function FoundPages({ wsId, waiting = false }: { wsId: string; waiting?: boolean }) {
  const [list, setList] = useState<Found[] | null>(null)
  const navigate = useStore((s) => s.navigate)
  const load = useCallback(() => { api.discoveries(wsId).then(setList).catch(() => setList([])) }, [wsId])
  useEffect(() => { load(); return liveBus.on((c) => { if (c.area === 'discoveries') load() }) }, [load])
  const decide = async (f: Found, reveal: boolean) => {
    try { await api.decideDiscovery(wsId, f.pageId, reveal); load() } catch (e: any) { alertDialog(e.message) }
  }
  const shown = (list ?? []).filter((f) => !waiting || f.state === 'pending')
  if (waiting && !shown.length) return null
  return (
    <div className="found-pages" role="group" aria-label="Pages found at the table">
      <b>{waiting ? 'Found at the table, waiting for you' : 'Pages found at the table'}</b>
      {list && !shown.length && <p className="muted">Nothing found yet.</p>}
      <ul>
        {shown.map((f) => (
          <li key={f.pageId} className="row">
            <button className="btn ghost sm" onClick={() => navigate({ type: 'page', id: f.pageId })}>{f.title || 'Untitled'}</button>
            <small className="muted">{f.via}{f.session != null ? `, session ${f.session}` : ''}</small>
            {f.state === 'pending'
              ? <><button className="btn sm primary" onClick={() => void decide(f, true)}>Let them read it</button><button className="btn sm" onClick={() => void decide(f, false)}>Keep it hidden</button></>
              : <small className="muted">{f.state === 'shown' ? 'they read it' : 'kept hidden'}</small>}
            {f.state === 'kept' && <button className="btn ghost sm" onClick={() => void decide(f, true)}>Let them read it after all</button>}
          </li>
        ))}
      </ul>
    </div>
  )
}
