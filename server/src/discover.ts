import type { AuthUser } from './auth.js'
import { db, now } from './db.js'
import { revalidateCollab } from './collab.js'
import { publishWorld } from './live.js'
import { parseRule, storedRule, worldAccess } from './pageAccess.js'

// Fog of war for the wiki. When something of a page shows up at the table for the players (a token linked to it comes out
// of hiding, a pin that opens it, a handout of it), the page is "discovered": with the world set to ask, the GM finds it in a
// list to show or keep hidden; set to show by itself, the players can read it at once. Either way it remembers the session
// it was found in. Showing a page gives it its own rule "everyone may read"; a page the GM hid on purpose (its own rule says
// nobody) is never shown without asking. Secret boxes stay secret as always: players get the reader's view.

export type DiscoverMode = 'off' | 'ask' | 'auto'

export function discoverMode(ws: string): DiscoverMode {
  const row = db.prepare('SELECT settings FROM workspaces WHERE id = ?').get(ws) as { settings: string | null } | undefined
  try { const v = JSON.parse(row?.settings || '{}').discover; return v === 'ask' || v === 'auto' ? v : 'off' } catch { return 'off' }
}

/** The players of a world: members who are not GMs (owner accounts are GMs everywhere). */
function playersOfWorld(ws: string) {
  return db.prepare(
    `SELECT m.user_id AS id, CASE WHEN u.role = 'viewer' THEN 'viewer' ELSE m.role END AS role FROM workspace_members m JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = ? AND u.role != 'owner' AND NOT (m.role = 'editor' AND COALESCE(m.gm, 0) = 1)`,
  ).all(ws) as { id: string; role: 'editor' | 'viewer' }[]
}

/** Does some player not reach this page yet? */
export function hiddenFromPlayers(ws: string, pageId: string): boolean {
  return playersOfWorld(ws).some((p) => !worldAccess({ id: p.id } as AuthUser, ws, p.role).sees(pageId))
}

/** The number of the session being played: the latest one on or before today. */
function sessionNow(ws: string): number | null {
  const today = new Date().toISOString().slice(0, 10)
  const r = db.prepare('SELECT number FROM game_sessions WHERE workspace_id = ? AND played_on <= ? ORDER BY played_on DESC, number DESC LIMIT 1').get(ws, today) as { number: number } | undefined
  return r?.number ?? null
}

/** Lets every player read the page; false when its own rule hides it on purpose. */
function show(ws: string, pageId: string): boolean {
  const row = db.prepare('SELECT access FROM pages WHERE id = ? AND workspace_id = ?').get(pageId, ws) as { access: string | null } | undefined
  if (!row) return false
  const rule = parseRule(row.access)
  if (rule?.everyone === 'none') return false
  if (rule?.everyone !== 'edit') db.prepare('UPDATE pages SET access = ? WHERE id = ?').run(storedRule({ ...(rule ?? {}), everyone: 'view' }), pageId)
  return true
}

const changed = (ws: string) => { revalidateCollab(); publishWorld(ws, { k: 'refresh', area: 'access' }); publishWorld(ws, { k: 'refresh', area: 'discoveries' }) }

/**
 * Something of this page was shown to the players. Returns what happened: nothing (switched off, already known, a page they
 * read anyway), waiting for the GM, or shown.
 */
export function discover(ws: string, pageId: string | null | undefined, via: string): 'none' | 'pending' | 'shown' {
  if (!pageId) return 'none'
  const mode = discoverMode(ws)
  if (mode === 'off') return 'none'
  if (db.prepare('SELECT 1 FROM page_discoveries WHERE workspace_id = ? AND page_id = ?').get(ws, pageId)) return 'none'
  if (!db.prepare('SELECT 1 FROM pages WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pageId, ws)) return 'none'
  if (!hiddenFromPlayers(ws, pageId)) return 'none'
  const shown = mode === 'auto' && show(ws, pageId)
  db.prepare('INSERT INTO page_discoveries(workspace_id,page_id,at,session,via,state) VALUES(?,?,?,?,?,?)').run(ws, pageId, now(), sessionNow(ws), via.slice(0, 80), shown ? 'shown' : 'pending')
  changed(ws)
  return shown ? 'shown' : 'pending'
}

/** The GM's answer for a page found at the table: show it to the players, or keep it hidden. */
export function decide(ws: string, pageId: string, reveal: boolean): boolean {
  const row = db.prepare('SELECT state FROM page_discoveries WHERE workspace_id = ? AND page_id = ?').get(ws, pageId) as { state: string } | undefined
  if (!row) return false
  if (reveal) {
    // the GM chose: a page hidden on purpose is shown too
    const r = db.prepare('SELECT access FROM pages WHERE id = ?').get(pageId) as { access: string | null } | undefined
    const rule = parseRule(r?.access)
    db.prepare('UPDATE pages SET access = ? WHERE id = ?').run(storedRule({ ...(rule ?? {}), everyone: rule?.everyone === 'edit' ? 'edit' : 'view' }), pageId)
  }
  db.prepare('UPDATE page_discoveries SET state = ? WHERE workspace_id = ? AND page_id = ?').run(reveal ? 'shown' : 'kept', ws, pageId)
  changed(ws)
  return true
}

export interface Discovery { pageId: string; title: string; at: number; session: number | null; via: string; state: 'pending' | 'shown' | 'kept' }
export function discoveriesOf(ws: string): Discovery[] {
  return (db.prepare(
    `SELECT d.page_id, p.title, d.at, d.session, d.via, d.state FROM page_discoveries d JOIN pages p ON p.id = d.page_id
     WHERE d.workspace_id = ? AND p.deleted_at IS NULL ORDER BY d.at DESC LIMIT 500`,
  ).all(ws) as { page_id: string; title: string; at: number; session: number | null; via: string; state: Discovery['state'] }[])
    .map((r) => ({ pageId: r.page_id, title: r.title, at: r.at, session: r.session, via: r.via, state: r.state }))
}

/** When the players found a page they can read: for the line on top of it. */
export function foundAt(ws: string, pageId: string): { at: number; session: number | null } | null {
  const r = db.prepare("SELECT at, session FROM page_discoveries WHERE workspace_id = ? AND page_id = ? AND state = 'shown'").get(ws, pageId) as { at: number; session: number | null } | undefined
  return r ?? null
}
