import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../db.js'
import { playersOf } from '../players.js'
import { pageHp } from '../table.js'

// The party at a glance, for the GM away from the table: every player character of the world with what their sheet says,
// the conditions on their tokens and where those stand. Hit points changed here reach the sheet and every token.

interface PageRow { id: string; title: string; props: string; updated_at: number }
interface TokenRow { page_id: string; data: string; updated_at: number; scene: string; table_id: string | null; table_name: string | null }
const parse = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T } catch { return fallback } }

export async function partyRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/party', async (req, reply) => {
    if (req.worldRole !== 'gm') return reply.code(403).send({ error: 'The party overview is for GMs.' })
    const { ws } = req.params as { ws: string }
    const pages = db.prepare(
      "SELECT id, title, props, updated_at FROM pages WHERE workspace_id = ? AND deleted_at IS NULL AND json_extract(props, '$.sheet.kind') = 'character' ORDER BY title COLLATE NOCASE",
    ).all(ws) as PageRow[]
    const ids = pages.map((p) => p.id)
    const tokens = ids.length ? db.prepare(
      `SELECT t.page_id, t.data, t.updated_at, s.name AS scene, s.table_id, tb.name AS table_name FROM tokens t JOIN scenes s ON s.id = t.scene_id LEFT JOIN tables tb ON tb.id = s.table_id
       WHERE t.workspace_id = ? AND t.page_id IN (${ids.map(() => '?').join(',')}) ORDER BY t.updated_at DESC`,
    ).all(ws, ...ids) as TokenRow[] : []
    const names = new Map((db.prepare('SELECT id, username FROM users').all() as { id: string; username: string }[]).map((u) => [u.id, u.username]))
    return pages.map((p) => {
      const props = parse<Record<string, unknown>>(p.props, {})
      const mine = tokens.filter((t) => t.page_id === p.id)
      const conditions = [...new Set(mine.flatMap((t) => { const c = parse<{ conditions?: unknown }>(t.data, {}).conditions; return Array.isArray(c) ? c.filter((x): x is string => typeof x === 'string') : [] }))]
      const effects = [...new Set(mine.flatMap((t) => { const e = parse<{ effects?: unknown }>(t.data, {}).effects; return Array.isArray(e) ? e.map((x) => (x as { name?: unknown })?.name).filter((x): x is string => typeof x === 'string') : [] }))]
      return {
        id: p.id, title: p.title, portrait: typeof props.portrait === 'string' ? props.portrait : null,
        players: playersOf(p.props).map((id) => names.get(id) ?? 'someone'),
        sheet: props.sheet, conditions, effects,
        // where the character's token stands now (the one moved last)
        at: mine[0] ? { scene: mine[0].scene, table: mine[0].table_id ? mine[0].table_name ?? 'a table' : null } : null,
      }
    })
  })

  app.post('/api/pages/:id/hp', async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ damage: z.number().int().min(-99999).max(99999) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const row = db.prepare('SELECT workspace_id AS ws, props FROM pages WHERE id = ?').get(id) as { ws: string; props: string } | undefined
    if (!row) return reply.code(404).send({ error: 'not found' })
    // the GM, or a person who plays the character
    if (req.worldRole !== 'gm' && !(req.user && playersOf(row.props).includes(req.user.id))) return reply.code(403).send({ error: 'Only a GM or the character\'s player can change its hit points.' })
    const hp = pageHp(row.ws, id, b.data.damage)
    if (!hp) return reply.code(409).send({ error: 'This page has no character sheet.' })
    return hp
  })
}
