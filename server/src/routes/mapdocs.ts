import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireOwner } from '../auth.js'
import { db, now } from '../db.js'

// What the map editor made a scene from, so the map can be opened in the editor again. Only the owner account (the GM) reads and writes it.

const v1 = z.object({
  v: z.literal(1),
  cols: z.number().int().min(5).max(100), rows: z.number().int().min(5).max(100),
  floor: z.array(z.string().regex(/^[01]*$/)).max(100),
  doors: z.array(z.object({ x: z.number().int().min(0).max(99), y: z.number().int().min(0).max(99), side: z.enum(['n', 'w']), kind: z.enum(['door', 'secret', 'window']).optional() })).max(400),
  diag: z.array(z.object({ x1: z.number().int().min(0).max(100), y1: z.number().int().min(0).max(100), x2: z.number().int().min(0).max(100), y2: z.number().int().min(0).max(100) })).max(300).optional(),
  props: z.array(z.object({ x: z.number().int().min(0).max(99), y: z.number().int().min(0).max(99), kind: z.string().max(20), turn: z.number().int().min(0).max(3), image: z.string().regex(/^\/api\/uploads\/[A-Za-z0-9-]+$/).optional(), size: z.number().min(0.5).max(20).optional() })).max(600),
  lights: z.array(z.object({ x: z.number().int().min(0).max(99), y: z.number().int().min(0).max(99), radius: z.number().min(1).max(30), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(100),
  theme: z.enum(['stone', 'cave', 'wood', 'ice']),
}).refine((d) => d.floor.length === d.rows && d.floor.every((r) => r.length === d.cols), 'the floor does not match the size')

// The second version (web/src/tabletop/mapdoc.ts): materials and terrain per cell, openings of any width, free walls, objects anywhere, labels.
const MAX = 150
const itemId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/)
const at = z.number().finite().min(0).max(MAX)
const picture = z.string().max(600).regex(/^(?!.*\.\.)\/api\/(uploads\/[A-Za-z0-9-]+|asset-packs\/[A-Za-z0-9_-]+\/[A-Za-z0-9_\-/.!'()*~%]+\.(png|webp|jpg|jpeg))$/i)
const v2 = z.object({
  v: z.literal(2),
  cols: z.number().int().min(5).max(MAX), rows: z.number().int().min(5).max(MAX),
  floor: z.array(z.string().max(MAX).regex(/^[01a-z]*$/)).max(MAX),
  terrain: z.array(z.string().max(MAX).regex(/^[.a-zA-Z]*$/)).max(MAX),
  openings: z.array(z.object({ id: itemId, x: z.number().int().min(0).max(MAX), y: z.number().int().min(0).max(MAX), side: z.enum(['n', 'w']), len: z.number().int().min(1).max(30), kind: z.enum(['door', 'double', 'secret', 'window', 'arch', 'portcullis', 'bars']) })).max(600),
  walls: z.array(z.object({ id: itemId, x1: at, y1: at, x2: at, y2: at, kind: z.enum(['wall', 'low', 'glass']) })).max(1000),
  objects: z.array(z.object({
    id: itemId, kind: z.string().regex(/^[a-z-]{1,30}$/), x: at, y: at, w: z.number().min(0.1).max(40), h: z.number().min(0.1).max(40), rot: z.number().min(0).max(360),
    flip: z.boolean().optional(), layer: z.enum(['floor', 'object', 'top']).optional(), blocks: z.boolean().optional(), lit: z.boolean().optional(),
    image: picture.optional(),
  })).max(2000),
  lights: z.array(z.object({ id: itemId, x: at, y: at, radius: z.number().min(1).max(30), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(300),
  labels: z.array(z.object({ id: itemId, x: at, y: at, text: z.string().min(1).max(80), size: z.number().min(0.2).max(6), gm: z.boolean() })).max(300),
  // creatures placed for fights: a page of the world, or one of the library (see DocFoe in web/src/tabletop/mapdoc.ts)
  foes: z.array(z.object({
    id: itemId, x: at, y: at, ref: z.string().regex(/^(lib:[\w.:-]{1,200}|[A-Za-z0-9_-]{1,40})$/), name: z.string().min(1).max(80), size: z.number().min(0.5).max(4),
    role: z.enum(['boss', 'leader', 'ranged', 'melee', 'sentry', 'swarm', 'lurker']), room: z.number().int().min(1).max(999).optional(),
  })).max(200).optional(),
  // the rooms of a generated dungeon, numbered, with the text read aloud and the GM's notes: the room key (see DocRoom)
  rooms: z.array(z.object({
    n: z.number().int().min(1).max(999), name: z.string().max(80), role: z.string().max(30),
    cells: z.array(z.number().int().min(0).max(MAX * MAX)).max(MAX * MAX),
    text: z.string().max(4000).optional(), notes: z.string().max(4000).optional(),
  })).max(60).optional(),
  theme: z.enum(['stone', 'castle', 'crypt', 'temple', 'sewer', 'wood', 'cave', 'ice', 'forest', 'desert', 'town']),
  // floors and walls from pictures (see MapLook in web/src/tabletop/mapdoc.ts)
  look: z.object({
    name: z.string().max(80).optional(),
    floors: z.record(z.string().regex(/^[a-z]{2,12}$/), z.object({ image: picture, cells: z.number().min(0.25).max(40) })),
    wall: z.object({ image: picture, cells: z.number().min(0.25).max(40), thick: z.number().min(0.1).max(4) }).optional(),
  }).optional(),
  // the edge of the floor: square (absent), cut at 45 degrees, or smooth (see web/src/tabletop/outline.ts)
  edges: z.enum(['cut', 'smooth']).optional(),
}).refine((d) => d.floor.length === d.rows && d.terrain.length === d.rows && d.floor.every((r) => r.length === d.cols) && d.terrain.every((r) => r.length === d.cols), 'the floor does not match the size')

const doc = z.union([v1, v2])

export async function mapDocRoutes(app: FastifyInstance) {
  const sceneIn = (ws: string, scene: string) => !!db.prepare('SELECT 1 FROM scenes WHERE id = ? AND workspace_id = ?').get(scene, ws)

  app.get('/api/workspaces/:ws/scenes/:scene/map-doc', { preHandler: requireOwner }, async (req, reply) => {
    const { ws, scene } = req.params as { ws: string; scene: string }
    if (!sceneIn(ws, scene)) return reply.code(404).send({ error: 'not found' })
    const row = db.prepare('SELECT doc FROM map_docs WHERE scene_id = ?').get(scene) as { doc: string } | undefined
    return { doc: row ? JSON.parse(row.doc) : null }
  })

  app.put('/api/workspaces/:ws/scenes/:scene/map-doc', { preHandler: requireOwner }, async (req, reply) => {
    const { ws, scene } = req.params as { ws: string; scene: string }
    if (!sceneIn(ws, scene)) return reply.code(404).send({ error: 'not found' })
    const b = z.object({ doc }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'That map could not be saved.' })
    db.prepare('INSERT INTO map_docs(scene_id,workspace_id,doc,updated_at) VALUES(?,?,?,?) ON CONFLICT(scene_id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at').run(scene, ws, JSON.stringify(b.data.doc), now())
    return { ok: true }
  })
}
