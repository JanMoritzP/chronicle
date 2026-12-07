import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyInstance } from 'fastify'
import sharp from 'sharp'
import { z } from 'zod'
import { requireEditor, requireUser } from '../auth.js'
import { accessOf } from '../access.js'
import { config } from '../config.js'
import { db, now } from '../db.js'
import { parseRule, seesThing } from '../pageAccess.js'
import { uid } from '../pages.js'
import { worldRole } from '../access.js'
import { withInline } from '../chat.js'
import { cryptoRng } from '../dice.js'
import { publishWorld } from '../live.js'
import { parseEntries, pick } from '../tables.js'
import { encountersOf } from './encounters.js'
import { hoursText, namedEncounter, PACES, regionChecks, travelHours, type Pt } from '../travel.js'

const MAX_MAP_BYTES = 600 * 1024 * 1024
const EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/avif': '.avif' }

const mapDir = (id: string) => path.join(config.dataDir, 'maps', id)

interface MapRow {
  id: string; workspace_id: string; parent_map_id: string | null; name: string; width: number | null; height: number | null
  max_zoom: number | null; status: string; error: string | null; source_ext: string | null; scale_m_per_px: number | null; created_at: number
}
interface ItemRow {
  id: string; map_id: string; layer_id: string | null; kind: string; title: string; geometry: string; page_id: string | null
  target_map_id: string | null; style: string; time_mode: string; keyframes: string; journey: string | null
  created_at: number; updated_at: number; access: string | null
}

const mapOut = (m: MapRow) => ({
  id: m.id, workspaceId: m.workspace_id, parentMapId: m.parent_map_id, name: m.name, width: m.width, height: m.height,
  maxZoom: m.max_zoom, status: m.status, error: m.error, scale: m.scale_m_per_px, createdAt: m.created_at,
})
const itemOut = (i: ItemRow) => ({
  id: i.id, mapId: i.map_id, layerId: i.layer_id, kind: i.kind, title: i.title, geometry: JSON.parse(i.geometry),
  pageId: i.page_id, targetMapId: i.target_map_id, style: JSON.parse(i.style), timeMode: i.time_mode,
  keyframes: JSON.parse(i.keyframes), journey: i.journey ? JSON.parse(i.journey) : null, access: parseRule(i.access),
})

// ---------- tiling: one image at a time, so a huge map can't starve the server ----------
const queue: string[] = []
let running = false

function enqueue(id: string) {
  if (!queue.includes(id)) queue.push(id)
  if (!running) void drain()
}

async function drain() {
  running = true
  while (queue.length) {
    const id = queue.shift()!
    try { await tileMap(id) } catch (e: any) {
      console.error('Tiling failed for map', id, e)
      db.prepare("UPDATE maps SET status='error', error=? WHERE id=?").run(String(e?.message ?? e).slice(0, 300), id)
    }
  }
  running = false
}

async function tileMap(id: string) {
  const row = db.prepare('SELECT * FROM maps WHERE id = ?').get(id) as MapRow | undefined
  if (!row?.source_ext) return
  const dir = mapDir(id)
  const src = path.join(dir, 'source' + row.source_ext)
  const tiles = path.join(dir, 'tiles')
  fs.rmSync(tiles, { recursive: true, force: true })
  const meta = await sharp(src, { limitInputPixels: false }).metadata()
  const swap = (meta.orientation ?? 1) >= 5
  const width = swap ? meta.height! : meta.width!
  const height = swap ? meta.width! : meta.height!
  // "google" layout = Leaflet's own grid: zoom z, tile folder z/y/x, edge tiles padded to 256 so nothing is stretched.
  await sharp(src, { limitInputPixels: false })
    .rotate()
    .webp({ quality: 82 })
    .tile({ size: 256, layout: 'google', container: 'fs', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toFile(tiles)
  const levels = fs.readdirSync(tiles).filter((n) => /^\d+$/.test(n)).map(Number)
  db.prepare("UPDATE maps SET status='ready', error=NULL, width=?, height=?, max_zoom=? WHERE id=?")
    .run(width, height, Math.max(...levels), id)
}

/** Maps still marked "processing" were interrupted by a restart; start them again. */
export function resumeTiling() {
  const rows = db.prepare("SELECT id FROM maps WHERE status = 'processing'").all() as { id: string }[]
  for (const r of rows) enqueue(r.id)
}

const num = z.number().finite()
const pt = z.tuple([num, num])
const geometry = z.union([pt, z.array(pt).min(2).max(5000)])
const keyframes = z.array(z.object({ t: z.number().int(), geometry: geometry.optional(), hidden: z.boolean().optional() })).max(500)
const journey = z.object({
  mode: z.string().max(40).default('foot'),
  waypoints: z.array(z.object({ arrive: z.number().int().nullable(), depart: z.number().int().nullable() })).max(5000),
}).nullable()

const itemBody = z.object({
  layerId: z.string().nullable().optional(),
  kind: z.enum(['point', 'line', 'polygon']),
  title: z.string().max(200).default(''),
  geometry,
  pageId: z.string().nullable().optional(),
  targetMapId: z.string().nullable().optional(),
  style: z.record(z.string(), z.any()).default({}),
  timeMode: z.enum(['static', 'timed', 'journey']).default('static'),
  keyframes: keyframes.default([]),
  journey: journey.optional(),
})

// Not itemBody.partial(): that would still apply the .default() values and reset omitted fields.
const itemPatch = z.object({
  layerId: z.string().nullable().optional(),
  title: z.string().max(200).optional(),
  geometry: geometry.optional(),
  pageId: z.string().nullable().optional(),
  targetMapId: z.string().nullable().optional(),
  style: z.record(z.string(), z.any()).optional(),
  timeMode: z.enum(['static', 'timed', 'journey']).optional(),
  keyframes: keyframes.optional(),
  journey: journey.optional(),
})

function geometryMatchesKind(kind: string, g: unknown): boolean {
  if (kind === 'point') return Array.isArray(g) && g.length === 2 && typeof g[0] === 'number'
  const ok = Array.isArray(g) && Array.isArray(g[0])
  if (!ok) return false
  return kind === 'line' ? (g as unknown[]).length >= 2 : (g as unknown[]).length >= 3
}

export async function mapRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/maps', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    return (db.prepare('SELECT * FROM maps WHERE workspace_id = ? ORDER BY created_at').all(ws) as MapRow[]).map(mapOut)
  })

  app.post('/api/workspaces/:ws/maps', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const file = await req.file({ limits: { fileSize: MAX_MAP_BYTES, files: 1 } })
    if (!file) return reply.code(400).send({ error: 'no file' })
    const ext = EXT[file.mimetype]
    if (!ext) { file.file.resume(); return reply.code(415).send({ error: 'Maps must be PNG, JPEG, WebP or AVIF' }) }
    const field = (n: string) => { const f = file.fields[n] as any; return typeof f?.value === 'string' ? f.value : '' }
    const parent = field('parentMapId') || null
    const name = (field('name') || file.filename.replace(/\.[^.]+$/, '') || 'Map').slice(0, 100)
    const id = uid()
    const dir = mapDir(id)
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, 'source' + ext)
    await pipeline(file.file, fs.createWriteStream(dest))
    if (file.file.truncated) { fs.rmSync(dir, { recursive: true, force: true }); return reply.code(413).send({ error: 'Map image too large (limit 600 MB)' }) }
    try { await sharp(dest, { limitInputPixels: false }).metadata() } catch {
      fs.rmSync(dir, { recursive: true, force: true })
      return reply.code(415).send({ error: 'Could not read that image' })
    }
    db.prepare('INSERT INTO maps(id,workspace_id,parent_map_id,name,status,source_ext,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(id, ws, parent, name, 'processing', ext, now())
    db.prepare('INSERT INTO map_layers(id,map_id,name,sort) VALUES(?,?,?,0)').run(uid(), id, 'Default')
    enqueue(id)
    return mapOut(db.prepare('SELECT * FROM maps WHERE id = ?').get(id) as MapRow)
  })

  app.get('/api/maps/:id', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const m = db.prepare('SELECT * FROM maps WHERE id = ?').get(id) as MapRow | undefined
    if (!m) return reply.code(404).send({ error: 'not found' })
    const layers = db.prepare('SELECT id, name, sort, visible FROM map_layers WHERE map_id = ? ORDER BY sort, rowid').all(id)
      .map((l: any) => ({ ...l, visible: !!l.visible }))
    const a = accessOf(req, m.workspace_id)
    // a pin of a page kept from this person is kept from them too, and so is one hidden on its own
    const items = (db.prepare('SELECT * FROM map_items WHERE map_id = ?').all(id) as ItemRow[]).filter((i) => seesThing(a, i.access, i.page_id)).map(itemOut)
    return { ...mapOut(m), layers, items }
  })

  app.patch('/api/maps/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({
      name: z.string().min(1).max(100).optional(),
      parentMapId: z.string().nullable().optional(),
      scale: z.number().positive().nullable().optional(),
    }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    if (b.data.parentMapId === id) return reply.code(400).send({ error: 'A map cannot be its own parent' })
    if (b.data.parentMapId) {
      // refuse cycles
      let cur: string | null = b.data.parentMapId
      for (let n = 0; cur && n < 50; n++) {
        if (cur === id) return reply.code(400).send({ error: 'That would create a loop' })
        cur = (db.prepare('SELECT parent_map_id p FROM maps WHERE id = ?').get(cur) as any)?.p ?? null
      }
    }
    if (b.data.name !== undefined) db.prepare('UPDATE maps SET name = ? WHERE id = ?').run(b.data.name, id)
    if (b.data.parentMapId !== undefined) db.prepare('UPDATE maps SET parent_map_id = ? WHERE id = ?').run(b.data.parentMapId, id)
    if (b.data.scale !== undefined) db.prepare('UPDATE maps SET scale_m_per_px = ? WHERE id = ?').run(b.data.scale, id)
    return { ok: true }
  })

  app.delete('/api/maps/:id', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('DELETE FROM maps WHERE id = ?').run(id)
    fs.rmSync(mapDir(id), { recursive: true, force: true })
    return { ok: true }
  })

  app.get('/api/maps/:id/t/:z/:y/:file', { preHandler: requireUser }, async (req, reply) => {
    const { id, z: zoom, y, file } = req.params as { id: string; z: string; y: string; file: string }
    if (!/^[0-9a-f-]{36}$/.test(id) || !/^\d{1,2}$/.test(zoom) || !/^\d{1,6}$/.test(y) || !/^\d{1,6}\.webp$/.test(file)) return reply.code(404).send()
    const p = path.join(mapDir(id), 'tiles', zoom, y, file)
    if (!fs.existsSync(p)) return reply.code(404).send()
    return reply.header('Content-Type', 'image/webp').header('Cache-Control', 'private, max-age=31536000, immutable').send(fs.createReadStream(p))
  })

  // ---------- layers ----------
  app.post('/api/maps/:id/layers', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ name: z.string().min(1).max(60) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'name required' })
    const sort = ((db.prepare('SELECT MAX(sort) m FROM map_layers WHERE map_id = ?').get(id) as any).m ?? -1) + 1
    const lid = uid()
    db.prepare('INSERT INTO map_layers(id,map_id,name,sort) VALUES(?,?,?,?)').run(lid, id, b.data.name, sort)
    return { id: lid, name: b.data.name, sort, visible: true }
  })

  app.patch('/api/layers/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ name: z.string().min(1).max(60).optional(), visible: z.boolean().optional(), sort: z.number().int().optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    if (b.data.name !== undefined) db.prepare('UPDATE map_layers SET name = ? WHERE id = ?').run(b.data.name, id)
    if (b.data.visible !== undefined) db.prepare('UPDATE map_layers SET visible = ? WHERE id = ?').run(b.data.visible ? 1 : 0, id)
    if (b.data.sort !== undefined) db.prepare('UPDATE map_layers SET sort = ? WHERE id = ?').run(b.data.sort, id)
    return { ok: true }
  })

  app.delete('/api/layers/:id', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('DELETE FROM map_layers WHERE id = ?').run(id)
    return { ok: true }
  })

  // ---------- items ----------
  app.post('/api/maps/:id/items', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = itemBody.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad item' })
    const d = b.data
    if (!geometryMatchesKind(d.kind, d.geometry)) return reply.code(400).send({ error: 'geometry does not fit the item kind' })
    if (d.timeMode === 'journey' && d.kind !== 'line') return reply.code(400).send({ error: 'Only lines can be journeys' })
    const iid = uid()
    db.prepare(
      `INSERT INTO map_items(id,map_id,layer_id,kind,title,geometry,page_id,target_map_id,style,time_mode,keyframes,journey,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(iid, id, d.layerId ?? null, d.kind, d.title, JSON.stringify(d.geometry), d.pageId ?? null, d.targetMapId ?? null,
      JSON.stringify(d.style), d.timeMode, JSON.stringify(d.keyframes), d.journey ? JSON.stringify(d.journey) : null, now(), now())
    return itemOut(db.prepare('SELECT * FROM map_items WHERE id = ?').get(iid) as ItemRow)
  })

  app.patch('/api/items/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const cur = db.prepare('SELECT * FROM map_items WHERE id = ?').get(id) as ItemRow | undefined
    if (!cur || !seesThing(accessOf(req), cur.access, cur.page_id)) return reply.code(404).send({ error: 'not found' })
    const b = itemPatch.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad item' })
    const d = b.data
    const timeMode = d.timeMode ?? cur.time_mode
    // A line either changes over time or is a journey, never both.
    if (timeMode === 'journey' && cur.kind !== 'line') return reply.code(400).send({ error: 'Only lines can be journeys' })
    if (timeMode === 'journey' && (d.keyframes ?? JSON.parse(cur.keyframes)).length) return reply.code(400).send({ error: 'A journey line cannot also change over time' })
    if (d.geometry !== undefined && !geometryMatchesKind(cur.kind, d.geometry)) return reply.code(400).send({ error: 'geometry does not fit the item kind' })
    db.prepare(
      `UPDATE map_items SET layer_id=?, title=?, geometry=?, page_id=?, target_map_id=?, style=?, time_mode=?, keyframes=?, journey=?, updated_at=? WHERE id=?`,
    ).run(
      d.layerId !== undefined ? d.layerId : cur.layer_id,
      d.title ?? cur.title,
      d.geometry !== undefined ? JSON.stringify(d.geometry) : cur.geometry,
      d.pageId !== undefined ? d.pageId : cur.page_id,
      d.targetMapId !== undefined ? d.targetMapId : cur.target_map_id,
      d.style !== undefined ? JSON.stringify(d.style) : cur.style,
      timeMode,
      d.keyframes !== undefined ? JSON.stringify(d.keyframes) : cur.keyframes,
      d.journey !== undefined ? (d.journey ? JSON.stringify(d.journey) : null) : cur.journey,
      now(), id,
    )
    return itemOut(db.prepare('SELECT * FROM map_items WHERE id = ?').get(id) as ItemRow)
  })

  // ---------- travel: the party's marker moves, the world clock with it, and the regions on the way roll their tables ----------
  app.get('/api/workspaces/:ws/rolltables', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    if (worldRole(req.user!, ws) !== 'gm') return reply.code(403).send({ error: 'Only a GM sees the roll tables.' })
    return (db.prepare('SELECT id, name, secret FROM roll_tables WHERE workspace_id = ? ORDER BY name COLLATE NOCASE').all(ws) as { id: string; name: string; secret: number }[])
      .map((t) => ({ id: t.id, name: t.name, secret: !!t.secret }))
  })

  app.post('/api/maps/:id/travel', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ item: z.string(), to: pt, pace: z.string().max(20).default('foot') }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const map = db.prepare('SELECT * FROM maps WHERE id = ?').get(id) as MapRow | undefined
    if (!map) return reply.code(404).send({ error: 'not found' })
    const ws = map.workspace_id
    if (worldRole(req.user!, ws) !== 'gm') return reply.code(403).send({ error: 'Only a GM moves the party across the map.' })
    if (!map.scale_m_per_px) return reply.code(400).send({ error: 'Set the scale of this map first, so the distance is known.' })
    const item = db.prepare("SELECT * FROM map_items WHERE id = ? AND map_id = ? AND kind = 'point'").get(b.data.item, id) as ItemRow | undefined
    if (!item) return reply.code(404).send({ error: 'That marker is not on this map.' })
    const from = JSON.parse(item.geometry) as Pt
    const to = b.data.to as Pt
    const pace = PACES[b.data.pace] ? b.data.pace : 'foot'
    const meters = Math.hypot(to[0] - from[0], to[1] - from[1]) * map.scale_m_per_px
    const { days, hours } = travelHours(meters, pace)

    // the regions crossed, each rolled once a day spent in it, at "1 in N"
    const known = encountersOf(ws)
    const tables = new Map((db.prepare('SELECT id, name, entries FROM roll_tables WHERE workspace_id = ?').all(ws) as { id: string; name: string; entries: string }[]).map((t) => [t.id, t]))
    const met: { day: number; region: string; table: string; text: string; encounter: { id: string; name: string } | null }[] = []
    for (const r of db.prepare("SELECT * FROM map_items WHERE map_id = ? AND kind = 'polygon'").all(id) as ItemRow[]) {
      const style = JSON.parse(r.style) as { encounters?: { table?: unknown; chance?: unknown } }
      const table = typeof style.encounters?.table === 'string' ? tables.get(style.encounters.table) : undefined
      if (!table) continue
      const chance = Math.min(100, Math.max(1, Math.round(Number(style.encounters?.chance) || 6)))
      const entries = parseEntries(table.entries)
      for (const day of regionChecks(from, to, JSON.parse(r.geometry) as Pt[], days)) {
        if (cryptoRng(chance) !== 1) continue
        const hit = pick(entries, cryptoRng)
        if (!hit) continue
        const text = withInline(entries[hit.index].text, cryptoRng).map((p) => (p.t === 'roll' ? String(p.roll.total) : p.text)).join('').trim()
        const enc = namedEncounter(text, known)
        met.push({ day, region: r.title || 'A region', table: table.name, text, encounter: enc ? { id: enc.id, name: enc.name } : null })
      }
    }
    met.sort((x, y) => x.day - y.day)

    db.prepare('UPDATE map_items SET geometry = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(to), now(), item.id)
    // the date in the world moves on, when the world keeps one
    const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(ws) as { settings: string } | undefined
    let world: { clock?: { t?: unknown; hour?: unknown }; nextSession?: unknown } = {}
    try { world = JSON.parse(row?.settings ?? '{}') } catch { /* keep none */ }
    let clock: { t: number; hour: number } | null = null
    if (hours && world.clock && Number.isInteger(world.clock.t)) {
      const h = (Number(world.clock.hour) || 0) + hours
      clock = { t: (world.clock.t as number) + Math.floor(h / 24), hour: h % 24 }
      db.prepare('UPDATE workspaces SET settings = ? WHERE id = ?').run(JSON.stringify({ ...world, clock }), ws)
      publishWorld(ws, { k: 'time', clock, nextSession: world.nextSession ?? null })
    }
    return {
      item: itemOut(db.prepare('SELECT * FROM map_items WHERE id = ?').get(item.id) as ItemRow),
      meters, hours, took: hoursText(hours), pace: PACES[pace].label, clock, encounters: met,
    }
  })

  app.delete('/api/items/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const cur = db.prepare('SELECT page_id, access FROM map_items WHERE id = ?').get(id) as { page_id: string | null; access: string | null } | undefined
    if (cur && !seesThing(accessOf(req), cur.access, cur.page_id)) return reply.code(404).send({ error: 'not found' })
    db.prepare('DELETE FROM map_items WHERE id = ?').run(id)
    return { ok: true }
  })

  /** Where a page appears on maps, for the page's "on the map" panel and /pin. */
  app.get('/api/pages/:id/pins', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string }
    const a = accessOf(req)
    return (db.prepare(
      `SELECT i.id, i.map_id AS mapId, m.name AS mapName, i.kind, i.access FROM map_items i JOIN maps m ON m.id = i.map_id WHERE i.page_id = ?`,
    ).all(id) as { access: string | null }[]).filter((r) => seesThing(a, r.access, id)).map(({ access: _, ...r }) => r)
  })
}

// ---------- for plugins: a detail map behind a pin ----------

const sniffExt = async (bytes: Buffer) => {
  let format = ''
  try { format = (await sharp(bytes, { limitInputPixels: false }).metadata()).format ?? '' } catch { /* not a picture */ }
  const ext = ({ png: '.png', jpeg: '.jpg', webp: '.webp', heif: '.avif' } as Record<string, string>)[format]
  if (!ext) throw new Error('A map must be a PNG, JPEG, WebP or AVIF picture')
  return ext
}

export const mapSlots = {
  /** Pins on a map that point at a page but have no map behind them yet: where a detail map is missing. */
  pins: () => (db.prepare(
    `SELECT i.id, i.map_id AS mapId, m.workspace_id AS ws, i.page_id AS pageId, p.title
     FROM map_items i JOIN maps m ON m.id = i.map_id JOIN pages p ON p.id = i.page_id
     JOIN workspaces w ON w.id = m.workspace_id
     WHERE i.kind = 'point' AND i.target_map_id IS NULL AND p.deleted_at IS NULL AND w.deleted_at IS NULL ORDER BY i.created_at`,
  ).all() as { id: string; mapId: string; ws: string; pageId: string; title: string }[]),
  exists: (mapId: string) => !!db.prepare('SELECT 1 FROM maps WHERE id = ?').get(mapId),
  /** Makes a tiled map from a picture, as a child of the map holding the pin, and opens it from every such pin of that page. Returns the new map id. */
  async create(ws: string, pageId: string, name: string, bytes: Buffer) {
    const ext = await sniffExt(bytes)
    const pin = db.prepare('SELECT m.id AS mapId FROM map_items i JOIN maps m ON m.id = i.map_id WHERE m.workspace_id = ? AND i.page_id = ? AND i.target_map_id IS NULL ORDER BY i.created_at').get(ws, pageId) as { mapId: string } | undefined
    const id = uid()
    fs.mkdirSync(mapDir(id), { recursive: true })
    fs.writeFileSync(path.join(mapDir(id), 'source' + ext), bytes)
    db.transaction(() => {
      db.prepare('INSERT INTO maps(id,workspace_id,parent_map_id,name,status,source_ext,created_at) VALUES(?,?,?,?,?,?,?)').run(id, ws, pin?.mapId ?? null, name.slice(0, 100) || 'Map', 'processing', ext, now())
      db.prepare('INSERT INTO map_layers(id,map_id,name,sort) VALUES(?,?,?,0)').run(uid(), id, 'Default')
      db.prepare('UPDATE map_items SET target_map_id = ?, updated_at = ? WHERE page_id = ? AND target_map_id IS NULL AND map_id IN (SELECT id FROM maps WHERE workspace_id = ?)').run(id, now(), pageId, ws)
    })()
    enqueue(id)
    return id
  },
  /** A new picture for an existing map: pins and layers stay, the tiles are made again. */
  async replace(mapId: string, bytes: Buffer) {
    const row = db.prepare('SELECT source_ext FROM maps WHERE id = ?').get(mapId) as { source_ext: string | null } | undefined
    if (!row) return false
    const ext = await sniffExt(bytes)
    if (row.source_ext && row.source_ext !== ext) fs.rmSync(path.join(mapDir(mapId), 'source' + row.source_ext), { force: true })
    fs.writeFileSync(path.join(mapDir(mapId), 'source' + ext), bytes)
    db.prepare("UPDATE maps SET source_ext = ?, status = 'processing', error = NULL WHERE id = ?").run(ext, mapId)
    enqueue(mapId)
    return true
  },
}
