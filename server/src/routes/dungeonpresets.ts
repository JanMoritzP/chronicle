import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireOwner } from '../auth.js'
import { db, now } from '../db.js'
import { uid } from '../pages.js'

// Kinds of dungeon the GM saved in the map editor's Dungeon tab: a kind it is built on, how many rooms (from and to), the rooms it must have
// (each from and to), how it is joined and furnished, and its enemies. They are picked like the built-in kinds, in every world of this server.
// The client checks the kinds and rooms against its own lists, so a preset from a newer or older version still opens.

const word = z.string().regex(/^[a-z]{2,20}$/)
const count = z.number().int().min(0).max(40)
const data = z.object({
  kind: word,
  rooms: z.tuple([z.number().int().min(1).max(40), z.number().int().min(1).max(40)]),
  loops: z.number().min(0).max(1),
  required: z.array(z.object({ role: word, min: count, max: count })).max(80),
  intensity: word.optional(),
  content: z.record(word, z.boolean()).optional(),
  fights: word.optional(),
  foePreset: z.string().regex(/^[a-z]{0,20}$/).optional(),
})
const body = z.object({ name: z.string().trim().min(1).max(60), data })
const MAX = 200

interface Row { id: string; name: string; data: string; created_at: number }
const out = (r: Row) => ({ id: r.id, name: r.name, data: JSON.parse(r.data), createdAt: r.created_at })

export async function dungeonPresetRoutes(app: FastifyInstance) {
  app.get('/api/dungeon-presets', { preHandler: requireOwner }, async () =>
    (db.prepare('SELECT * FROM dungeon_presets ORDER BY name COLLATE NOCASE').all() as Row[]).map(out))

  // saving under a name that is taken replaces that preset
  app.post('/api/dungeon-presets', { preHandler: requireOwner }, async (req, reply) => {
    const b = body.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const had = db.prepare('SELECT id FROM dungeon_presets WHERE name = ? COLLATE NOCASE').get(b.data.name) as { id: string } | undefined
    if (had) {
      db.prepare('UPDATE dungeon_presets SET name = ?, data = ? WHERE id = ?').run(b.data.name, JSON.stringify(b.data.data), had.id)
      return out(db.prepare('SELECT * FROM dungeon_presets WHERE id = ?').get(had.id) as Row)
    }
    if ((db.prepare('SELECT COUNT(*) AS n FROM dungeon_presets').get() as { n: number }).n >= MAX) return reply.code(400).send({ error: `There can be ${MAX} presets.` })
    const id = uid()
    db.prepare('INSERT INTO dungeon_presets(id,name,data,created_at) VALUES(?,?,?,?)').run(id, b.data.name, JSON.stringify(b.data.data), now())
    return out(db.prepare('SELECT * FROM dungeon_presets WHERE id = ?').get(id) as Row)
  })

  app.delete('/api/dungeon-presets/:id', { preHandler: requireOwner }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const r = db.prepare('DELETE FROM dungeon_presets WHERE id = ?').run(id)
    if (!r.changes) return reply.code(404).send({ error: 'not found' })
    return { ok: true }
  })
}
