import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { accessOf, addMember, visibleWorldIds, worldRole } from '../access.js'
import { hidesSecretFrom, mayHoldSecret, parseRule, readerView, revealToWriter, ruleInfo, visibleLinks, withoutSecrets, type LinkRow } from '../pageAccess.js'
import { foundAt } from '../discover.js'
import { requireEditor, requireOwner, requireUser } from '../auth.js'
import { db, now } from '../db.js'
import { publishWorld } from '../live.js'
import { appendLive, revalidateCollab } from '../collab.js'
import { may, permissionLabel, permissionsOf } from '../permissions.js'
import { cleanSwitches } from '../features.js'
import { emptyDoc, ensureHeadingIds, type DocNode } from '../doc.js'
import { addGuide } from '../guide.js'
import { docToMarkdown } from '../markdown.js'
import { parseSheet, patchSheet } from '../sheet.js'
import { templatesOf } from './templates.js'
import { pageTypesOf } from './pagetypes.js'
import { statTemplatesOf } from './stattemplates.js'
import { memberIds, playersOf } from '../players.js'
import { tableSlots } from '../table.js'
import { contentHooks, ensureBaseline, pageDerived, pageSummary, portraitOf, recordActivity, recordRevision, reindexLinks, relinkByName, setTags, uid, type PageRow } from '../pages.js'

const docSchema = z.custom<DocNode>((v) => typeof v === 'object' && v !== null && (v as DocNode).type === 'doc')

function wsExists(id: string) {
  return !!db.prepare('SELECT 1 FROM workspaces WHERE id = ? AND deleted_at IS NULL').get(id)
}

/** True when the row with this id belongs to the given world, so ids sent by a client can never pull in another world's data. */
/** A quick note is its writer's; one from before notes had a writer is the GMs'. */
function ownsNote(req: FastifyRequest, z: { created_by: string | null; workspace_id: string }): boolean {
  return z.created_by ? z.created_by === req.user!.id : accessOf(req, z.workspace_id).gm
}

function sameWorld(table: 'folders' | 'pages' | 'zettels', id: string, ws: string) {
  return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND workspace_id = ?`).get(id, ws)
}

/** Props sent whole may carry a sheet; it must be a valid one, and it is stored as parsed (unknown keys dropped). */
function validSheetProps(props: Record<string, any>) {
  if (props.sheet === undefined) return true
  const sheet = parseSheet(props.sheet)
  if (!sheet) return false
  props.sheet = sheet
  return true
}

const MOODS = ['storm', 'night', 'fire', 'mist', 'snow'] as const
type Mood = typeof MOODS[number]

const HEX = /^#[0-9a-f]{6}$/i
const FONT_ID = /^[a-z][a-z0-9-]{0,39}$/
const settingsSchema = z.object({
  /** Text of the todo every new page starts with; empty turns it off. */
  newPageTodo: z.string().max(200),
  /** The rules the world plays by: the 2014 or the 2024 edition of 5e. */
  system: z.enum(['5e', '5e-2024', 'pf2e']),
  /** People can join this world with an invite link. */
  invites: z.boolean(),
  /** The pack the world plays by (an installed one), or null for none. */
  pack: z.string().max(40).nullable(),
  /** The theme everyone in the world sees (its colours and atmosphere), or null for each person's own. */
  look: z.string().regex(/^[a-z][a-z0-9-]{0,29}$/).nullable(),
  /** What the GM has set the mood to for the whole table, or null for none. */
  mood: z.enum(MOODS).nullable(),
  /** The world's own colours, made in the theme editor: shown when the look is "custom". */
  customLook: z.object({
    name: z.string().max(40),
    base: z.string().regex(/^[a-z][a-z0-9-]{0,29}$/),
    bg: z.string().regex(HEX), text: z.string().regex(HEX), accent: z.string().regex(HEX),
  }).nullable(),
  /** The fonts of the world's page text and titles (ids from web/src/fonts.ts); a person's own choice wins. */
  font: z.object({ body: z.string().regex(FONT_ID).nullable(), display: z.string().regex(FONT_ID).nullable() }).partial().nullable(),
  /** Players see only what is shared with them (and what they play or made themselves): a page or folder without a rule is for GMs. */
  sharedOnly: z.boolean(),
  /** Pages found at the table (a token, a pin, a handout of theirs shown to the players): ask the GM, show them by themselves, or neither. */
  discover: z.enum(['off', 'ask', 'auto']),
  /** Today in the world: a day of the world's calendar (as the timeline counts days) and the hour. */
  clock: z.object({ t: z.number().int().min(-10_000_000).max(10_000_000), hour: z.number().int().min(0).max(23) }).nullable(),
  /** The next game: when (ms since 1970), a line about it, and dates to ask the players about. Answers are kept apart (prefs). */
  nextSession: z.object({
    at: z.number().int().min(0).nullable(),
    note: z.string().max(300).default(''),
    options: z.array(z.number().int().min(0)).max(8).default([]),
  }).nullable(),
  /** Features the GM turned off for everyone in the world (web/src/lib/features.ts): id → false; true turns one back on. */
  features: z.record(z.string().max(40), z.boolean()),
}).partial()

export const DEFAULT_WORLD_SETTINGS = {
  newPageTodo: 'Fill me', system: '5e' as '5e' | '5e-2024' | 'pf2e', invites: false, pack: null as string | null,
  look: null as string | null, mood: null as Mood | null, sharedOnly: false, discover: 'off' as 'off' | 'ask' | 'auto',
  customLook: null as { name: string; base: string; bg: string; text: string; accent: string } | null,
  font: null as { body?: string | null; display?: string | null } | null,
  clock: null as { t: number; hour: number } | null,
  nextSession: null as { at: number | null; note: string; options: number[] } | null,
  features: {} as Record<string, boolean>,
}

export function worldSettings(raw: string | null | undefined) {
  let saved: any = {}
  try { saved = JSON.parse(raw || '{}') } catch { /* keep the defaults */ }
  return {
    ...DEFAULT_WORLD_SETTINGS,
    ...(typeof saved.newPageTodo === 'string' ? { newPageTodo: saved.newPageTodo } : {}),
    ...(typeof saved.invites === 'boolean' ? { invites: saved.invites } : {}),
    ...(typeof saved.pack === 'string' && saved.pack ? { pack: saved.pack as string } : {}),
    ...(saved.system === '5e' || saved.system === '5e-2024' || saved.system === 'pf2e' ? { system: saved.system as '5e' | '5e-2024' | 'pf2e' } : {}),
    ...(typeof saved.look === 'string' && saved.look ? { look: saved.look as string } : {}),
    ...((MOODS as readonly string[]).includes(saved.mood) ? { mood: saved.mood as Mood } : {}),
    ...(saved.sharedOnly === true ? { sharedOnly: true } : {}),
    ...(saved.discover === 'ask' || saved.discover === 'auto' ? { discover: saved.discover as 'ask' | 'auto' } : {}),
    ...(saved.customLook && typeof saved.customLook === 'object' ? { customLook: saved.customLook } : {}),
    ...(saved.font && typeof saved.font === 'object' ? { font: saved.font } : {}),
    ...(saved.clock && Number.isInteger(saved.clock.t) ? { clock: { t: saved.clock.t as number, hour: Number(saved.clock.hour) || 0 } } : {}),
    features: cleanSwitches(saved.features),
    ...(saved.nextSession && typeof saved.nextSession === 'object' ? { nextSession: { at: saved.nextSession.at ?? null, note: String(saved.nextSession.note ?? ''), options: Array.isArray(saved.nextSession.options) ? saved.nextSession.options : [] } } : {}),
  }
}

/** A new page starts with the world's default todo: alone in a blank page, after the content when a template or capture supplied some. */
function withStarterTodo(doc: DocNode, ws: string, hasContent: boolean): DocNode {
  const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(ws) as { settings: string } | undefined
  const text = worldSettings(row?.settings).newPageTodo.trim()
  if (!text) return doc
  const todo = { type: 'paragraph', content: [{ type: 'todo', attrs: { message: text, done: false } }] }
  return { ...doc, content: hasContent ? [...(doc.content ?? []), todo] : [todo] }
}

/** The world's links as this person may see them: from and to pages they reach, and none that only sit in a secret kept from them. */
function worldLinks(ws: string, a: ReturnType<typeof accessOf>) {
  const rows = db.prepare(
    `SELECT l.source_id AS sourceId, l.target_id AS targetId, l.target_name AS targetName, l.anchor, l.embed, l.lib_key AS libKey
     FROM links l JOIN pages p ON p.id = l.source_id WHERE p.workspace_id = ? AND p.deleted_at IS NULL`,
  ).all(ws) as LinkRow[]
  if (a.gm) return rows
  const bySource = new Map<string, LinkRow[]>()
  for (const l of rows) if (a.sees(l.sourceId)) (bySource.get(l.sourceId) ?? bySource.set(l.sourceId, []).get(l.sourceId)!).push(l)
  const out: LinkRow[] = []
  for (const [source, list] of bySource) {
    const p = db.prepare('SELECT id, content, text, outline, props FROM pages WHERE id = ?').get(source) as PageRow
    out.push(...visibleLinks(list, a, mayHoldSecret(p.content) ? readerView(p, a.userId, false) : null))
  }
  return out
}

const openTodosIn = (pageId: string, ids: Set<string>) =>
  (db.prepare('SELECT todo_id AS id FROM todos WHERE page_id = ? AND done = 0').all(pageId) as { id: string }[]).filter((t) => ids.has(t.id)).length

/** Moving a page or folder can change who sees it: only GMs may do that, everyone else moves things between places with the same rule. */
const mayMoveBetween = (a: ReturnType<typeof accessOf>, from: string | null, to: string | null) => a.gm || a.ruleKey(from) === a.ruleKey(to)
const NEEDS_GM = 'Only a GM can move this here: who can see it would change.'

export async function contentRoutes(app: FastifyInstance) {
  // ---------- workspaces ----------
  app.get('/api/workspaces', { preHandler: requireUser }, async (req) => {
    const user = req.user!
    const mine = new Set(visibleWorldIds(user))
    return (db.prepare('SELECT id, name, settings, created_at AS createdAt FROM workspaces WHERE deleted_at IS NULL ORDER BY created_at').all() as { id: string; name: string; settings: string; createdAt: number }[])
      .filter((w) => mine.has(w.id))
      .map((w) => ({ ...w, settings: worldSettings(w.settings), role: worldRole(user, w.id) }))
  })

  app.post('/api/workspaces', { preHandler: requireEditor }, async (req, reply) => {
    const b = z.object({ name: z.string().min(1).max(100) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'name required' })
    const id = uid()
    db.transaction(() => {
      db.prepare('INSERT INTO workspaces(id,name,created_at) VALUES(?,?,?)').run(id, b.data.name, now())
      addGuide(db, id)
      // the creator can open it; owners reach every world anyway
      if (req.user!.role !== 'owner') addMember(id, req.user!.id, 'editor', now())
    })()
    return { id, name: b.data.name, settings: worldSettings('{}'), role: 'editor' }
  })

  app.patch('/api/workspaces/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ name: z.string().min(1).max(100).optional(), settings: settingsSchema.optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const row = db.prepare('SELECT settings FROM workspaces WHERE id = ? AND deleted_at IS NULL').get(id) as { settings: string } | undefined
    if (!row) return reply.code(404).send({ error: 'world not found' })
    const look = b.data.settings && ['look', 'mood', 'customLook', 'font'].some((k) => k in b.data.settings!)
    // the world's look and the table's mood are for everyone, so only a GM sets them
    if (look && worldRole(req.user!, id) !== 'gm') return reply.code(403).send({ error: 'Only a GM can change how the world looks.' })
    const sharing = b.data.settings?.sharedOnly !== undefined || b.data.settings?.discover !== undefined
    if (sharing && worldRole(req.user!, id) !== 'gm') return reply.code(403).send({ error: 'Only a GM can change who sees what.' })
    const features = b.data.settings?.features !== undefined
    if (features && worldRole(req.user!, id) !== 'gm') return reply.code(403).send({ error: 'Only a GM can turn features on or off.' })
    // the date in the world goes with the calendar, the next game with the session log (permissions.ts)
    const role = worldRole(req.user!, id)
    const clock = b.data.settings?.clock !== undefined
    if (clock && (!role || !may(id, req.user!.id, role, 'calendar'))) return reply.code(403).send({ error: 'A GM has not allowed you to change the date in the world.' })
    const plan = b.data.settings?.nextSession !== undefined
    if (plan && (!role || !may(id, req.user!.id, role, 'sessions'))) return reply.code(403).send({ error: 'A GM has not allowed you to plan sessions.' })
    if (b.data.name) db.prepare('UPDATE workspaces SET name = ? WHERE id = ?').run(b.data.name, id)
    if (b.data.settings) {
      const current = worldSettings(row.settings)
      const next: Record<string, unknown> = { ...current, ...b.data.settings }
      // the switches sent are merged into the stored ones; only what is off is kept
      if (b.data.settings.features) next.features = cleanSwitches({ ...current.features, ...b.data.settings.features })
      if (typeof b.data.settings.pack === 'string') {
        // choosing a pack means playing by the engine it builds on
        const p = db.prepare('SELECT data FROM system_packs WHERE workspace_id = ? AND slug = ?').get(id, b.data.settings.pack) as { data: string } | undefined
        let base: string | undefined
        try { base = JSON.parse(p?.data ?? '{}').base } catch { /* unreadable */ }
        if (!p || !base) return reply.code(400).send({ error: 'That pack is not installed in this world.' })
        next.system = base
      } else if (b.data.settings.system !== undefined && b.data.settings.pack === undefined) {
        // choosing one of the built-in rules leaves any pack
        next.pack = null
      }
      for (const k of ['pack', 'look', 'mood', 'customLook', 'font', 'clock', 'nextSession']) if (next[k] === null) delete next[k]
      db.prepare('UPDATE workspaces SET settings = ? WHERE id = ?').run(JSON.stringify(next), id)
    }
    const settings = worldSettings((db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(id) as { settings: string }).settings)
    if (look) publishWorld(id, { k: 'look', look: settings.look, mood: settings.mood, customLook: settings.customLook, font: settings.font })
    // who sees what changed for everyone: their lists reload and live editors are checked again
    if (sharing) { revalidateCollab(); publishWorld(id, { k: 'refresh', area: 'access' }) }
    if (clock || plan) publishWorld(id, { k: 'time', clock: settings.clock, nextSession: settings.nextSession })
    if (features) publishWorld(id, { k: 'features', features: settings.features })
    return { ok: true, settings }
  })

  app.delete('/api/workspaces/:id', { preHandler: requireOwner }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('UPDATE workspaces SET deleted_at = ? WHERE id = ?').run(now(), id)
    return { ok: true }
  })

  // ---------- bootstrap: everything the client cache needs in one request ----------
  app.get('/api/workspaces/:ws/bootstrap', { preHandler: requireUser }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    if (!wsExists(ws)) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req, ws)
    const user = req.user!
    const pages = (db.prepare('SELECT * FROM pages WHERE workspace_id = ? AND deleted_at IS NULL').all(ws) as (PageRow & { access: string | null })[]).filter((p) => a.sees(p.id))
    // what each page looks like to this person once the secrets kept from them are gone (null: as stored)
    const views = new Map(pages.map((p) => [p.id, readerView(p, user.id, a.gm)]))
    const tagRows = (db.prepare(
      'SELECT pt.page_id, pt.tag FROM page_tags pt JOIN pages p ON p.id = pt.page_id WHERE p.workspace_id = ? AND p.deleted_at IS NULL',
    ).all(ws) as { page_id: string; tag: string }[]).filter((t) => a.sees(t.page_id))
    const todoMap = new Map((db.prepare('SELECT page_id, COUNT(*) n FROM todos WHERE workspace_id = ? AND done = 0 GROUP BY page_id').all(ws) as { page_id: string; n: number }[]).map((r) => [r.page_id, r.n]))
    const tagMap = new Map<string, string[]>()
    for (const t of tagRows) (tagMap.get(t.page_id) ?? tagMap.set(t.page_id, []).get(t.page_id)!).push(t.tag)
    const links = worldLinks(ws, a)
    const folders = (db.prepare(
      'SELECT id, parent_id AS parentId, name, sort, access FROM folders WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY sort, name',
    ).all(ws) as { id: string; parentId: string | null; name: string; sort: number; access: string | null }[])
      .filter((f) => a.seesFolder(f.id))
      .map(({ access, ...f }) => ({ ...f, ...(a.gm ? { access: parseRule(access) } : { level: a.folderLevel(f.id) }) }))
    // quick notes are the writer's own; those from before they had a writer are the GMs'
    const zettels = (db.prepare(
      `SELECT id, body, tags, created_at AS createdAt, page_id AS pageId, processed_at AS processedAt, created_by AS createdBy
       FROM zettels WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`,
    ).all(ws) as any[]).filter((z) => (z.createdBy ? z.createdBy === user.id : a.gm)).map(({ createdBy: _, ...z }) => z)
    return {
      /** what this person is in the world: gm, editor or viewer */
      role: a.role,
      /** what they may make here, permission by permission (permissions.ts) */
      permissions: permissionsOf(ws, user.id, a.role),
      folders,
      links,
      templates: templatesOf(ws),
      pageTypes: pageTypesOf(ws),
      statTemplates: statTemplatesOf(ws),
      zettels: zettels.map((z) => ({ ...z, pageId: a.sees(z.pageId) ? z.pageId : null, tags: JSON.parse(z.tags) })),
      pages: pages.map((p) => {
        const props = JSON.parse(p.props)
        const v = views.get(p.id)
        return {
          id: p.id, folderId: p.folder_id, title: p.title, icon: p.icon,
          aliases: JSON.parse(p.aliases), tags: tagMap.get(p.id) ?? [],
          outline: v ? v.outline : JSON.parse(p.outline), text: (v ? v.text : p.text).slice(0, 4000),
          hasStats: v ? v.hasStats : !!p.has_stats, portrait: v ? (props?.portrait ? String(props.portrait) : v.firstImage) : portraitOf(p, props), type: props?.type ?? null, library: props?.library ?? null,
          wordCount: v ? v.wordCount : p.word_count, createdAt: p.created_at, updatedAt: p.updated_at,
          position: p.position ?? null,
          todos: v ? openTodosIn(p.id, v.todos) : todoMap.get(p.id) ?? 0,
          ...(a.gm ? { access: parseRule(p.access) } : { level: a.level(p.id) }),
          // made by this player: theirs to share and delete
          ...(!a.gm && a.mine(p.id) ? { mine: true, access: parseRule(p.access) } : {}),
        }
      }),
    }
  })

  app.get('/api/workspaces/:ws/links', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    return worldLinks(ws, accessOf(req, ws))
  })

  // ---------- folders ----------
  app.post('/api/workspaces/:ws/folders', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = z.object({ name: z.string().min(1).max(100), parentId: z.string().nullable().optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    if (b.data.parentId && !sameWorld('folders', b.data.parentId, ws)) return reply.code(400).send({ error: 'bad request' })
    if (accessOf(req, ws).folderLevel(b.data.parentId ?? null) !== 'edit') return reply.code(403).send({ error: 'You can not add to this folder.' })
    const id = uid()
    db.prepare('INSERT INTO folders(id,workspace_id,parent_id,name) VALUES(?,?,?,?)').run(id, ws, b.data.parentId ?? null, b.data.name)
    return { id, parentId: b.data.parentId ?? null, name: b.data.name, sort: 0 }
  })

  app.patch('/api/folders/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ name: z.string().min(1).max(100).optional(), parentId: z.string().nullable().optional(), sort: z.number().optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const own = db.prepare('SELECT workspace_id AS w FROM folders WHERE id = ?').get(id) as { w: string } | undefined
    if (own && b.data.parentId && !sameWorld('folders', b.data.parentId, own.w)) return reply.code(400).send({ error: 'bad request' })
    if (b.data.parentId) {
      // refuse to move a folder inside itself or its own descendants
      let cur: string | null = b.data.parentId
      while (cur) {
        if (cur === id) return reply.code(400).send({ error: 'Cannot move a folder into itself' })
        cur = (db.prepare('SELECT parent_id p FROM folders WHERE id = ?').get(cur) as { p: string | null } | undefined)?.p ?? null
      }
    }
    const f = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as any
    if (!f) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req)
    if (!a.gm) {
      if (!a.seesFolder(id) || a.folderLevel(id) !== 'edit') return reply.code(403).send({ error: 'You can not change this folder.' })
      // a folder with a rule of its own takes it along; one without changes what it inherits
      if (b.data.parentId !== undefined && !parseRule(f.access) && !mayMoveBetween(a, f.parent_id, b.data.parentId)) return reply.code(403).send({ error: NEEDS_GM })
      if (b.data.parentId && a.folderLevel(b.data.parentId) !== 'edit') return reply.code(403).send({ error: 'You can not add to that folder.' })
    }
    db.prepare('UPDATE folders SET name = ?, parent_id = ?, sort = ? WHERE id = ?').run(
      b.data.name ?? f.name, b.data.parentId === undefined ? f.parent_id : b.data.parentId, b.data.sort ?? f.sort, id)
    return { ok: true }
  })

  app.delete('/api/folders/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const f = db.prepare('SELECT parent_id, access FROM folders WHERE id = ?').get(id) as { parent_id: string | null; access: string | null } | undefined
    if (!f) return { ok: true }
    const a = accessOf(req)
    // the contents move up a level: only a GM may do that when it changes who sees them
    if (!a.gm && (a.folderLevel(id) !== 'edit' || parseRule(f.access) || !mayMoveBetween(a, id, f.parent_id))) return reply.code(403).send({ error: NEEDS_GM })
    // children move up one level instead of being lost
    db.prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?').run(f.parent_id, id)
    db.prepare('UPDATE pages SET folder_id = ? WHERE folder_id = ?').run(f.parent_id, id)
    db.prepare('DELETE FROM folders WHERE id = ?').run(id)
    return { ok: true }
  })

  // ---------- pages ----------
  app.post('/api/workspaces/:ws/pages', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    if (!wsExists(ws)) return reply.code(404).send({ error: 'workspace not found' })
    const b = z.object({
      title: z.string().max(300).default(''),
      folderId: z.string().nullable().optional(),
      content: docSchema.optional(),
      props: z.record(z.string(), z.any()).optional(),
      tags: z.array(z.string()).optional(),
      sourceZettelId: z.string().optional(),
      /** made by an import: no starter todo, and its text does not count as words written */
      imported: z.boolean().optional(),
    }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    if (b.data.folderId && !sameWorld('folders', b.data.folderId, ws)) return reply.code(400).send({ error: 'bad request' })
    if (b.data.sourceZettelId && !sameWorld('zettels', b.data.sourceZettelId, ws)) return reply.code(400).send({ error: 'bad request' })
    if (b.data.props && !validSheetProps(b.data.props)) return reply.code(400).send({ error: 'bad request' })
    const acc = accessOf(req, ws)
    const character = b.data.props?.type === 'pc'
    if (!may(ws, req.user!.id, acc.role, character ? 'characters' : 'pages')) {
      return reply.code(403).send({ error: `A GM has not allowed you to do this here (${permissionLabel(character ? 'characters' : 'pages').toLowerCase()}).` })
    }
    // a page goes where its maker may write. A player who only reads the world, or one who can not write at the top (where players
    // see only what is shared with them), makes a page of their own: only they and the GMs see it at first
    const target = b.data.folderId ?? null
    if (target && acc.folderLevel(target) !== 'edit') return reply.code(403).send({ error: 'You can not add pages to this folder.' })
    const ownOnly = !acc.gm && (acc.role === 'viewer' || acc.folderLevel(target) !== 'edit')
    if (b.data.sourceZettelId && !acc.gm && (db.prepare('SELECT created_by FROM zettels WHERE id = ?').get(b.data.sourceZettelId) as { created_by: string | null } | undefined)?.created_by !== req.user!.id) {
      return reply.code(400).send({ error: 'bad request' })
    }
    // who plays a character is the GM's to say; a player's own character is played by them
    if (b.data.props && !acc.gm) {
      if (b.data.props.type === 'pc') b.data.props.players = [req.user!.id]
      else delete b.data.props.players
    }
    const access = ownOnly ? JSON.stringify({ everyone: 'none' }) : null
    const id = uid()
    const doc = ensureHeadingIds(b.data.imported ? b.data.content ?? emptyDoc() : withStarterTodo(b.data.content ?? emptyDoc(), ws, !!b.data.content))
    if (!accessOf(req, ws).gm) revealToWriter(doc, req.user!.id)
    const t = now()
    db.transaction(() => {
      db.prepare(
        `INSERT INTO pages(id,workspace_id,folder_id,title,content,props,source_zettel_id,created_at,updated_at,created_by,access)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id, ws, b.data.folderId ?? null, b.data.title, JSON.stringify(doc), JSON.stringify(b.data.props ?? {}), b.data.sourceZettelId ?? null, t, t, req.user!.id, access)
      const ex = reindexLinks(id, ws, doc)
      db.prepare('UPDATE pages SET text = ?, outline = ?, word_count = ?, has_stats = ? WHERE id = ?').run(ex.text, JSON.stringify(ex.outline), ex.wordCount, ex.hasStats ? 1 : 0, id)
      if (b.data.tags) setTags(id, b.data.tags)
      // text imported from the library or another app was not written by the user, so it does not count as words written
      const imported = b.data.imported || (typeof b.data.props?.library === 'string' && b.data.props.library !== '')
      recordActivity(id, ws, imported ? 0 : ex.wordCount, true)
      if (b.data.title.trim()) relinkByName(ws, id, b.data.title, [])
      if (b.data.sourceZettelId) {
        db.prepare('UPDATE zettels SET page_id = ?, processed_at = ? WHERE id = ?').run(id, t, b.data.sourceZettelId)
      }
    })()
    return pageSummary(db.prepare('SELECT * FROM pages WHERE id = ?').get(id) as PageRow)
  })

  /**
   * The order of the pages in one folder (or at the top), as someone put them by hand: the ids in order. Pages not listed keep
   * their place after them, in A to Z order. With `reset` the folder goes back to A to Z. Only pages this person may change move.
   */
  /**
   * Renames a tag on every page of the world that has it, with the tags under it (#npc/guard moves along with #npc). When the new
   * name is already in use the two become one. Only on pages the person may change; the rest keep the old name.
   */
  app.post('/api/workspaces/:ws/tags/rename', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const clean = (t: string) => t.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-').replace(/\/+$/, '')
    const b = z.object({ from: z.string().min(1).max(100), to: z.string().min(1).max(100) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const from = clean(b.data.from), to = clean(b.data.to)
    if (!from || !to) return reply.code(400).send({ error: 'A tag needs a name.' })
    if (from === to) return { pages: 0, skipped: 0 }
    if (to.startsWith(`${from}/`)) return reply.code(400).send({ error: 'A tag can not move under itself.' })
    const a = accessOf(req, ws)
    const rows = db.prepare(
      `SELECT t.page_id AS pageId, t.tag FROM page_tags t JOIN pages p ON p.id = t.page_id
       WHERE p.workspace_id = ? AND p.deleted_at IS NULL AND (t.tag = ? OR substr(t.tag, 1, ?) = ?)`,
    ).all(ws, from, from.length + 1, `${from}/`) as { pageId: string; tag: string }[]
    const pages = new Set<string>(), skipped = new Set<string>()
    const del = db.prepare('DELETE FROM page_tags WHERE page_id = ? AND tag = ?')
    const ins = db.prepare('INSERT OR IGNORE INTO page_tags(page_id, tag) VALUES(?, ?)')
    const touch = db.prepare('UPDATE pages SET updated_at = ? WHERE id = ?')
    const t = Date.now()
    db.transaction(() => {
      for (const r of rows) {
        if (!a.gm && a.level(r.pageId) !== 'edit') { skipped.add(r.pageId); continue }
        del.run(r.pageId, r.tag)
        ins.run(r.pageId, to + r.tag.slice(from.length))
        if (!pages.has(r.pageId)) touch.run(t, r.pageId)
        pages.add(r.pageId)
      }
    })()
    return { pages: pages.size, skipped: skipped.size }
  })

  app.put('/api/workspaces/:ws/page-order', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = z.object({ folderId: z.string().nullable(), ids: z.array(z.string()).max(2000).default([]), reset: z.boolean().optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const a = accessOf(req, ws)
    if (b.data.folderId && !sameWorld('folders', b.data.folderId, ws)) return reply.code(400).send({ error: 'bad request' })
    if (!a.gm && a.folderLevel(b.data.folderId) !== 'edit') return reply.code(403).send({ error: 'You can not change the order in this folder.' })
    const inFolder = db.prepare('SELECT id FROM pages WHERE workspace_id = ? AND deleted_at IS NULL AND folder_id IS ?').all(ws, b.data.folderId) as { id: string }[]
    const here = new Set(inFolder.map((r) => r.id))
    const set = db.prepare('UPDATE pages SET position = ? WHERE id = ?')
    db.transaction(() => {
      if (b.data.reset) { for (const id of here) set.run(null, id); return }
      b.data.ids.filter((id) => here.has(id) && (a.gm || a.level(id) === 'edit')).forEach((id, i) => set.run(i + 1, id))
    })()
    return { ok: true }
  })

  app.get('/api/pages/:id', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const p = db.prepare('SELECT * FROM pages WHERE id = ?').get(id) as PageRow | undefined
    if (!p) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req, p.workspace_id)
    const view = readerView(p, req.user!.id, a.gm)
    return {
      ...pageSummary(p), content: view ? view.doc : JSON.parse(p.content), props: JSON.parse(p.props), outline: view ? view.outline : JSON.parse(p.outline),
      level: a.level(p.id),
      // found at the table: when, and in which session
      ...(() => { const f = foundAt(p.workspace_id, p.id); return f ? { found: f } : {} })(),
      // the text holds secrets kept from this person: they read it from here, without them, and do not join the live document
      ...(view ? { secretsHidden: true } : {}),
      ...(a.gm ? { accessInfo: ruleInfo(p.id) } : {}),
    }
  })

  /** One page as a Markdown file, as this person reads it (secrets kept from them are not in it), with links by title. */
  app.get('/api/pages/:id/markdown', { preHandler: requireUser }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const p = db.prepare('SELECT * FROM pages WHERE id = ? AND deleted_at IS NULL').get(id) as PageRow | undefined
    if (!p) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req, p.workspace_id)
    if (!a.sees(p.id)) return reply.code(404).send({ error: 'not found' })
    const view = readerView(p, req.user!.id, a.gm)
    // pictures keep working outside the app with the server's full address
    const origin = `${req.protocol}://${req.headers.host ?? 'localhost'}`
    const full = (n: DocNode): DocNode => ({
      ...n,
      ...(typeof n.attrs?.src === 'string' && n.attrs.src.startsWith('/api/') ? { attrs: { ...n.attrs, src: origin + n.attrs.src } } : {}),
      ...(n.content ? { content: n.content.map(full) } : {}),
    })
    const doc = full((view ? view.doc : JSON.parse(p.content)) as DocNode)
    const titles = new Map((db.prepare('SELECT id, title FROM pages WHERE workspace_id = ? AND deleted_at IS NULL').all(p.workspace_id) as { id: string; title: string }[])
      .filter((r) => a.sees(r.id)).map((r) => [r.id, r.title]))
    const body = `# ${p.title || 'Untitled'}\n\n${docToMarkdown(doc, { root: '', images: new Map(), titles })}`
    const name = `${(p.title || 'Untitled').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page'}.md`
    return reply
      .header('content-type', 'text/markdown; charset=utf-8')
      .header('content-disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`)
      .send(body)
  })

  // Blocks added at the end of a page: a block moved from another page, a line of quick capture. Goes through the shared
  // document, so people writing in the page at the time see them come in.
  app.post('/api/pages/:id/append', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ content: z.array(z.custom<DocNode>((v) => typeof v === 'object' && v !== null && typeof (v as DocNode).type === 'string')).min(1).max(200) }).safeParse(req.body)
    if (!b.success || JSON.stringify(b.data.content).length > 500_000) return reply.code(400).send({ error: 'bad request' })
    const p = db.prepare('SELECT * FROM pages WHERE id = ? AND deleted_at IS NULL').get(id) as PageRow | undefined
    if (!p) return reply.code(404).send({ error: 'not found' })
    const a = accessOf(req, p.workspace_id)
    const doc: DocNode = { type: 'doc', content: b.data.content }
    // secrets are the GM's: nobody else brings one into a page
    if (!a.gm && hidesSecretFrom(doc, req.user!.id, false)) return reply.code(403).send({ error: 'Only a GM can add a secret to a page.' })
    ensureHeadingIds(doc)
    ensureBaseline(id)
    if (!appendLive(id, doc.content!, req.user!)) return reply.code(404).send({ error: 'not found' })
    return { ok: true }
  })

  app.patch('/api/pages/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({
      title: z.string().max(300).optional(),
      icon: z.string().max(16).nullable().optional(),
      folderId: z.string().nullable().optional(),
      aliases: z.array(z.string().max(300)).optional(),
      tags: z.array(z.string().max(100)).optional(),
      content: docSchema.optional(),
      props: z.record(z.string(), z.any()).optional(),
      /** Changes to single fields, merged into the stored props, so two people editing different fields do not overwrite each other. A null value removes the field. */
      propsPatch: z.object({
        data: z.record(z.string(), z.any()).optional(),
        portrait: z.string().nullable().optional(),
        type: z.string().nullable().optional(),
        /** Sheet fields by path ("hp.max"); see server/src/sheet.ts. */
        sheet: z.record(z.string(), z.any()).optional(),
        /** The accounts that play this character: they may change its text and sheet, and move its tokens. */
        players: z.array(z.string().max(64)).max(12).optional(),
        /** What the character builder needs of a homebrew class, species or background (web/src/lib/homebrew.ts). */
        rules: z.record(z.string(), z.any()).nullable().optional(),
        /** The library entry the page was made from or was put into. */
        library: z.string().max(200).nullable().optional(),
        /** Weather over the app while this page is open, instead of the world's mood. */
        mood: z.enum(MOODS).nullable().optional(),
      }).optional(),
      /** the text comes from an import: it does not count as words written */
      imported: z.boolean().optional(),
    }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const p = db.prepare('SELECT * FROM pages WHERE id = ?').get(id) as PageRow | undefined
    if (!p) return reply.code(404).send({ error: 'not found' })
    const d = b.data
    // someone who only reads the world changes the page of their own character: its title, text and sheet, nothing else
    // a page they made themselves is theirs to change in full, except where it lies and who plays it
    if (req.playerEdit && req.ownPage && (d.folderId !== undefined || d.propsPatch?.players)) {
      return reply.code(403).send({ error: 'Only a GM can move this page or say who plays it.' })
    }
    if (req.playerEdit && !req.ownPage && (d.icon !== undefined || d.folderId !== undefined || d.aliases || d.tags || d.props || d.propsPatch?.type !== undefined || d.propsPatch?.players || d.propsPatch?.library !== undefined || d.propsPatch?.rules !== undefined)) {
      return reply.code(403).send({ error: 'Players can change the text and sheet of their own character only.' })
    }
    if (d.props && !accessOf(req, p.workspace_id).gm) {
      // who plays a character stays as it was, whatever the whole props sent say
      const before = playersOf(p.props)
      if (before.length) d.props.players = before; else delete d.props.players
    }
    const a = accessOf(req, p.workspace_id)
    if (d.content && !a.gm && mayHoldSecret(p.content) && hidesSecretFrom(JSON.parse(p.content), req.user!.id, false)) {
      return reply.code(403).send({ error: 'This page holds secrets you can not see, so only a GM can change its text.' })
    }
    if (d.folderId !== undefined && !a.gm) {
      if (!parseRule((p as PageRow & { access: string | null }).access) && !mayMoveBetween(a, p.folder_id, d.folderId)) return reply.code(403).send({ error: NEEDS_GM })
      if (a.folderLevel(d.folderId) !== 'edit') return reply.code(403).send({ error: 'You can not add pages to that folder.' })
    }
    if (d.propsPatch?.players) {
      const members = memberIds(p.workspace_id)
      if (d.propsPatch.players.some((u) => !members.has(u))) return reply.code(400).send({ error: 'Only members of this world can play a character in it.' })
    }
    const playersBefore = playersOf(p.props)
    const tokenBefore = (() => { try { const t = JSON.parse(p.props)?.data?.token; return typeof t === 'string' ? t : '' } catch { return '' } })()
    if (d.folderId && !sameWorld('folders', d.folderId, p.workspace_id)) return reply.code(400).send({ error: 'bad request' })
    if (d.props && !validSheetProps(d.props)) return reply.code(400).send({ error: 'bad request' })
    if (d.propsPatch) {
      const merged: any = { ...(d.props ?? JSON.parse(p.props)) }
      const pp = d.propsPatch
      if (pp.data) {
        merged.data = { ...(merged.data ?? {}) }
        for (const [k, v] of Object.entries(pp.data)) { if (v === null || v === '') delete merged.data[k]; else merged.data[k] = v }
        // the old stat block is the source until the sheet is edited itself: changing it drops a sheet made from the earlier text
        if ('main' in pp.data && !pp.sheet) delete merged.sheet
      }
      if (pp.sheet) {
        const sheet = patchSheet(merged.sheet, pp.sheet)
        if (!sheet) return reply.code(400).send({ error: 'bad request' })
        merged.sheet = sheet
      }
      for (const k of ['portrait', 'type', 'library', 'mood'] as const) {
        if (pp[k] === undefined) continue
        if (pp[k]) merged[k] = pp[k]; else delete merged[k]
      }
      if (pp.players) { if (pp.players.length) merged.players = [...new Set(pp.players)]; else delete merged.players }
      if (pp.rules !== undefined) { if (pp.rules) merged.rules = pp.rules; else delete merged.rules }
      d.props = merged
    }
    if (d.content) { ensureHeadingIds(d.content); if (!a.gm) revealToWriter(d.content, req.user!.id) }

    db.transaction(() => {
      ensureBaseline(id)
      const title = d.title ?? p.title
      const aliases = d.aliases ?? (JSON.parse(p.aliases) as string[])
      let content = p.content, text = p.text, outline = p.outline, wc = p.word_count, hasStats = p.has_stats
      if (d.content) {
        content = JSON.stringify(d.content)
        const ex = reindexLinks(id, p.workspace_id, d.content, d.props ?? JSON.parse(p.props))
        text = ex.text; outline = JSON.stringify(ex.outline); wc = ex.wordCount; hasStats = ex.hasStats ? 1 : 0
        if (!d.imported) recordActivity(id, p.workspace_id, ex.wordCount - p.word_count)
      }
      db.prepare(
        `UPDATE pages SET title=?, icon=?, folder_id=?, aliases=?, content=?, text=?, outline=?, word_count=?, has_stats=?, props=?, updated_at=? WHERE id=?`,
      ).run(
        title, d.icon === undefined ? p.icon : d.icon, d.folderId === undefined ? p.folder_id : d.folderId,
        JSON.stringify(aliases), content, text, outline, wc, hasStats, d.props ? JSON.stringify(d.props) : p.props, now(), id,
      )
      // linked fields live in props, so a props-only save has to refresh the link index too
      if (d.props && !d.content) reindexLinks(id, p.workspace_id, JSON.parse(p.content) as DocNode, d.props)
      if (d.tags) setTags(id, d.tags)
      // a page moved to another folder starts there in A to Z order, not at the place it had in the old one
      if (d.folderId !== undefined && d.folderId !== p.folder_id) db.prepare('UPDATE pages SET position = NULL WHERE id = ?').run(id)
      if (d.title !== undefined || d.aliases) relinkByName(p.workspace_id, id, title, aliases)
      recordRevision(id, req.user!)
    })()
    // a document sent over REST replaces whatever is being edited live; open editors reload it
    if (d.content) contentHooks.replaced(id)
    const playersAfter = playersOf(d.props ?? p.props)
    if (playersAfter.join() !== playersBefore.join()) contentHooks.playersChanged(p.workspace_id, id, playersBefore, playersAfter)
    // the character's tokens on the table follow a new token picture
    const tokenAfter = d.propsPatch?.data?.token
    if (typeof tokenAfter === 'string' && tokenAfter && tokenAfter !== tokenBefore) tableSlots.setPageTokenImages(p.workspace_id, id, tokenAfter, tokenBefore)
    return pageDerived(id)
  })

  // soft delete -> trash
  app.delete('/api/pages/:id', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('UPDATE pages SET deleted_at = ? WHERE id = ?').run(now(), id)
    return { ok: true }
  })

  app.get('/api/workspaces/:ws/trash', { preHandler: requireUser }, async (req) => {
    const { ws } = req.params as { ws: string }
    const a = accessOf(req, ws)
    const rows = db.prepare('SELECT * FROM pages WHERE workspace_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(ws) as PageRow[]
    // a player's own pages are theirs to bring back or delete for good
    return rows.filter((r) => a.sees(r.id)).map((r) => ({ ...pageSummary(r), ...(!a.gm && a.mine(r.id) ? { mine: true } : {}) }))
  })

  app.post('/api/pages/:id/restore', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    const p = db.prepare('SELECT workspace_id, title, aliases, content FROM pages WHERE id = ?').get(id) as any
    if (!p) return { ok: false }
    db.prepare('UPDATE pages SET deleted_at = NULL WHERE id = ?').run(id)
    reindexLinks(id, p.workspace_id, JSON.parse(p.content))
    relinkByName(p.workspace_id, id, p.title, JSON.parse(p.aliases))
    return { ok: true }
  })

  app.delete('/api/pages/:id/purge', { preHandler: requireEditor }, async (req) => {
    const { id } = req.params as { id: string }
    db.prepare('UPDATE links SET target_id = NULL WHERE target_id = ?').run(id)
    db.prepare('DELETE FROM pages WHERE id = ? AND deleted_at IS NOT NULL').run(id)
    return { ok: true }
  })

  // ---------- history ----------
  app.get('/api/pages/:id/versions', { preHandler: requireUser }, async (req) => {
    const { id } = req.params as { id: string }
    return db.prepare(
      `SELECT id, title, word_count AS wordCount, created_at AS createdAt, author_name AS authorName, reason, restored_from AS restoredFrom
       FROM page_versions WHERE page_id = ? ORDER BY created_at DESC, rowid DESC`,
    ).all(id)
  })

  app.get('/api/versions/:vid', { preHandler: requireUser }, async (req, reply) => {
    const { vid } = req.params as { vid: string }
    const v = db.prepare('SELECT * FROM page_versions WHERE id = ?').get(vid) as any
    if (!v) return reply.code(404).send({ error: 'not found' })
    // an older text can hold a secret the page no longer has; it is kept from the same people
    const content = req.worldRole === 'gm' ? JSON.parse(v.content) : withoutSecrets(JSON.parse(v.content), req.user!.id, false)
    return { id: v.id, pageId: v.page_id, title: v.title, content, createdAt: v.created_at, authorName: v.author_name, meta: v.meta ? JSON.parse(v.meta) : null }
  })

  // Puts the whole page back as it was in a version: text, title, special-page fields, portrait, icon, aliases and tags. The restore is itself a history entry.
  app.post('/api/versions/:vid/restore', { preHandler: requireEditor }, async (req, reply) => {
    const { vid } = req.params as { vid: string }
    const v = db.prepare('SELECT * FROM page_versions WHERE id = ?').get(vid) as any
    if (!v) return reply.code(404).send({ error: 'not found' })
    const p = db.prepare('SELECT * FROM pages WHERE id = ? AND deleted_at IS NULL').get(v.page_id) as PageRow | undefined
    if (!p) return reply.code(404).send({ error: 'not found' })
    // putting back an older text would drop or bring back secrets this person can not see
    if (req.worldRole !== 'gm' && ((mayHoldSecret(p.content) && hidesSecretFrom(JSON.parse(p.content), req.user!.id, false)) || (mayHoldSecret(v.content) && hidesSecretFrom(JSON.parse(v.content), req.user!.id, false)))) {
      return reply.code(403).send({ error: 'This page holds secrets you can not see, so only a GM can restore it.' })
    }
    const doc = ensureHeadingIds(JSON.parse(v.content) as DocNode)
    const meta = v.meta ? JSON.parse(v.meta) as { icon: string | null; aliases: string[]; tags: string[] } : null
    db.transaction(() => {
      // a live editor may not have saved yet; make sure what is on the page now is in the history before it is replaced
      recordRevision(p.id, null)
      const aliases = meta?.aliases ?? (JSON.parse(p.aliases) as string[])
      const props = v.props ?? p.props
      const ex = reindexLinks(p.id, p.workspace_id, doc, JSON.parse(props))
      recordActivity(p.id, p.workspace_id, ex.wordCount - p.word_count)
      db.prepare('UPDATE pages SET title=?, icon=?, aliases=?, content=?, text=?, outline=?, word_count=?, has_stats=?, props=?, updated_at=? WHERE id=?')
        .run(v.title, meta ? meta.icon : p.icon, JSON.stringify(aliases), JSON.stringify(doc), ex.text, JSON.stringify(ex.outline), ex.wordCount, ex.hasStats ? 1 : 0, props, now(), p.id)
      if (meta) setTags(p.id, meta.tags)
      relinkByName(p.workspace_id, p.id, v.title, aliases)
      recordRevision(p.id, req.user!, { reason: 'restore', restoredFrom: v.created_at })
    })()
    contentHooks.replaced(p.id)
    const s = pageSummary(db.prepare('SELECT * FROM pages WHERE id = ?').get(p.id) as PageRow)
    return { ...pageDerived(p.id), title: s.title, icon: s.icon, aliases: s.aliases, tags: s.tags }
  })

  // ---------- zettelkasten ----------
  app.post('/api/workspaces/:ws/zettels', { preHandler: requireEditor }, async (req, reply) => {
    const { ws } = req.params as { ws: string }
    const b = z.object({ body: z.string().min(1).max(20000), tags: z.array(z.string()).default([]) }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'body required' })
    if (!wsExists(ws)) return reply.code(404).send({ error: 'workspace not found' })
    const id = uid(), t = now()
    db.prepare('INSERT INTO zettels(id,workspace_id,body,tags,created_at,created_by) VALUES(?,?,?,?,?,?)').run(id, ws, b.data.body, JSON.stringify(b.data.tags), t, req.user!.id)
    return { id, body: b.data.body, tags: b.data.tags, createdAt: t, pageId: null, processedAt: null }
  })

  app.patch('/api/zettels/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const b = z.object({ body: z.string().max(20000).optional(), tags: z.array(z.string()).optional(), processed: z.boolean().optional() }).safeParse(req.body)
    if (!b.success) return reply.code(400).send({ error: 'bad request' })
    const z0 = db.prepare('SELECT * FROM zettels WHERE id = ?').get(id) as any
    if (!z0 || !ownsNote(req, z0)) return reply.code(404).send({ error: 'not found' })
    db.prepare('UPDATE zettels SET body = ?, tags = ?, processed_at = ? WHERE id = ?').run(
      b.data.body ?? z0.body, b.data.tags ? JSON.stringify(b.data.tags) : z0.tags,
      b.data.processed === undefined ? z0.processed_at : b.data.processed ? now() : null, id)
    return { ok: true }
  })

  app.delete('/api/zettels/:id', { preHandler: requireEditor }, async (req, reply) => {
    const { id } = req.params as { id: string }
    const z0 = db.prepare('SELECT * FROM zettels WHERE id = ?').get(id) as any
    if (!z0 || !ownsNote(req, z0)) return reply.code(404).send({ error: 'not found' })
    db.prepare('UPDATE zettels SET deleted_at = ? WHERE id = ?').run(now(), id)
    return { ok: true }
  })
}




