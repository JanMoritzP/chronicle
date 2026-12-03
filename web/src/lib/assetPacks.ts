import type { AssetLibrary } from '../tabletop/assets'
import type { MapLook } from '../tabletop/mapdoc'
import { packAssets, type FolderFix, type PackGroup } from '../tabletop/packs'
import { lookFor, resolveLook, type LookChoice, type PackFloor, type PackWall } from '../tabletop/packLooks'

// Talking to the server about asset packs (server/src/routes/assetpacks.ts). What the dungeon generator furnishes with is fetched once per pack
// and kept until the pack changes.

export interface PackSummary {
  id: string; name: string; root?: string; ppc: number
  status: 'scanning' | 'ready' | 'failed'; done: number; total: number; error: string | null
  /** pictures found, things (pictures grouped with their variants) and things the generator can furnish with */
  pictures: number; things: number; furnishing: number
}
export interface PackFolder { path: string; pictures: number; things: number; furnishing: number; fns: Record<string, number>; skip: number; facing: number; sample?: string }

async function json<T>(r: Promise<Response>): Promise<T> {
  const res = await r
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`)
  return body as T
}
const send = (method: string, url: string, body?: unknown) => fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })

const libraries = new Map<string, Promise<AssetLibrary>>()
export interface PackLooks { floors: PackFloor[]; walls: PackWall[]; chosen: Record<string, LookChoice> }
let looks: Promise<PackLooks> | null = null
const forgetLooks = () => { looks = null }

export const packsApi = {
  list: () => json<PackSummary[]>(fetch('/api/asset-packs')),
  add: (root: string, name?: string) => json<PackSummary>(send('POST', '/api/asset-packs', { root, ...(name ? { name } : {}) })),
  patch: (id: string, b: { name?: string; ppc?: number; folders?: Record<string, FolderFix | null> }) => { libraries.delete(id); forgetLooks(); return json<PackSummary>(send('PATCH', `/api/asset-packs/${id}`, b)) },
  rescan: (id: string) => { libraries.delete(id); forgetLooks(); return json<{ ok: true }>(send('POST', `/api/asset-packs/${id}/rescan`, {})) },
  remove: (id: string) => { libraries.delete(id); forgetLooks(); return json<{ ok: true }>(send('DELETE', `/api/asset-packs/${id}`)) },
  folders: (id: string) => json<{ ppc: number; fixes: Record<string, FolderFix>; folders: PackFolder[] }>(fetch(`/api/asset-packs/${id}/folders`)),
  search: (id: string, o: { q?: string; folder?: string; offset?: number; limit?: number; all?: boolean }) => {
    const p = new URLSearchParams()
    if (o.q) p.set('q', o.q)
    if (o.folder) p.set('folder', o.folder)
    if (o.offset) p.set('offset', String(o.offset))
    if (o.limit) p.set('limit', String(o.limit))
    if (o.all) p.set('all', '1')
    return json<{ total: number; items: PackGroup[] }>(fetch(`/api/asset-packs/${id}/search?${p}`))
  },
  /** The floors and walls of every pack, and what the GM chose for each kind of dungeon. */
  looks: (): Promise<PackLooks> => {
    if (!looks) { looks = json<PackLooks>(fetch('/api/asset-packs/looks')); looks.catch(forgetLooks) }
    return looks
  },
  /** Keeps the GM's choice for a kind of dungeon; an empty choice goes back to what the rules propose. */
  chooseLook: async (kind: string, choice: LookChoice) => { await json(send('PUT', `/api/asset-packs/looks/${kind}`, choice)); forgetLooks() },
  /** What the dungeon generator can furnish with from a pack. */
  library: (p: PackSummary): Promise<AssetLibrary> => {
    let l = libraries.get(p.id)
    if (!l) {
      l = json<{ items: PackGroup[] }>(fetch(`/api/asset-packs/${p.id}/library`))
        .then((r) => ({ id: p.id, name: p.name, note: 'an imported asset pack', assets: packAssets(p.id, r.items) }))
      l.catch(() => libraries.delete(p.id))
      libraries.set(p.id, l)
    }
    return l
  },
}

/** A small preview of a picture of a pack. */
export const thumbUrl = (url: string) => `${url}?thumb=1`

/** The floors and walls a kind of dungeon is drawn with, from the packs; undefined when the packs have none. */
export function packLookFor(l: PackLooks, kind: string, name: string): MapLook | undefined {
  if (!l.floors.length && !l.walls.length) return undefined
  const look = resolveLook(name, l.floors, l.walls, lookFor(kind, l.floors, l.walls, l.chosen[kind]))
  return Object.keys(look.floors).length || look.wall ? look : undefined
}
