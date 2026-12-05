import { db } from './db.js'
import { PERMISSIONS } from './permissions.js'
import { FEATURES, isFeature, type Feature } from '../../web/src/lib/features.js'

/**
 * Features a GM turned off for a whole world (the list is shared with the app: web/src/lib/features.ts). The world's settings keep
 * only the switches that are off; the central hook in access.ts refuses a turned-off feature's own routes for everyone, GMs too.
 */

/** The switches as stored, cleaned: only known features, only false (off). */
export function cleanSwitches(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return {}
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([k, v]) => isFeature(k) && v === false).map(([k]) => [k, false]))
}

function switchesOf(ws: string): Record<string, boolean> {
  const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(ws) as { settings: string } | undefined
  try { return cleanSwitches(JSON.parse(row?.settings || '{}').features) } catch { return {} }
}

const WRITES = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])
const routesOf = (f: Feature): [string, RegExp][] => [
  ...(f.routes ?? []),
  ...PERMISSIONS.filter((p) => f.permissions?.includes(p.id)).flatMap((p) => p.routes),
]
const ROUTES = FEATURES.map((f) => ({ f, routes: routesOf(f) })).filter((x) => x.routes.length)

/** The turned-off feature this request belongs to, if any. */
export function offFeatureOfRoute(ws: string, method: string, path: string): Feature | undefined {
  const hits = ROUTES.filter(({ routes }) => routes.some(([m, re]) => (m === method || (m === '*' && WRITES.has(method))) && re.test(path)))
  if (!hits.length) return undefined
  const off = switchesOf(ws)
  return hits.find(({ f }) => off[f.id] === false)?.f
}
