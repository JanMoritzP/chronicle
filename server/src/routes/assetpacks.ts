import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import sharp from 'sharp'
import { z } from 'zod'
import { FUNCTIONS, type DressFn } from '../../../web/src/tabletop/assets.js'
import { groupPack, readPath, type FolderFix, type PackFile, type PackGroup, type PackSettings } from '../../../web/src/tabletop/packs.js'
import { packLooks, type LookChoice, type PackFloor, type PackWall } from '../../../web/src/tabletop/packLooks.js'
import { requireOwner, requireUser } from '../auth.js'
import { config } from '../config.js'
import { db, now } from '../db.js'

// Asset packs: folders of map pictures the GM already has on this computer (Forgotten Adventures, Tom Cartos, Kenney…). A pack is read where it
// lies and never copied or changed: Chronicle keeps an index of its pictures (DATA_DIR/asset-packs/<id>.json), small previews, and the GM's
// corrections of whole folders. The pictures are served to signed-in people for the map editor and the table. Only the owner account adds,
// corrects and removes packs, because a pack is a folder on the server's own disk.

const IMAGE = /\.(png|webp|jpe?g)$/i
const MIME: Record<string, string> = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
const dir = () => path.join(config.dataDir, 'asset-packs')

interface PackRow { id: string; name: string; root: string; ppc: number; settings: string; status: string; done: number; total: number; error: string | null; created_at: number; scanned_at: number | null }
interface Loaded { files: PackFile[]; groups: PackGroup[]; byKey: Map<string, PackGroup>; library?: Buffer; libraryGz?: Buffer; looks?: { floors: PackFloor[]; walls: PackWall[] } }

const loaded = new Map<string, Loaded>()
const scanning = new Map<string, { done: number }>()

const row = (id: string) => db.prepare('SELECT * FROM asset_packs WHERE id = ?').get(id) as PackRow | undefined
const settingsOf = (r: PackRow): PackSettings => {
  let folders: Record<string, FolderFix> = {}
  try { folders = JSON.parse(r.settings || '{}').folders ?? {} } catch { /* keep none */ }
  return { ppc: r.ppc, folders }
}
const indexFile = (id: string) => path.join(dir(), `${id}.json`)
/** What the GM chose for the floors and walls of each kind of dungeon, across all packs (keys start with a pack's id). */
const looksFile = () => path.join(dir(), 'looks.json')
const readChoices = (): Record<string, LookChoice> => { try { return JSON.parse(fs.readFileSync(looksFile(), 'utf8')) } catch { return {} } }
const thumbDir = (id: string) => path.join(dir(), `${id}-thumbs`)

/** The pack's index, grouped with its corrections; read from disk once and kept until something changes. */
function load(r: PackRow): Loaded | null {
  const had = loaded.get(r.id)
  if (had) return had
  let files: PackFile[]
  try { files = JSON.parse(fs.readFileSync(indexFile(r.id), 'utf8')).files } catch { return null }
  const groups = groupPack(files, settingsOf(r))
  const l: Loaded = { files, groups, byKey: new Map(groups.map((g) => [g.key, g])) }
  loaded.set(r.id, l)
  return l
}

/** The size of a picture in pixels, from the start of the file for PNG, from sharp for the rest. */
async function pixels(file: string): Promise<[number, number] | null> {
  try {
    if (/\.png$/i.test(file)) {
      const fd = await fs.promises.open(file, 'r')
      try {
        const b = Buffer.alloc(24)
        await fd.read(b, 0, 24, 0)
        if (b.readUInt32BE(12) === 0x49484452) return [b.readUInt32BE(16), b.readUInt32BE(20)]
      } finally { await fd.close() }
    }
    const m = await sharp(file).metadata()
    return m.width && m.height ? [m.width, m.height] : null
  } catch { return null }
}

/** Walks the pack's folder, notes every picture (and the pixel size of those whose name does not say their size in cells), and guesses the pixels per cell. */
async function scan(id: string) {
  const r = row(id)
  if (!r) return
  const progress = { done: 0 }
  scanning.set(id, progress)
  db.prepare("UPDATE asset_packs SET status = 'scanning', done = 0, error = NULL WHERE id = ?").run(id)
  try {
    const files: PackFile[] = []
    const walk = async (rel: string) => {
      const d = await fs.promises.opendir(path.join(r.root, rel))
      for await (const e of d) {
        const p = rel ? `${rel}/${e.name}` : e.name
        if (e.isDirectory()) await walk(p)
        else if (e.isFile() && IMAGE.test(e.name)) {
          const f: PackFile = { p }
          if (!readPath(p).size) { const px = await pixels(path.join(r.root, p)); if (px) { f.pw = px[0]; f.ph = px[1] } }
          files.push(f)
          if (++progress.done % 2000 === 0) db.prepare('UPDATE asset_packs SET done = ? WHERE id = ?').run(progress.done, id)
        }
      }
    }
    await walk('')
    files.sort((a, b) => (a.p < b.p ? -1 : 1))
    // pixels per cell: what pictures that say their size in cells measure, or else the most common width of a picture (most things are one cell)
    let ppc = r.ppc
    if (!r.scanned_at) {
      const sized = files.filter((f) => readPath(f.p).size).slice(0, 4000)
      const ratios: number[] = []
      for (let i = 0; i < sized.length && ratios.length < 60; i += Math.max(1, Math.floor(sized.length / 60))) {
        const px = await pixels(path.join(r.root, sized[i].p)), s = readPath(sized[i].p).size!
        if (px) ratios.push(px[0] / s[0])
      }
      if (ratios.length) ppc = Math.round(ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)])
      else {
        const widths = new Map<number, number>()
        for (const f of files) if (f.pw && f.pw === f.ph) widths.set(f.pw, (widths.get(f.pw) ?? 0) + 1)
        const best = [...widths].sort((a, b) => b[1] - a[1])[0]
        if (best) ppc = best[0]
      }
    }
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(indexFile(id), JSON.stringify({ files }))
    loaded.delete(id)
    db.prepare("UPDATE asset_packs SET status = 'ready', done = ?, total = ?, ppc = ?, scanned_at = ? WHERE id = ?").run(files.length, files.length, Math.min(1000, Math.max(10, ppc)), now(), id)
  } catch (err) {
    db.prepare("UPDATE asset_packs SET status = 'failed', error = ? WHERE id = ?").run(String((err as Error).message ?? err).slice(0, 300), id)
  } finally { scanning.delete(id) }
}

/** What a pack looks like in a list. The folder it lies in is only shown to the owner. */
function summary(r: PackRow, owner: boolean) {
  const l = r.status === 'ready' ? load(r) : null
  const s = scanning.get(r.id)
  return {
    id: r.id, name: r.name, ...(owner ? { root: r.root } : {}), ppc: r.ppc, status: r.status, done: s?.done ?? r.done, total: r.total, error: r.error,
    pictures: l?.files.length ?? 0, things: l?.groups.filter((g) => !g.skip).length ?? 0, furnishing: l?.groups.filter((g) => !g.skip && !g.worn && g.fns.length).length ?? 0,
  }
}

/** A picture's path inside the pack from the rest of the address; null when it would leave the pack or is not a picture. */
function inside(root: string, rest: string): string | null {
  let rel: string
  try { rel = decodeURIComponent(rest) } catch { return null }
  if (!IMAGE.test(rel) || rel.split('/').some((s) => s === '..' || s === '.' || s === '') || rel.includes('\\') || rel.includes('\0')) return null
  const base = path.resolve(root), file = path.resolve(base, rel)
  return file.startsWith(base + path.sep) ? file : null
}

/** A group as the browser sees it. */
const groupOut = (g: PackGroup) => ({ key: g.key, folder: g.folder, name: g.name, variants: g.variants, w: g.w, h: g.h, fns: g.fns, guessed: g.guessed, skip: g.skip, facing: g.facing, worn: g.worn, lit: g.lit })

const fix = z.object({
  fns: z.array(z.string().refine((f) => f in FUNCTIONS)).max(4).optional(),
  skip: z.boolean().optional(),
  facing: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).optional(),
}).strict()

export async function assetPackRoutes(app: FastifyInstance) {
  // a pack left half read when the server stopped is read again
  for (const r of db.prepare("SELECT id FROM asset_packs WHERE status = 'scanning'").all() as { id: string }[]) void scan(r.id)

  app.get('/api/asset-packs', { preHandler: requireUser }, async (req) => {
    const owner = req.user!.role === 'owner'
    return (db.prepare('SELECT * FROM asset_packs ORDER BY created_at').all() as PackRow[]).map((r) => summary(r, owner))
  })

  // adds a folder on this computer as a pack and starts reading it
  app.post('/api/asset-packs', { preHandler: requireOwner }, async (req, reply) => {
    const b = z.object({ root: z.string().trim().min(1).max(1000), name: z.string().trim().min(1).max(80).optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'Say which folder the pack is in' })
    const root = path.resolve(b.data.root.replace(/^["']|["']$/g, ''))
    if (!path.isAbsolute(b.data.root.replace(/^["']|["']$/g, ''))) return reply.code(400).send({ error: 'Give the whole path of the folder, like C:\\Users\\you\\Downloads\\Pack or /home/you/packs/pack' })
    let st: fs.Stats
    try { st = fs.statSync(root) } catch { return reply.code(404).send({ error: 'There is no folder there on the computer Chronicle runs on' }) }
    if (!st.isDirectory()) return reply.code(400).send({ error: 'That is a file, not a folder. Unpack a zip first.' })
    if (root === path.resolve(config.dataDir) || path.resolve(config.dataDir).startsWith(root + path.sep)) return reply.code(400).send({ error: 'That folder holds Chronicle’s own data' })
    if (db.prepare('SELECT 1 FROM asset_packs WHERE root = ?').get(root)) return reply.code(409).send({ error: 'That folder is already a pack' })
    const name = b.data.name ?? path.basename(root).replace(/[_-]+/g, ' ').replace(/\s+v?\d+(\.\d+)*$/i, '').trim()
    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'pack'}-${crypto.randomBytes(3).toString('hex')}`
    db.prepare("INSERT INTO asset_packs(id,name,root,ppc,settings,status,done,total,created_at) VALUES(?,?,?,?,?,'scanning',0,0,?)").run(id, name, root, 100, '{}', now())
    void scan(id)
    return summary(row(id)!, true)
  })

  app.post('/api/asset-packs/:id/rescan', { preHandler: requireOwner }, async (req, reply) => {
    const { id } = req.params as { id: string }
    if (!row(id)) return reply.code(404).send({ error: 'not found' })
    if (!scanning.has(id)) void scan(id)
    return { ok: true }
  })

  // renames a pack, sets its pixels per cell, or corrects folders (null takes a folder's correction away)
  app.patch('/api/asset-packs/:id', { preHandler: requireOwner }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const r = row(id)
    if (!r) return reply.code(404).send({ error: 'not found' })
    const b = z.object({
      name: z.string().trim().min(1).max(80).optional(), ppc: z.number().int().min(10).max(1000).optional(),
      folders: z.record(z.string().max(500), fix.nullable()).optional(),
    }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const s = settingsOf(r)
    for (const [k, v] of Object.entries(b.data.folders ?? {})) {
      if (v === null || !Object.keys(v).length) delete s.folders[k]
      else s.folders[k] = { ...v, fns: v.fns as DressFn[] | undefined }
    }
    db.prepare('UPDATE asset_packs SET name = ?, ppc = ?, settings = ? WHERE id = ?').run(b.data.name ?? r.name, b.data.ppc ?? r.ppc, JSON.stringify({ folders: s.folders }), id)
    loaded.delete(id)
    return summary(row(id)!, true)
  })

  // forgets a pack: its index, previews and corrections. The folder itself is never touched.
  app.delete('/api/asset-packs/:id', { preHandler: requireOwner }, async (req, reply) => {
    const { id } = req.params as { id: string }
    if (!row(id)) return reply.code(404).send({ error: 'not found' })
    db.prepare('DELETE FROM asset_packs WHERE id = ?').run(id)
    loaded.delete(id)
    fs.rmSync(indexFile(id), { force: true })
    fs.rmSync(thumbDir(id), { recursive: true, force: true })
    return { ok: true }
  })

  // the floors and walls of every pack that is ready, and what the GM chose for each kind of dungeon. The browser proposes the rest.
  app.get('/api/asset-packs/looks', { preHandler: requireUser }, async () => {
    const floors: PackFloor[] = [], walls: PackWall[] = []
    for (const r of db.prepare("SELECT * FROM asset_packs WHERE status = 'ready' ORDER BY created_at").all() as PackRow[]) {
      const l = load(r)
      if (!l) continue
      l.looks ??= packLooks(r.id, l.files, r.ppc)
      floors.push(...l.looks.floors); walls.push(...l.looks.walls)
    }
    return { floors, walls, chosen: readChoices() }
  })

  // what the GM chose for one kind of dungeon; an empty choice forgets it and the rules propose again
  const key = z.string().max(700)
  app.put('/api/asset-packs/looks/:kind', { preHandler: requireOwner }, async (req, reply) => {
    const { kind } = req.params as { kind: string }
    if (!/^[a-z-]{1,30}$/.test(kind)) return reply.code(400).send({ error: 'bad request' })
    const b = z.object({ floors: z.record(z.string().regex(/^[a-z]{2,12}$/), key).optional(), wall: key.optional() }).strict().safeParse(req.body ?? {})
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const all = readChoices()
    if (!Object.keys(b.data.floors ?? {}).length && b.data.wall === undefined) delete all[kind]
    else all[kind] = b.data as LookChoice
    fs.mkdirSync(dir(), { recursive: true })
    fs.writeFileSync(looksFile(), JSON.stringify(all))
    return { ok: true }
  })

  const ready = (req: FastifyRequest, reply: FastifyReply) => {
    const r = row((req.params as { id: string }).id)
    if (!r) { reply.code(404).send({ error: 'not found' }); return null }
    const l = r.status === 'ready' ? load(r) : null
    if (!l) { reply.code(409).send({ error: 'The pack is still being read' }); return null }
    return { r, l }
  }

  // everything the dungeon generator can furnish with, for every pack at once is too much: one pack, compact and compressed
  app.get('/api/asset-packs/:id/library', { preHandler: requireUser }, async (req, reply) => {
    const p = ready(req, reply)
    if (!p) return
    if (!p.l.library) {
      const items = p.l.groups.filter((g) => !g.skip && !g.worn && g.fns.length).map(groupOut)
      p.l.library = Buffer.from(JSON.stringify({ id: p.r.id, name: p.r.name, items }))
      p.l.libraryGz = zlib.gzipSync(p.l.library)
    }
    reply.header('Content-Type', 'application/json; charset=utf-8').header('Cache-Control', 'no-cache')
    if (/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return reply.header('Content-Encoding', 'gzip').send(p.l.libraryGz)
    return reply.send(p.l.library)
  })

  // the folders of a pack, for the review screen: how many things each holds, what they were read as, and one picture to show
  app.get('/api/asset-packs/:id/folders', { preHandler: requireUser }, async (req, reply) => {
    const p = ready(req, reply)
    if (!p) return
    const out = new Map<string, { path: string; pictures: number; things: number; furnishing: number; fns: Record<string, number>; skip: number; facing: number; sample?: string }>()
    // a folder left out of furnishing still shows one of its pictures
    const anyPicture = new Map<string, string>()
    for (const g of p.l.groups) {
      const parts = g.folder.split('/')
      for (let i = 1; i <= parts.length; i++) {
        const k = parts.slice(0, i).join('/')
        let f = out.get(k)
        if (!f) { f = { path: k, pictures: 0, things: 0, furnishing: 0, fns: {}, skip: 0, facing: g.facing }; out.set(k, f) }
        f.pictures += g.variants.length; f.things++
        if (g.skip) f.skip++
        else if (!g.worn && g.fns.length) { f.furnishing++; for (const fn of g.fns) f.fns[fn] = (f.fns[fn] ?? 0) + 1 }
        if (!f.sample && !g.skip && g.fns.length) f.sample = g.variants[0]
        if (!anyPicture.has(k)) anyPicture.set(k, g.variants[0])
      }
    }
    for (const f of out.values()) f.sample ??= anyPicture.get(f.path)
    return { ppc: p.r.ppc, fixes: settingsOf(p.r).folders, folders: [...out.values()].sort((a, b) => (a.path < b.path ? -1 : 1)) }
  })

  // looking for things in a pack by words (all must match, as the start of a word of its folders or name), in a folder, or both
  app.get('/api/asset-packs/:id/search', { preHandler: requireUser }, async (req, reply) => {
    const q = z.object({ q: z.string().max(100).default(''), folder: z.string().max(500).default(''), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(60), all: z.coerce.boolean().default(false) }).safeParse(req.query)
    if (!q.success) return reply.code(400).send({ error: 'bad request' })
    const p = ready(req, reply)
    if (!p) return
    const terms = q.data.q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    const hits = p.l.groups.filter((g) => {
      if (!q.data.all && g.skip) return false
      if (q.data.folder && g.folder !== q.data.folder && !g.folder.startsWith(q.data.folder + '/')) return false
      if (!terms.length) return true
      const words = `${g.folder} ${g.name} ${g.fns.map((f) => FUNCTIONS[f].name).join(' ')}`.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/)
      return terms.every((t) => words.some((w) => w.startsWith(t)))
    })
    return { total: hits.length, items: hits.slice(q.data.offset, q.data.offset + q.data.limit).map(groupOut) }
  })

  // a picture of a pack, or a small preview of it with ?thumb=1
  app.get('/api/asset-packs/:id/*', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const r = row(id)
    if (!r) return reply.code(404).send({ error: 'not found' })
    const rest = (req.params as { '*': string })['*']
    const file = inside(r.root, rest)
    if (!file || !fs.existsSync(file)) return reply.code(404).send({ error: 'not found' })
    reply.header('Cache-Control', 'private, max-age=86400').header('X-Content-Type-Options', 'nosniff')
    if ((req.query as { thumb?: string }).thumb) {
      const t = path.join(thumbDir(id), crypto.createHash('sha1').update(rest).digest('hex') + '.webp')
      if (!fs.existsSync(t)) {
        fs.mkdirSync(thumbDir(id), { recursive: true })
        try { await sharp(file).resize(128, 128, { fit: 'inside' }).webp({ quality: 80 }).toFile(t) } catch { return reply.code(415).send({ error: 'not a picture' }) }
      }
      return reply.header('Content-Type', 'image/webp').send(fs.createReadStream(t))
    }
    return reply.header('Content-Type', MIME[file.split('.').pop()!.toLowerCase()]).send(fs.createReadStream(file))
  })
}
