import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { requireEditor, requireUser } from '../auth.js'
import { accessOf } from '../access.js'
import { db, now } from '../db.js'
import { emptyDoc, ensureHeadingIds, extract, type DocNode } from '../doc.js'
import { isSecret, type WorldAccess } from '../pageAccess.js'
import { recordActivity, reindexLinks, setTags, today, uid } from '../pages.js'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const body = z.object({
  title: z.string().max(200).default(''),
  playedOn: day.optional(),
  tStart: z.number().int().nullable().optional(),
  tEnd: z.number().int().nullable().optional(),
  pageId: z.string().nullable().optional(),
  createPage: z.boolean().optional(),
})

interface SessionRow { id: string; workspace_id: string; number: number; title: string; played_on: string; t_start: number | null; t_end: number | null; page_id: string | null }

const FAR = '9999-12-31'

function statsBetween(ws: string, from: string, to: string) {
  const r = db.prepare(
    `SELECT COALESCE(SUM(created),0) AS pagesCreated, COALESCE(SUM(written),0) AS wordsWritten, COUNT(DISTINCT page_id) AS pagesTouched
     FROM page_activity WHERE workspace_id = ? AND day >= ? AND day < ?`,
  ).get(ws, from, to) as { pagesCreated: number; wordsWritten: number; pagesTouched: number }
  return r
}

function list(ws: string) {
  const rows = db.prepare('SELECT * FROM game_sessions WHERE workspace_id = ? ORDER BY played_on, number').all(ws) as SessionRow[]
  return rows.map((s, i) => {
    // a session owns the days from its own date until the next session starts: the game, the write-up and the prep for next time
    const until = rows[i + 1]?.played_on ?? FAR
    const page = s.page_id ? db.prepare('SELECT title FROM pages WHERE id = ? AND deleted_at IS NULL').get(s.page_id) as { title: string } | undefined : undefined
    return {
      id: s.id, number: s.number, title: s.title, playedOn: s.played_on, tStart: s.t_start, tEnd: s.t_end,
      pageId: page ? s.page_id : null, pageTitle: page?.title ?? null,
      stats: statsBetween(ws, s.played_on, until),
    }
  }).reverse()
}

const textOf = (n: DocNode): string => (n.text ?? '') + (n.content ?? []).map(textOf).join('')

/** The blocks under a level 2 heading of this name, up to the next heading of that level or higher. */
export function sectionOf(doc: DocNode, name: string): DocNode[] {
  const blocks = doc.content ?? []
  const i = blocks.findIndex((b) => b.type === 'heading' && (b.attrs?.level ?? 1) <= 2 && textOf(b).trim().toLowerCase() === name.toLowerCase())
  if (i < 0) return []
  const out: DocNode[] = []
  for (const b of blocks.slice(i + 1)) {
    if (b.type === 'heading' && (b.attrs?.level ?? 1) <= 2) break
    out.push(b)
  }
  return out
}

/** What is still open in a section: ticked checklist items and todos that are done go, empty lines go, the rest stays. Ids are dropped so they are made anew. */
export function stillOpen(blocks: DocNode[]): DocNode[] {
  const clean = (n: DocNode): DocNode | null => {
    if (n.type === 'taskItem' && n.attrs?.checked) return null
    if (n.type === 'todo' && n.attrs?.done) return null
    const content = n.content?.map(clean).filter((x): x is DocNode => !!x)
    if ((n.type === 'taskList' || n.type === 'bulletList' || n.type === 'orderedList') && !content?.length) return null
    const attrs = n.attrs && 'id' in n.attrs ? { ...n.attrs, id: undefined } : n.attrs
    return { ...n, ...(attrs ? { attrs } : {}), ...(n.content ? { content } : {}) }
  }
  return blocks.map(clean).filter((b): b is DocNode => !!b && !(b.type === 'paragraph' && !textOf(b).trim() && !b.content?.some((c) => c.type !== 'text')))
}

/** The page of the last session that has one, read for its open loose ends and its plans for next time. */
function carriedFrom(ws: string, a: WorldAccess): { title: string; looseEnds: DocNode[]; planned: DocNode[] } | null {
  const row = db.prepare(
    `SELECT p.id, p.title, p.content FROM game_sessions s JOIN pages p ON p.id = s.page_id
     WHERE s.workspace_id = ? AND p.deleted_at IS NULL ORDER BY s.played_on DESC, s.number DESC LIMIT 1`,
  ).get(ws) as { id: string; title: string; content: string } | undefined
  // only from a page this person reads, and without the GM's secrets unless they are a GM
  if (!row || !a.sees(row.id)) return null
  let doc: DocNode
  try { doc = JSON.parse(row.content) } catch { return null }
  const strip = (n: DocNode): DocNode => ({ ...n, ...(n.content ? { content: n.content.filter((c) => !isSecret(c)).map(strip) } : {}) })
  if (!a.gm) doc = strip(doc)
  return { title: row.title, looseEnds: stillOpen(sectionOf(doc, 'Loose ends')), planned: stillOpen(sectionOf(doc, 'Next session')) }
}

function sessionDoc(number: number, title: string, playedOn: string, carried: ReturnType<typeof carriedFrom> = null) {
  const h = (text: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] })
  const p = (text?: string) => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' })
  const from = (what: string) => ({ type: 'paragraph', content: [{ type: 'text', text: `${what} ${carried!.title}:`, marks: [{ type: 'italic' }] }] })
  const planned = carried?.planned.length ? [h('Planned last time'), from('From'), ...carried.planned] : []
  const loose = carried?.looseEnds.length ? [from('Still open from'), ...carried.looseEnds] : [p()]
  return ensureHeadingIds({
    type: 'doc',
    content: [p(`Session ${number}${title ? `: ${title}` : ''} · played ${playedOn}`), ...planned, h('Recap'), p(), h('Decisions and consequences'), p(), h('Loose ends'), ...loose, h('Next session'), p()],
  } as DocNode)
}

function ensureSessionFolder(ws: string): string {
  const f = db.prepare("SELECT id FROM folders WHERE workspace_id = ? AND name = 'Sessions' AND parent_id IS NULL AND deleted_at IS NULL").get(ws) as { id: string } | undefined
  if (f) return f.id
  const id = uid()
  db.prepare("INSERT INTO folders(id,workspace_id,parent_id,name) VALUES(?,?,NULL,'Sessions')").run(id, ws)
  return id
}

export async function sessionRoutes(app: FastifyInstance) {
  app.get('/api/workspaces/:ws/sessions', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const a = accessOf(req, ws)
    // the write-up of a session may be kept from someone; the session itself stays in the list
    return list(ws).map((s) => (a.sees(s.pageId) ? s : { ...s, pageId: null, pageTitle: null }))
  })

  app.post('/api/workspaces/:ws/sessions', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = body.safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad session' })
    const d = b.data
    if (d.tStart != null && d.tEnd != null && d.tEnd < d.tStart) return reply.code(400).send({ error: 'The in-world end is before its start' })
    if (d.pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(d.pageId, ws)) return reply.code(400).send({ error: 'Page not found in this world' })
    const id = uid()
    db.transaction(() => {
      const number = ((db.prepare('SELECT MAX(number) m FROM game_sessions WHERE workspace_id = ?').get(ws) as { m: number | null }).m ?? 0) + 1
      const playedOn = d.playedOn ?? today()
      let pageId = d.pageId ?? null
      if (d.createPage && !pageId) {
        pageId = uid()
        const title = `Session ${number}${d.title.trim() ? `: ${d.title.trim()}` : ''}`
        // the last session's open loose ends and its plans for this one come along
        const doc = sessionDoc(number, d.title.trim(), playedOn, carriedFrom(ws, accessOf(req, ws)))
        const t = now()
        db.prepare('INSERT INTO pages(id,workspace_id,folder_id,title,content,props,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
          .run(pageId, ws, ensureSessionFolder(ws), title, JSON.stringify(doc), '{}', t, t)
        const ex = reindexLinks(pageId, ws, doc)
        db.prepare('UPDATE pages SET text = ?, outline = ?, word_count = ?, has_stats = 0 WHERE id = ?').run(ex.text, JSON.stringify(ex.outline), ex.wordCount, pageId)
        setTags(pageId, ['session'])
        recordActivity(pageId, ws, ex.wordCount, true)
      }
      db.prepare('INSERT INTO game_sessions(id,workspace_id,number,title,played_on,t_start,t_end,page_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id, ws, number, d.title.trim(), playedOn, d.tStart ?? null, d.tEnd ?? null, pageId, now())
    })()
    return list(ws).find((s) => s.id === id)
  })

  app.patch('/api/sessions/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = body.partial().safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad session' })
    const s = db.prepare('SELECT * FROM game_sessions WHERE id = ?').get(id) as SessionRow | undefined
    if (!s) return reply.code(404).send({ error: 'not found' })
    const d = b.data
    const tStart = d.tStart === undefined ? s.t_start : d.tStart
    const tEnd = d.tEnd === undefined ? s.t_end : d.tEnd
    if (tStart != null && tEnd != null && tEnd < tStart) return reply.code(400).send({ error: 'The in-world end is before its start' })
    const pageId = d.pageId === undefined ? s.page_id : d.pageId
    if (pageId && !db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pageId, s.workspace_id)) return reply.code(400).send({ error: 'Page not found in this world' })
    db.prepare('UPDATE game_sessions SET title = ?, played_on = ?, t_start = ?, t_end = ?, page_id = ? WHERE id = ?')
      .run(d.title === undefined ? s.title : d.title.trim(), d.playedOn ?? s.played_on, tStart, tEnd, pageId, id)
    return list(s.workspace_id).find((x) => x.id === id)
  })

  app.delete('/api/sessions/:id', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('DELETE FROM game_sessions WHERE id = ?').run(id)
    return { ok: true }
  })

  /** Writing statistics for a date range, plus a per-day series and the busiest pages. */
  app.get('/api/workspaces/:ws/stats', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const q = z.object({ from: day.optional(), to: day.optional() }).safeParse(req.query)
    if (!q.success) return reply.code(400).send({ error: 'bad range' })
    const from = q.data.from ?? '0000-01-01'
    const to = q.data.to ?? FAR // inclusive in the API, exclusive in SQL below
    const toEx = to === FAR ? FAR : new Date(Date.parse(to + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)
    const totals = statsBetween(ws, from, toEx)
    const daily = db.prepare(
      `SELECT day, SUM(written) AS words, SUM(created) AS pages FROM page_activity WHERE workspace_id = ? AND day >= ? AND day < ? GROUP BY day ORDER BY day`,
    ).all(ws, from, toEx)
    const top = db.prepare(
      `SELECT a.page_id AS pageId, p.title, SUM(a.written) AS words FROM page_activity a JOIN pages p ON p.id = a.page_id
       WHERE a.workspace_id = ? AND a.day >= ? AND a.day < ? AND p.deleted_at IS NULL GROUP BY a.page_id HAVING words > 0 ORDER BY words DESC LIMIT 8`,
    ).all(ws, from, toEx)
    const all = db.prepare('SELECT COUNT(*) pages, COALESCE(SUM(word_count),0) words FROM pages WHERE workspace_id = ? AND deleted_at IS NULL').get(ws) as { pages: number; words: number }
    return { totals, daily, top, world: all }
  })
}
