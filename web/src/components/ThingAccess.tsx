import { EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useStore } from '../store'
import type { AccessRule, Member } from '../types'
import { Select } from './Select'

let cached: { ws: string; at: number; members: Member[] } | null = null

/** The world's members who are not GMs, cached for a minute so a list of events does not ask once per row. */
function usePlayers(): Member[] {
  const wsId = useStore((s) => s.wsId)
  const [list, setList] = useState<Member[]>(cached && cached.ws === wsId ? cached.members : [])
  useEffect(() => {
    if (!wsId) return
    if (cached && cached.ws === wsId && Date.now() - cached.at < 60_000) { setList(cached.members); return }
    api.members(wsId).then((m) => { cached = { ws: wsId, at: Date.now(), members: m }; setList(m) }).catch(() => {})
  }, [wsId])
  return list.filter((m) => m.role !== 'owner' && m.role !== 'gm')
}

export const isHidden = (rule: AccessRule | null | undefined) => rule?.everyone === 'none' || Object.values(rule?.people ?? {}).some((l) => l === 'none')

/**
 * Who sees a map marker or a timeline event, for GMs. It can only hide: from every player but the ones ticked,
 * or from the ones ticked. Those who do not see the linked page never see it either.
 */
export function ThingAccess({ rule, onChange }: { rule: AccessRule | null | undefined; onChange: (rule: AccessRule | null) => void }) {
  const players = usePlayers()
  const hidden = rule?.everyone === 'none'
  const people = rule?.people ?? {}
  // the people list holds the exceptions to the default: shown to some when hidden, hidden from some when shown
  const ticked = (id: string) => (hidden ? people[id] === 'view' : people[id] === 'none')
  const set = (nextHidden: boolean, nextPeople: Record<string, 'view' | 'none'>) => {
    const keep = Object.fromEntries(Object.entries(nextPeople).filter(([, l]) => (nextHidden ? l === 'view' : l === 'none')))
    onChange(!nextHidden && !Object.keys(keep).length ? null : { ...(nextHidden ? { everyone: 'none' as const } : {}), ...(Object.keys(keep).length ? { people: keep } : {}) })
  }
  const toggle = (id: string, on: boolean) => {
    const next = { ...people } as Record<string, 'view' | 'none'>
    if (on) next[id] = hidden ? 'view' : 'none'; else delete next[id]
    set(hidden, next)
  }
  return (
    <div className="field thing-access">
      <span><EyeOff size={12} /> Who sees it</span>
      <Select className="input" title="Who sees it" value={hidden ? 'gm' : 'all'} onChange={(v) => set(v === 'gm', {})}>
        <option value="all">Everyone who sees its page</option>
        <option value="gm">Only GMs</option>
      </Select>
      {players.length > 0 && (
        <div className="access-people">
          <small className="muted">{hidden ? 'Also shown to' : 'Hidden from'}</small>
          {players.map((m) => (
            <label key={m.id} className="row access-person">
              <input type="checkbox" checked={ticked(m.id)} onChange={(e) => toggle(m.id, e.target.checked)} /> {m.username}
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
