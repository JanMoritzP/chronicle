import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireEditor, requireUser } from '../auth.js'
import { accessOf } from '../access.js'
import { db, now } from '../db.js'
import { uid } from '../pages.js'
import type { WorldAccess } from '../pageAccess.js'

/**
 * Boards: a free canvas of cards (a note, or a page of the world) joined by strings, for a mystery, a web of factions or a plan.
 * Everyone in the world reads them; who may change them is the permission "boards". A card of a page someone does not see is
 * left out for them, and kept when they save.
 */

const card = z.object({
  id: z.string().max(40),
  kind: z.enum(['note', 'page']),
  x: z.number().finite(), y: z.number().finite(),
  w: z.number().min(80).max(800).optional(),
  text: z.string().max(4000).optional(),
  pageId: z.string().max(64).optional(),
  /** one of the board colours (CSS variables), by number */
  color: z.number().int().min(0).max(7).optional(),
})
const link = z.object({ id: z.string().max(40), from: z.string().max(40), to: z.string().max(40), label: z.string().max(80).optional() })
const dataSchema = z.object({ cards: z.array(card).max(500), links: z.array(link).max(1000) })
type Data = z.infer<typeof dataSchema>

interface Row { id: string; workspace_id: string; name: string; data: string; created_by: string | null; created_at: number; updated_at: number }

function parse(s: string): Data {
  try { const d = dataSchema.safeParse(JSON.parse(s)); if (d.success) return d.data } catch { /* empty board */ }
  return { cards: [], links: [] }
}

/** What this person sees of a board: cards of pages they do not reach, and strings to them, are left out. */
function seen(d: Data, a: WorldAccess): Data {
  if (a.gm) return d
  const cards = d.cards.filter((c) => c.kind !== 'page' || (c.pageId && a.sees(c.pageId)))
  const ids = new Set(cards.map((c) => c.id))
  return { cards, links: d.links.filter((l) => ids.has(l.from) && ids.has(l.to)) }
}

const out = (r: Row, a: WorldAccess) => ({ id: r.id, name: r.name, data: seen(parse(r.data), a), createdAt: r.created_at, updatedAt: r.updated_at })

export async function boardRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/boards', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const a = accessOf(req, ws)
    return (db.prepare('SELECT * FROM boards WHERE workspace_id = ? ORDER BY name COLLATE NOCASE').all(ws) as Row[])
      .map((r) => { const d = seen(parse(r.data), a); return { id: r.id, name: r.name, cards: d.cards.length, updatedAt: r.updated_at } })
  })

  app.post('/api/workspaces/:ws/boards', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'A board needs a name.' })
    const id = uid(), t = now()
    db.prepare('INSERT INTO boards(id, workspace_id, name, created_by, created_at, updated_at) VALUES(?,?,?,?,?,?)').run(id, ws, b.data.name, req.user!.id, t, t)
    return out(db.prepare('SELECT * FROM boards WHERE id = ?').get(id) as Row, accessOf(req, ws))
  })

  app.get('/api/boards/:id', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const r = db.prepare('SELECT * FROM boards WHERE id = ?').get(id) as Row | undefined
    if (!r) return reply.code(404).send({ error: 'not found' })
    return out(r, accessOf(req, r.workspace_id))
  })

  app.patch('/api/boards/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ name: z.string().trim().min(1).max(100).optional(), data: dataSchema.optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const r = db.prepare('SELECT * FROM boards WHERE id = ?').get(id) as Row | undefined
    if (!r) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req, r.workspace_id)
    let data = r.data
    if (b.data.data) {
      const d = b.data.data
      // a page card is only for pages this person sees; cards they could not see stay as they were
      const cards = d.cards.filter((c) => c.kind !== 'page' || (c.pageId && a.sees(c.pageId)))
      if (!a.gm) {
        const old = parse(r.data), visible = new Set(seen(old, a).cards.map((c) => c.id))
        const hidden = old.cards.filter((c) => !visible.has(c.id))
        const hiddenIds = new Set(hidden.map((c) => c.id))
        cards.push(...hidden.filter((h) => !cards.some((c) => c.id === h.id)))
        const keptLinks = old.links.filter((l) => hiddenIds.has(l.from) || hiddenIds.has(l.to))
        d.links = [...d.links.filter((l) => !keptLinks.some((k) => k.id === l.id)), ...keptLinks]
      }
      const ids = new Set(cards.map((c) => c.id))
      data = JSON.stringify({ cards, links: d.links.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to) })
    }
    db.prepare('UPDATE boards SET name = ?, data = ?, updated_at = ? WHERE id = ?').run(b.data.name ?? r.name, data, now(), id)
    return out(db.prepare('SELECT * FROM boards WHERE id = ?').get(id) as Row, a)
  })

  app.delete('/api/boards/:id', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('DELETE FROM boards WHERE id = ?').run(id)
    return { ok: true }
  })
}
