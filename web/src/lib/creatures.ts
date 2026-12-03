import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { loadSheet } from '../components/TableSheet'
import { useStore } from '../store'
import { xpOfCr, type RuleSystem } from '../tabletop/encounter'
import { dedupe, readSub, type Candidate } from '../tabletop/encounterGen'
import { totalLevel } from './levelup'
import { useLibrary } from './library'

// The creatures fights are made from (the encounter generator, enemies in generated dungeons): the world's own and the libraries', and the
// world's current party.

/** The world's own creatures: pages of monsters (and other pages with stat blocks), read from their sheets once. */
export function useWorldCreatures(on: boolean) {
  const pages = useStore((s) => s.data.pages)
  const index = useLibrary((s) => s.index)
  const [list, setList] = useState<Candidate[] | null>(null)
  const key = pages.filter((p) => p.type === 'monster' || p.hasStats).map((p) => p.id).join()
  useEffect(() => {
    if (!on) return
    let live = true
    const subs = new Map((index?.rows ?? []).filter((r) => r[1] === 'creature').map((r) => [r[0], r[4]]))
    const mine = pages.filter((p) => p.type === 'monster' || (p.hasStats && p.type !== 'character')).slice(0, 400)
    Promise.all(mine.map(async (p): Promise<Candidate | null> => {
      const r = await loadSheet(p.id)
      const s = r.sheet
      if (s?.kind === 'character') return null
      const fromLib = p.library ? subs.get(p.library) : undefined
      const sub = fromLib ? readSub(fromLib) : null
      const cr = s?.cr ?? sub?.cr ?? null
      const level = s?.pf2e?.level ?? null
      if (cr == null && level == null) return null
      const ranged = (s?.features?.actions ?? []).some((a) => /ranged (weapon |spell )?attack|range \d+/i.test(`${a.name} ${a.text}`))
      return { id: p.id, name: p.title, cr, xp: s?.xp ?? xpOfCr(cr), level, type: (s?.type || sub?.type || '').toLowerCase(), size: (s?.size || sub?.size || '').toLowerCase() || undefined, ...(ranged ? { ranged } : {}), source: 'world' }
    })).then((l) => { if (live) setList(l.filter((x): x is Candidate => !!x)) })
    return () => { live = false }
  }, [on, key, index])
  return list
}

/** The libraries that have creatures with a challenge rating, by source. */
export function useCreatureSources() {
  const index = useLibrary((s) => s.index)
  return useMemo(() => {
    if (!index) return []
    const n = new Map<string, number>()
    for (const r of index.rows) if (r[1] === 'creature' && readSub(r[4]).cr != null) n.set(r[3], (n.get(r[3]) ?? 0) + 1)
    return [...n].map(([id, count]) => ({ id, name: index.sources[id] ?? id, count })).sort((a, b) => a.name.localeCompare(b.name))
  }, [index])
}

/** Every creature to choose from: the world's (when `world`) and those of the chosen library sources (all when null); Pathfinder has only the world's. */
export function useCandidates(system: RuleSystem, world: boolean, sources: string[] | null) {
  const { index, loaded } = useLibrary()
  useEffect(() => { if (!loaded) useLibrary.getState().load().catch(() => undefined) }, [loaded])
  const all = useCreatureSources()
  const chosen = sources ?? all.map((x) => x.id)
  const mine = useWorldCreatures(world)
  const cands = useMemo(() => {
    const lib: Candidate[] = system === 'pf2e' ? [] : (index?.rows ?? []).filter((r) => r[1] === 'creature' && chosen.includes(r[3])).flatMap((r) => {
      const sub = readSub(r[4])
      return sub.cr == null ? [] : [{ id: `lib:${r[0]}`, name: r[2], cr: sub.cr, xp: xpOfCr(sub.cr), type: sub.type, size: sub.size, source: r[3] }]
    })
    return dedupe([...(world ? mine ?? [] : []), ...lib], system)
  }, [index, chosen.join(), world, mine, system])
  return { cands, world: mine, sources: all, chosen, index, loaded }
}

/** The world's current party: every character with a sheet, at its level; null while loading. */
export function useParty(wsId: string) {
  const [members, setMembers] = useState<{ name: string; level: number }[] | null>(null)
  useEffect(() => {
    api.party(wsId).then((ps) => setMembers(ps.map((p) => ({ name: p.title, level: totalLevel(p.sheet?.classes) })).filter((m) => m.level >= 1 && m.level <= 20)))
      .catch(() => setMembers([]))
  }, [wsId])
  return members
}

/** The world's rule system. */
export const useSystem = () => useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.settings?.system ?? '5e') as RuleSystem
