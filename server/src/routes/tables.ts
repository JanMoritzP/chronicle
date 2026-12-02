import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { db, now } from '../db.js'
import { uid } from '../pages.js'
import type { AuthUser } from '../auth.js'
import type { WorldRole } from '../access.js'
import { mayTakeSeat, tableChanged, tableSettings, tableSnapshot } from '../table.js'

// More than one table in a world: the world's own table is always there, and a GM can add more (a second group, a side
// session, a one-shot). Each has its own scenes, chat, combat and settings; pages, handouts, roll tables, decks and the
// jukebox's tracks are shared by the whole world.

const MAX_TABLES = 20
const nameSchema = z.object({ name: z.string().trim().min(1).max(60) })
const patchSchema = z.object({ name: z.string().trim().min(1).max(60).optional(), sort: z.number().int().min(0).max(10_000).optional() })

interface Row { id: string; workspace_id: string; name: string; sort: number; created_at: number }

const onlyGm = (req: FastifyRequest, reply: FastifyReply) => {
  if (req.worldRole !== 'gm') { reply.code(403).send({ error: 'Only a GM can add, rename or remove tables.' }); return false }
  return true
}

/**
 * The tables of a world, the world's own first, each with how many scenes it has, who sits at it now, and whether the
 * asking person may sit there (a table whose seats are given out is only for those people and its GMs).
 */
export function tablesOf(ws: string, user: AuthUser, wr: WorldRole) {
  const rows = db.prepare('SELECT id, workspace_id, name, sort, created_at FROM tables WHERE workspace_id = ? ORDER BY sort, created_at').all(ws) as Row[]
  const scenes = new Map((db.prepare('SELECT table_id AS t, COUNT(*) AS n FROM scenes WHERE workspace_id = ? GROUP BY table_id').all(ws) as { t: string | null; n: number }[]).map((r) => [r.t, r.n]))
  const seated = tableSnapshot().filter((s) => s.worldId === ws)
  const online = (t: string | null) => [...new Set(seated.filter((s) => s.tableId === t).map((s) => s.username))]
  const info = (id: string | null, name: string) => {
    const s = tableSettings(ws, id)
    return { id, name, scenes: scenes.get(id) ?? 0, online: online(id), seats: s.seats.length, open: mayTakeSeat(s, user, wr) }
  }
  return [info(null, 'Main table'), ...rows.map((r) => info(r.id, r.name))]
}

export async function tableRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/tables', async (req) => tablesOf((req.params as { ws: string }).ws, req.user!, req.worldRole ?? 'viewer'))

  app.post('/api/workspaces/:ws/tables', async (req, reply) => {
    if (!onlyGm(req, reply)) return
    const { ws } = req.params as { ws: string }
    const b = nameSchema.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'A table needs a name.' })
    const count = (db.prepare('SELECT COUNT(*) AS n FROM tables WHERE workspace_id = ?').get(ws) as { n: number }).n
    if (count >= MAX_TABLES) return reply.code(409).send({ error: 'That is as many tables as a world can have.' })
    const id = uid()
    db.prepare('INSERT INTO tables(id,workspace_id,name,sort,created_at) VALUES(?,?,?,?,?)').run(id, ws, b.data.name, count + 1, now())
    tableChanged(ws, id, false)
    return { id, name: b.data.name, scenes: 0, online: [], seats: 0, open: true }
  })

  app.patch('/api/tables/:id', async (req, reply) => {
    if (!onlyGm(req, reply)) return
    const { id } = req.params as { id: string }
    const row = db.prepare('SELECT workspace_id AS ws FROM tables WHERE id = ?').get(id) as { ws: string } | undefined
    if (!row) return reply.code(404).send({ error: 'not found' })
    const b = patchSchema.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    if (b.data.name !== undefined) db.prepare('UPDATE tables SET name = ? WHERE id = ?').run(b.data.name, id)
    if (b.data.sort !== undefined) db.prepare('UPDATE tables SET sort = ? WHERE id = ?').run(b.data.sort, id)
    tableChanged(row.ws, id, false)
    return { ok: true }
  })

  /** Takes the table away with its scenes (and their tokens, walls and drawings), its chat and its session log. */
  app.delete('/api/tables/:id', async (req, reply) => {
    if (!onlyGm(req, reply)) return
    const { id } = req.params as { id: string }
    const row = db.prepare('SELECT workspace_id AS ws FROM tables WHERE id = ?').get(id) as { ws: string } | undefined
    if (!row) return reply.code(404).send({ error: 'not found' })
    db.transaction(() => {
      db.prepare('DELETE FROM scenes WHERE workspace_id = ? AND table_id = ?').run(row.ws, id)
      db.prepare('DELETE FROM chat_messages WHERE workspace_id = ? AND table_id = ?').run(row.ws, id)
      db.prepare('DELETE FROM session_events WHERE workspace_id = ? AND table_id = ?').run(row.ws, id)
      db.prepare('DELETE FROM tables WHERE id = ?').run(id)
    })()
    tableChanged(row.ws, id, true)
    return { ok: true }
  })
}
