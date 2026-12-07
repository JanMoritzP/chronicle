// An encounter met while travelling on the world map, waiting to open as a scene once the GM is at the table.
import { onTableMessage, sendTable } from './state'

export interface RoadScene { ws: string; name: string; notes: string; encounter?: string }
const KEY = 'chronicle-road-scene'

export function queueRoadScene(r: RoadScene) { sessionStorage.setItem(KEY, JSON.stringify(r)) }

/** Takes the waiting encounter for this world, once. */
export function takeRoadScene(ws: string): RoadScene | null {
  try {
    const r = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as RoadScene | null
    if (!r || r.ws !== ws) return null
    sessionStorage.removeItem(KEY)
    return r
  } catch { sessionStorage.removeItem(KEY); return null }
}

/** Makes the scene, with the encounter set out on it if one was named, and takes the GM there. */
export function openRoadScene(r: RoadScene) {
  const off = onTableMessage((m) => { if (m.t === 'scene.made') { off(); sendTable({ t: 'view', sceneId: m.id }) } })
  window.setTimeout(off, 10_000)
  sendTable({ t: 'scene.create', name: r.name.slice(0, 120), patch: { notes: r.notes.slice(0, 5000) }, ...(r.encounter ? { encounter: r.encounter } : {}) })
}
