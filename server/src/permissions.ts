import { db } from './db.js'
import type { MemberRole } from './pageAccess.js'

/**
 * What a member who is not a GM may make and change in a world, thing by thing. Each permission has a default for players who
 * write (editors) and players who keep their own character and notes (viewers); a GM can change those defaults for the world and
 * set any permission for a single person (table `world_permissions`, subject 'editor', 'viewer' or a user id). GMs may do everything.
 *
 * Which pages someone sees and changes stays with the access rules on pages and folders (pageAccess.ts); these permissions are about
 * making things. The routes they guard are listed here, so the central hook in access.ts checks them before any route runs.
 */
export interface Permission {
  id: string
  group: 'Pages' | 'World' | 'Toolkit' | 'Table'
  label: string
  /** a line on what it covers, for the permissions page */
  hint: string
  defaults: { editor: boolean; viewer: boolean }
  /** write routes it guards: method and path; checked in access.ts. Making pages is checked in the route (it depends on the body). */
  routes: [string, RegExp][]
}

const W = String.raw`[^/]+`
const any = (re: string): [string, RegExp][] => ['POST', 'PATCH', 'PUT', 'DELETE'].map((m) => [m, new RegExp(`^${re}$`)])

export const PERMISSIONS: Permission[] = [
  { id: 'pages', group: 'Pages', label: 'Make pages', hint: 'Notes and other pages. A player who can not write where the page goes gets a page of their own that only they and the GMs see.', defaults: { editor: true, viewer: true }, routes: [] },
  { id: 'characters', group: 'Pages', label: 'Make a character', hint: 'A character page they play themselves.', defaults: { editor: true, viewer: true }, routes: [] },
  { id: 'folders', group: 'Pages', label: 'Make and change folders', hint: 'Add, rename and delete folders.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/folders$`)], ['PATCH', new RegExp(`^/api/folders/${W}$`)], ['DELETE', new RegExp(`^/api/folders/${W}$`)]] },
  { id: 'quicknotes', group: 'Pages', label: 'Keep quick notes', hint: 'Quick notes are always their own; nobody else sees them.', defaults: { editor: true, viewer: true }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/zettels$`)], ...any(String.raw`/api/zettels/${W}`)] },
  { id: 'uploads', group: 'Pages', label: 'Upload pictures', hint: 'Pictures for pages they may change, such as a character portrait.', defaults: { editor: true, viewer: true }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/(?:uploads|images)$`)]] },
  { id: 'share', group: 'Pages', label: 'Share pages with a public link', hint: 'A read-only link anyone on the internet can open.', defaults: { editor: true, viewer: false }, routes: any(String.raw`/api/pages/${W}/share`) },
  { id: 'events', group: 'World', label: 'Add and change timeline events', hint: 'Events on the timeline, and moving or deleting them.', defaults: { editor: false, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/events$`)], ['PATCH', new RegExp(`^/api/events/${W}$`)], ['DELETE', new RegExp(`^/api/events/${W}$`)]] },
  { id: 'calendar', group: 'World', label: 'Change the calendar', hint: 'The months, weekdays and the date the timeline starts from.', defaults: { editor: false, viewer: false }, routes: [['PUT', new RegExp(`^/api/workspaces/${W}/calendar$`)]] },
  { id: 'maps', group: 'World', label: 'Add and change world maps', hint: 'New maps, their layers, names and pictures.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/maps$`)], ...any(String.raw`/api/maps/${W}`), ['POST', new RegExp(`^/api/maps/${W}/layers$`)], ...any(String.raw`/api/layers/${W}`)] },
  { id: 'markers', group: 'World', label: 'Place map markers', hint: 'Markers, paths and areas on world maps.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/maps/${W}/items$`)], ['PATCH', new RegExp(`^/api/items/${W}$`)], ['DELETE', new RegExp(`^/api/items/${W}$`)]] },
  { id: 'relations', group: 'World', label: 'Add and change relations', hint: 'Who is related to whom: allies, rivals, family.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/relations$`)], ...any(String.raw`/api/relations/${W}`)] },
  { id: 'boards', group: 'World', label: 'Make and change boards', hint: 'Boards of cards and strings, for a mystery or a web of factions.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/boards$`)], ...any(String.raw`/api/boards/${W}`)] },
  { id: 'sessions', group: 'World', label: 'Write session logs', hint: 'The list of game sessions and what happened in each.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/sessions$`)], ...any(String.raw`/api/sessions/${W}`)] },
  { id: 'templates', group: 'Toolkit', label: 'Make templates', hint: 'Page templates anyone in the world can use with /name.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/templates$`)], ...any(String.raw`/api/templates/${W}`)] },
  { id: 'pagetypes', group: 'Toolkit', label: 'Make special page types', hint: 'Kinds of pages with their own fields, like a faction or a ship.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/page-types$`)], ...any(String.raw`/api/page-types/${W}`)] },
  { id: 'statforms', group: 'Toolkit', label: 'Make stat block forms', hint: 'Forms for stat blocks of other game systems.', defaults: { editor: true, viewer: false }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/stat-templates$`)], ...any(String.raw`/api/stat-templates/${W}`)] },
  { id: 'macros', group: 'Table', label: 'Keep dice macros', hint: 'Their own saved rolls at the table.', defaults: { editor: true, viewer: true }, routes: [['POST', new RegExp(`^/api/workspaces/${W}/macros$`)], ...any(String.raw`/api/macros/${W}`)] },
]

export type PermissionId = string
export type PermissionSet = Record<PermissionId, boolean>
const byId = new Map(PERMISSIONS.map((p) => [p.id, p]))
export const isPermission = (id: string) => byId.has(id)
export const permissionLabel = (id: string) => byId.get(id)?.label ?? id

/** The permission a write route needs, if any. */
export function permissionOfRoute(method: string, path: string): Permission | undefined {
  return PERMISSIONS.find((p) => p.routes.some(([m, re]) => m === method && re.test(path)))
}

function stored(ws: string, subject: string): PermissionSet {
  const row = db.prepare('SELECT perms FROM world_permissions WHERE workspace_id = ? AND subject = ?').get(ws, subject) as { perms: string } | undefined
  try { return row ? (JSON.parse(row.perms) as PermissionSet) : {} } catch { return {} }
}

/** The defaults for a role in this world: the built-in ones, changed where the GM changed them. */
export function roleDefaults(ws: string, role: 'editor' | 'viewer'): PermissionSet {
  const saved = stored(ws, role)
  return Object.fromEntries(PERMISSIONS.map((p) => [p.id, typeof saved[p.id] === 'boolean' ? saved[p.id] : p.defaults[role]]))
}

/** What the GM set for one person, permission by permission (missing: they follow their role). */
export const personOverrides = (ws: string, userId: string): PermissionSet => stored(ws, userId)

/** Everything this person may do in the world. */
export function permissionsOf(ws: string, userId: string, role: MemberRole): PermissionSet {
  if (role === 'gm') return Object.fromEntries(PERMISSIONS.map((p) => [p.id, true]))
  const base = roleDefaults(ws, role)
  const own = personOverrides(ws, userId)
  return Object.fromEntries(PERMISSIONS.map((p) => [p.id, typeof own[p.id] === 'boolean' ? own[p.id] : base[p.id]]))
}

export function may(ws: string, userId: string, role: MemberRole, id: PermissionId): boolean {
  if (role === 'gm') return true
  const own = personOverrides(ws, userId)[id]
  if (typeof own === 'boolean') return own
  return roleDefaults(ws, role)[id] ?? false
}

/** Saves the set for a role or a person; only known permissions are kept, and null removes one (back to the default). */
export function savePermissions(ws: string, subject: string, patch: Record<string, boolean | null>) {
  const next = { ...stored(ws, subject) }
  for (const [k, v] of Object.entries(patch)) {
    if (!isPermission(k)) continue
    if (v === null) delete next[k]; else next[k] = v
  }
  if (!Object.keys(next).length) db.prepare('DELETE FROM world_permissions WHERE workspace_id = ? AND subject = ?').run(ws, subject)
  else db.prepare(`INSERT INTO world_permissions(workspace_id, subject, perms) VALUES(?,?,?)
    ON CONFLICT(workspace_id, subject) DO UPDATE SET perms = excluded.perms`).run(ws, subject, JSON.stringify(next))
}
