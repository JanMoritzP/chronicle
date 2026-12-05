import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireUser } from '../auth.js'
import { accessOf } from '../access.js'
import { db } from '../db.js'
import { publishWorld } from '../live.js'
import { seesThing } from '../pageAccess.js'

// What one person keeps for themselves in a world: their favourite pages, when they last looked at the world (for "what's new"),
// and their answers about the dates proposed for the next session (which everyone in the world sees, like a poll).

export interface Prefs {
  favourites: string[]
  /** when this person last looked at the world, and the time before that, which "what's new" counts from */
  seenAt: number | null
  prevSeenAt: number | null
  /** answers about the dates proposed for the next session, by date (ms) */
  answers: Record<string, 'yes' | 'maybe' | 'no'>
}

const EMPTY: Prefs = { favourites: [], seenAt: null, prevSeenAt: null, answers: {} }

export function prefsOf(userId: string, ws: string): Prefs {
  const row = db.prepare('SELECT data FROM user_world_prefs WHERE user_id = ? AND workspace_id = ?').get(userId, ws) as { data: string } | undefined
  let v: any = {}
  try { v = JSON.parse(row?.data ?? '{}') } catch { /* start over */ }
  return {
    favourites: Array.isArray(v.favourites) ? v.favourites.filter((x: unknown) => typeof x === 'string').slice(0, 50) : [],
    seenAt: typeof v.seenAt === 'number' ? v.seenAt : null,
    prevSeenAt: typeof v.prevSeenAt === 'number' ? v.prevSeenAt : null,
    answers: v.answers && typeof v.answers === 'object' ? v.answers : {},
  }
}

function savePrefs(userId: string, ws: string, p: Prefs) {
  db.prepare(`INSERT INTO user_world_prefs(user_id, workspace_id, data) VALUES(?,?,?)
    ON CONFLICT(user_id, workspace_id) DO UPDATE SET data = excluded.data`).run(userId, ws, JSON.stringify(p))
}

const patchSchema = z.object({
  favourites: z.array(z.string().max(64)).max(50).optional(),
  /** "I looked now": the last time moves to prevSeenAt, unless it was within the last hour (the same visit) */
  seen: z.literal(true).optional(),
  answer: z.object({ at: z.number().int().min(0), value: z.enum(['yes', 'maybe', 'no']).nullable() }).optional(),
})

/** A visit is everything within an hour of the last look: reloading the app does not empty "what's new". */
const VISIT_GAP = 3600_000

export async function playRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/me', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const p = prefsOf(req.user!.id, ws)
    // favourites this person no longer reaches drop out
    const a = accessOf(req, ws)
    return { ...p, favourites: p.favourites.filter((id) => a.sees(id)) }
  })

  app.patch('/api/workspaces/:ws/me', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = patchSchema.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const p = prefsOf(req.user!.id, ws)
    if (b.data.favourites) p.favourites = [...new Set(b.data.favourites)]
    if (b.data.seen) {
      const t = Date.now()
      // the first visit is where "what's new" starts counting; later, a visit after a break moves it on
      if (!p.seenAt) p.prevSeenAt = t
      else if (t - p.seenAt > VISIT_GAP) p.prevSeenAt = p.seenAt
      p.seenAt = t
    }
    if (b.data.answer) {
      const k = String(b.data.answer.at)
      if (b.data.answer.value) p.answers[k] = b.data.answer.value
      else delete p.answers[k]
    }
    savePrefs(req.user!.id, ws, p)
    if (b.data.answer) publishWorld(ws, { k: 'refresh', area: 'answers' })
    return p
  })

  /**
   * Things that are not pages, for the search: map markers (by their name), handouts (by title and text) and sessions (by title).
   * Each as this person may see it: markers kept from them, handouts not shown to them and hidden write-ups stay out.
   */
  app.get('/api/workspaces/:ws/find', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const q = String((req.query as { q?: string }).q ?? '').trim().toLowerCase()
    if (q.length < 2 || q.length > 100) return reply.send({ markers: [], handouts: [], sessions: [] })
    const like = `%${q.replace(/[%_!]/g, (c) => `!${c}`)}%`
    const a = accessOf(req, ws)
    const markers = (db.prepare(
      `SELECT i.id, i.title, i.map_id AS mapId, m.name AS mapName, i.page_id AS pageId, i.access FROM map_items i JOIN maps m ON m.id = i.map_id
       WHERE m.workspace_id = ? AND i.title LIKE ? ESCAPE '!' LIMIT 40`,
    ).all(ws, like) as { id: string; title: string; mapId: string; mapName: string; pageId: string | null; access: string | null }[])
      .filter((r) => seesThing(a, r.access, r.pageId)).slice(0, 8).map(({ access: _, ...r }) => r)
    const handouts = (db.prepare(
      `SELECT id, title, text, revealed FROM handouts WHERE workspace_id = ? AND (title LIKE ? ESCAPE '!' OR text LIKE ? ESCAPE '!') LIMIT 40`,
    ).all(ws, like, like) as { id: string; title: string; text: string; revealed: string }[])
      .filter((h) => {
        if (a.gm) return true
        let r: unknown = []
        try { r = JSON.parse(h.revealed) } catch { /* none */ }
        return r === 'all' || (Array.isArray(r) && r.includes(a.userId))
      }).slice(0, 8).map((h) => ({ id: h.id, title: h.title, text: h.text.slice(0, 140) }))
    const sessions = (db.prepare(
      `SELECT id, number, title, played_on AS playedOn, page_id AS pageId FROM game_sessions WHERE workspace_id = ? AND (title LIKE ? ESCAPE '!' OR CAST(number AS TEXT) = ?) ORDER BY number DESC LIMIT 8`,
    ).all(ws, like, q.replace(/^(?:session\s*)?#?/, '')) as { id: string; number: number; title: string; playedOn: string; pageId: string | null }[])
      .map((s) => ({ ...s, pageId: a.sees(s.pageId) ? s.pageId : null }))
    return { markers, handouts, sessions }
  })

  /**
   * Values of fields of special pages, for a page list in a page: a field of the page's type (props.data), a number of its stat
   * block (props.data.main.data, such as cr) or of its character sheet (props.sheet, such as level). Only pages this person reads.
   */
  app.post('/api/workspaces/:ws/page-fields', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = z.object({ ids: z.array(z.string().max(64)).max(500), keys: z.array(z.string().regex(/^[\w-]{1,40}$/)).max(8) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const a = accessOf(req, ws)
    const ids = b.data.ids.filter((id) => a.sees(id))
    if (!ids.length || !b.data.keys.length) return {}
    const rows = db.prepare(`SELECT id, props FROM pages WHERE workspace_id = ? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`).all(ws, ...ids) as { id: string; props: string }[]
    const show = (v: unknown): string | null => (v == null || v === '' ? null : typeof v === 'object' ? (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? x?.name ?? '' : String(x))).filter(Boolean).join(', ') : null) : String(v))
    const out: Record<string, Record<string, string | null>> = {}
    for (const r of rows) {
      let p: any = {}
      try { p = JSON.parse(r.props) } catch { /* empty */ }
      const lower = (o: any) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).map(([k, v]) => [k.toLowerCase(), v]))
      const data = lower(p.data), stats = lower(p.data?.main?.data), sheet = lower(p.sheet)
      out[r.id] = Object.fromEntries(b.data.keys.map((k) => { const key = k.toLowerCase(); return [k, show(data[key]) ?? show(stats[key]) ?? show(sheet[key])] }))
    }
    return out
  })

  /** Everyone's answers about the proposed dates, for the poll on Home and in Sessions. */
  app.get('/api/workspaces/:ws/next-session/answers', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const rows = db.prepare(
      `SELECT u.id, u.username, p.data FROM user_world_prefs p JOIN users u ON u.id = p.user_id WHERE p.workspace_id = ?`,
    ).all(ws) as { id: string; username: string; data: string }[]
    return rows.map((r) => {
      let answers: Record<string, string> = {}
      try { answers = JSON.parse(r.data).answers ?? {} } catch { /* none */ }
      return { userId: r.id, username: r.username, answers }
    }).filter((r) => Object.keys(r.answers).length)
  })

  /**
   * Pages someone else made or changed since this person's previous visit, newest first, with who did. Only pages they reach;
   * a page changed only inside a secret kept from them still counts, as the change itself is not shown.
   */
  app.get('/api/workspaces/:ws/whats-new', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const p = prefsOf(req.user!.id, ws)
    const since = p.prevSeenAt ?? p.seenAt
    if (!since) return { since: null, pages: [] }
    const a = accessOf(req, ws)
    const rows = db.prepare(
      `SELECT v.page_id AS pageId, MAX(v.created_at) AS at, GROUP_CONCAT(DISTINCT v.author_name) AS who
       FROM page_versions v JOIN pages pg ON pg.id = v.page_id
       WHERE pg.workspace_id = ? AND pg.deleted_at IS NULL AND v.created_at > ? AND (v.author_id IS NULL OR v.author_id != ?)
       GROUP BY v.page_id ORDER BY at DESC LIMIT 60`,
    ).all(ws, since, req.user!.id) as { pageId: string; at: number; who: string | null }[]
    // a page made since then has no history yet: it counts too
    const made = db.prepare(
      `SELECT p.id AS pageId, p.created_at AS at, u.username AS who FROM pages p LEFT JOIN users u ON u.id = p.created_by
       WHERE p.workspace_id = ? AND p.deleted_at IS NULL AND p.created_at > ? AND p.created_by IS NOT NULL AND p.created_by != ? ORDER BY p.created_at DESC LIMIT 60`,
    ).all(ws, since, req.user!.id) as { pageId: string; at: number; who: string | null }[]
    const byPage = new Map<string, { pageId: string; at: number; who: string[] }>()
    for (const r of [...rows, ...made]) {
      const who = (r.who ?? '').split(',').filter(Boolean)
      const had = byPage.get(r.pageId)
      byPage.set(r.pageId, had ? { pageId: r.pageId, at: Math.max(had.at, r.at), who: [...new Set([...had.who, ...who])] } : { pageId: r.pageId, at: r.at, who })
    }
    const pages = [...byPage.values()].filter((r) => a.sees(r.pageId)).sort((x, y) => y.at - x.at).slice(0, 60)
    return { since, pages }
  })
}
