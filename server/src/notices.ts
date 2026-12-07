// Play by post: what waits for someone while they are away from the table (their turn has come, the GM answered what their character does
// between sessions). Kept until seen, and sent at once to any tab the person has open, wherever they are in the app.
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { worldRole } from './access.js'
import { requireUser } from './auth.js'
import { db, now } from './db.js'
import { publishUser } from './live.js'
import { uid } from './pages.js'

export interface Notice { id: string; ws: string; table: string | null; kind: string; text: string; at: number }
interface NoticeDb { id: string; workspace_id: string; table_id: string | null; kind: string; text: string; created_at: number }
const shape = (r: NoticeDb): Notice => ({ id: r.id, ws: r.workspace_id, table: r.table_id, kind: r.kind, text: r.text, at: r.created_at })

/** Leaves a notice for someone. A new "your turn" takes the place of an older one at the same table that was not seen. */
export function notify(userId: string, ws: string, table: string | null, kind: 'turn' | 'downtime', text: string) {
  if (kind === 'turn') db.prepare("DELETE FROM notices WHERE user_id = ? AND workspace_id = ? AND table_id IS ? AND kind = 'turn' AND seen_at IS NULL").run(userId, ws, table)
  const row: NoticeDb = { id: uid(), workspace_id: ws, table_id: table, kind, text: text.slice(0, 300), created_at: now() }
  db.prepare('INSERT INTO notices(id,user_id,workspace_id,table_id,kind,text,created_at) VALUES(?,?,?,?,?,?,?)').run(row.id, userId, ws, table, kind, row.text, row.created_at)
  // old notices that were seen long ago are let go
  if (Math.random() < 0.02) db.prepare('DELETE FROM notices WHERE seen_at IS NOT NULL AND seen_at < ?').run(now() - 30 * 24 * 3600_000)
  publishUser(userId, { k: 'notice', notice: shape(row) })
}

/** Everything waiting for someone at a table is seen once they sit down at it. */
export function seenAtTable(userId: string, ws: string, table: string | null) {
  const r = db.prepare('UPDATE notices SET seen_at = ? WHERE user_id = ? AND workspace_id = ? AND table_id IS ? AND seen_at IS NULL').run(now(), userId, ws, table)
  if (r.changes) publishUser(userId, { k: 'notices-seen', ws, table })
}

/** The GMs of a table who are in its world: the world's GMs, and the people the table makes GM or assistant. */
export function tableGms(ws: string, settings: { gms: string[]; assistants: string[] }): string[] {
  const members = db.prepare(`SELECT u.id, u.role AS account, m.role, m.gm FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ?`).all(ws) as { id: string; account: string; role: string; gm: number }[]
  return members.filter((m) => m.account === 'owner' || (m.account !== 'viewer' && m.role === 'editor' && m.gm) || settings.gms.includes(m.id) || settings.assistants.includes(m.id)).map((m) => m.id)
}

export async function noticeRoutes(app: FastifyInstance) {
  app.get('/api/notices', { preHandler: requireUser }, async (req) => {
    const rows = db.prepare('SELECT id, workspace_id, table_id, kind, text, created_at FROM notices WHERE user_id = ? AND seen_at IS NULL ORDER BY created_at DESC LIMIT 100').all(req.user!.id) as NoticeDb[]
    // only from worlds the person may still open
    return rows.filter((r) => worldRole(req.user!, r.workspace_id)).map(shape)
  })
  app.post('/api/notices/seen', { preHandler: requireUser }, async (req, reply) => {
    const b = z.object({ ids: z.array(z.string().max(64)).max(200) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const mark = db.prepare('UPDATE notices SET seen_at = ? WHERE id = ? AND user_id = ? AND seen_at IS NULL')
    db.transaction(() => { for (const id of b.data.ids) mark.run(now(), id, req.user!.id) })()
    return { ok: true }
  })
}
