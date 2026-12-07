import { get, set } from 'idb-keyval'
import type { Calendar } from './lib/calendar'
import type { PackData } from './lib/systems'
import type { DungeonPreset } from './tabletop/dungeon'
import type { AccessRule, Member, PartyMember, TableInfo, WorldRole, BuilderEntry, ClassSpell, HomebrewEntry, LibraryCollection, LibraryCollectionEntry, CommentItem, Macro, Encounter, EncounterBody, Invite, Person, LibraryEntry, LibraryIndex, LibraryStatus, SheetPdfStatus, BackupInfo, PluginInfo, Bootstrap, EventRow, FullPage, MapFull, MapItem, MapLayer, CopyPreview, CopyResult, GameSession, MapMeta, PageType, PageVersion, Relation, StatsResult, StatTemplateRow, Template, TodoItem, User, Workspace, WorldSettings, Answer, MyPrefs, WhatsNew } from './types'

/** what the search finds besides pages (map markers, handouts, sessions), each as this person may see it */
export interface BoardCard { id: string; kind: 'note' | 'page'; x: number; y: number; w?: number; text?: string; pageId?: string; color?: number }
export interface BoardLink { id: string; from: string; to: string; label?: string }
export interface BoardData { cards: BoardCard[]; links: BoardLink[] }
export interface Board { id: string; name: string; data: BoardData; createdAt: number; updatedAt: number }

export interface FoundThings {
  markers: { id: string; title: string; mapId: string; mapName: string; pageId: string | null }[]
  handouts: { id: string; title: string; text: string }[]
  sessions: { id: string; number: number; title: string; playedOn: string; pageId: string | null }[]
}
export interface StatTemplateBody { name: string; sections: any[]; look?: Record<string, any> }
export interface PageTypeBody { name: string; icon: string; tag: string; source: string; definition: Record<string, any> }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** Tells the server which tab a change came from, so it is not echoed back to the tab that made it. */
export const clientId = Math.random().toString(36).slice(2, 12)

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, {
      method,
      headers: { 'x-client-id': clientId, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive: method !== 'GET' && body !== undefined && JSON.stringify(body).length < 60_000,
    })
  } catch {
    throw new ApiError(0, 'Network unreachable')
  }
  const data = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, data?.error ?? data?.message ?? r.statusText)
  return data as T
}

const pageCache = new Map<string, FullPage>()

export const api = {
  me: () => req<User>('GET', '/api/auth/me'),
  login: (username: string, password: string) => req<User>('POST', '/api/auth/login', { username, password }),
  logout: () => req('POST', '/api/auth/logout', {}),
  workspaces: () => req<Workspace[]>('GET', '/api/workspaces'),
  createWorkspace: (name: string) => req<Workspace>('POST', '/api/workspaces', { name }),
  updateWorkspace: (id: string, b: { name?: string; settings?: Partial<WorldSettings> }) => req<{ ok: true; settings: WorldSettings }>('PATCH', `/api/workspaces/${id}`, b),
  deleteWorkspace: (id: string) => req('DELETE', `/api/workspaces/${id}`),
  bootstrap: (ws: string) => req<Bootstrap>('GET', `/api/workspaces/${ws}/bootstrap`),
  createPage: (ws: string, b: any) => req<any>('POST', `/api/workspaces/${ws}/pages`, b),
  /** Adds blocks at the end of a page (through its shared document when someone is writing in it). */
  appendToPage: (id: string, content: any[]) => req<{ ok: true }>('POST', `/api/pages/${id}/append`, { content }),
  myPrefs: (ws: string) => req<MyPrefs>('GET', `/api/workspaces/${ws}/me`),
  patchMe: (ws: string, b: { favourites?: string[]; seen?: true; answer?: { at: number; value: Answer | null } }) => req<MyPrefs>('PATCH', `/api/workspaces/${ws}/me`, b),
  nextAnswers: (ws: string) => req<{ userId: string; username: string; answers: Record<string, Answer> }[]>('GET', `/api/workspaces/${ws}/next-session/answers`),
  whatsNew: (ws: string) => req<WhatsNew>('GET', `/api/workspaces/${ws}/whats-new`),
  pageOrder: (ws: string, folderId: string | null, ids: string[], reset = false) => req<{ ok: true }>('PUT', `/api/workspaces/${ws}/page-order`, { folderId, ids, reset }),
  pageFields: (ws: string, ids: string[], keys: string[]) => req<Record<string, Record<string, string | null>>>('POST', `/api/workspaces/${ws}/page-fields`, { ids, keys }),
  renameTag: (ws: string, from: string, to: string) => req<{ pages: number; skipped: number }>('POST', `/api/workspaces/${ws}/tags/rename`, { from, to }),
  boards: (ws: string) => req<{ id: string; name: string; cards: number; updatedAt: number }[]>('GET', `/api/workspaces/${ws}/boards`),
  createBoard: (ws: string, name: string) => req<Board>('POST', `/api/workspaces/${ws}/boards`, { name }),
  board: (id: string) => req<Board>('GET', `/api/boards/${id}`),
  patchBoard: (id: string, b: { name?: string; data?: BoardData }) => req<Board>('PATCH', `/api/boards/${id}`, b),
  deleteBoard: (id: string) => req<{ ok: true }>('DELETE', `/api/boards/${id}`),
  find: (ws: string, q: string) => req<FoundThings>('GET', `/api/workspaces/${ws}/find?q=${encodeURIComponent(q)}`),
  patchPage: async (id: string, b: any) => {
    const r = await req<any>('PATCH', `/api/pages/${id}`, b)
    pageCache.delete(id)
    return r
  },
  deletePage: (id: string) => req('DELETE', `/api/pages/${id}`),
  restorePage: (id: string) => req('POST', `/api/pages/${id}/restore`, {}),
  purgePage: (id: string) => req('DELETE', `/api/pages/${id}/purge`),
  trash: (ws: string) => req<any[]>('GET', `/api/workspaces/${ws}/trash`),
  versions: (id: string) => req<PageVersion[]>('GET', `/api/pages/${id}/versions`),
  version: (vid: string) => req<{ content: any; title: string; authorName: string | null; meta: { icon: string | null; aliases: string[]; tags: string[] } | null }>('GET', `/api/versions/${vid}`),
  restoreVersion: async (vid: string, pageId: string) => {
    const r = await req<any>('POST', `/api/versions/${vid}/restore`, {})
    pageCache.delete(pageId)
    return r
  },
  createFolder: (ws: string, name: string, parentId: string | null) => req<any>('POST', `/api/workspaces/${ws}/folders`, { name, parentId }),
  patchFolder: (id: string, b: any) => req('PATCH', `/api/folders/${id}`, b),
  deleteFolder: (id: string) => req('DELETE', `/api/folders/${id}`),
  createZettel: (ws: string, body: string, tags: string[]) => req<any>('POST', `/api/workspaces/${ws}/zettels`, { body, tags }),
  patchZettel: (id: string, b: any) => req('PATCH', `/api/zettels/${id}`, b),
  deleteZettel: (id: string) => req('DELETE', `/api/zettels/${id}`),
  libraryStatus: () => req<LibraryStatus>('GET', '/api/library/status'),
  libraryRefresh: () => req<LibraryStatus>('POST', '/api/library/refresh'),
  libraryIndex: () => req<LibraryIndex>('GET', '/api/library/index'),
  libraryRepoint: (ws: string, libKey: string, pageId: string) => req<{ changed: number }>('POST', `/api/workspaces/${ws}/library-links/repoint`, { libKey, pageId }),
  libraryEntry: (key: string) => req<LibraryEntry>('GET', `/api/library/entries/${encodeURIComponent(key)}`),
  libraryCollections: () => req<LibraryCollection[]>('GET', '/api/library/collections'),
  libraryCollection: (id: string) => req<LibraryCollection & { entries: LibraryCollectionEntry[] }>('GET', `/api/library/collections/${encodeURIComponent(id)}`),
  createLibraryCollection: (body: { name: string; description?: string; author?: string; license?: string }) => req<LibraryCollection>('POST', '/api/library/collections', body),
  updateLibraryCollection: (id: string, body: { name?: string; description?: string; author?: string; license?: string }) => req<LibraryCollection>('PATCH', `/api/library/collections/${encodeURIComponent(id)}`, body),
  deleteLibraryCollection: (id: string) => req<{ ok: true }>('DELETE', `/api/library/collections/${encodeURIComponent(id)}`),
  putLibraryEntry: (collection: string, entry: HomebrewEntry, key?: string) => req<{ key: string }>('PUT', `/api/library/collections/${encodeURIComponent(collection)}/entries`, { entry, ...(key ? { key } : {}) }),
  deleteLibraryEntry: (key: string) => req<{ ok: true }>('DELETE', `/api/library/entries/${encodeURIComponent(key)}`),
  exportLibraryCollection: (id: string) => req<unknown>('GET', `/api/library/collections/${encodeURIComponent(id)}/export`),
  importLibrary: (file: unknown, replace = false) => req<{ collection: LibraryCollection; entries: number }>('POST', '/api/library/import', { file, replace }),
  libraryBuilder: () => req<BuilderEntry[]>('GET', '/api/library/builder'),
  librarySpells: (className: string) => req<ClassSpell[]>('GET', `/api/library/spells?class=${encodeURIComponent(className)}`),
  async libraryAsset(bytes: Blob): Promise<string> {
    const r = await fetch('/api/library/assets', { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-client-id': clientId }, body: bytes })
    const data = await r.json().catch(() => null)
    if (!r.ok) throw new ApiError(r.status, data?.error ?? r.statusText)
    return data.url as string
  },
  sheetPdfStatus: () => req<SheetPdfStatus>('GET', '/api/sheet-pdf/status'),
  deleteSheetPdf: () => req<SheetPdfStatus>('DELETE', '/api/sheet-pdf'),
  async uploadSheetPdf(bytes: Blob): Promise<SheetPdfStatus> {
    const r = await fetch('/api/sheet-pdf', { method: 'PUT', headers: { 'content-type': 'application/pdf', 'x-client-id': clientId }, body: bytes })
    const data = await r.json().catch(() => null)
    if (!r.ok) throw new ApiError(r.status, data?.error ?? r.statusText)
    return data as SheetPdfStatus
  },
  /** The blank sheet itself, for filling in. */
  async sheetPdf(): Promise<ArrayBuffer> {
    const r = await fetch('/api/sheet-pdf', { headers: { 'x-client-id': clientId } })
    if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => null))?.error ?? r.statusText)
    return r.arrayBuffer()
  },
  todos: (ws: string) => req<TodoItem[]>('GET', `/api/workspaces/${ws}/todos`),
  patchTodo: async (pageId: string, todoId: string, b: { done?: boolean; message?: string; due?: string | null; who?: string | null }) => {
    const r = await req('PATCH', `/api/pages/${pageId}/todos/${todoId}`, b)
    pageCache.delete(pageId)
    return r
  },
  deleteTodo: async (pageId: string, todoId: string) => {
    const r = await req('DELETE', `/api/pages/${pageId}/todos/${todoId}`)
    pageCache.delete(pageId)
    return r
  },
  people: (ws: string) => req<Person[]>('GET', `/api/workspaces/${ws}/people`),
  members: (ws: string) => req<Member[]>('GET', `/api/workspaces/${ws}/members`),
  setMemberRole: (ws: string, userId: string, role: WorldRole) => req('PUT', `/api/workspaces/${ws}/members/${userId}`, { role }),
  setPageAccess: (id: string, rule: AccessRule | null) => req('PUT', `/api/pages/${id}/access`, { rule }),
  setFolderAccess: (id: string, rule: AccessRule | null) => req('PUT', `/api/folders/${id}/access`, { rule }),
  /** GMs: what players may make, the defaults per role and each player's own settings */
  permissions: (ws: string) => req<any>('GET', `/api/workspaces/${ws}/permissions`),
  /** GMs: one role ('editor', 'viewer') or person; null puts a permission back to its default */
  setPermissions: (ws: string, subject: string, set: Record<string, boolean | null>) => req('PUT', `/api/workspaces/${ws}/permissions`, { subject, set }),
  /** GMs: pages found at the table, waiting to be shown or already decided */
  discoveries: (ws: string) => req<{ pageId: string; title: string; at: number; session: number | null; via: string; state: 'pending' | 'shown' | 'kept' }[]>('GET', `/api/workspaces/${ws}/discoveries`),
  decideDiscovery: (ws: string, pageId: string, reveal: boolean) => req('POST', `/api/workspaces/${ws}/discoveries/${pageId}`, { reveal }),
  setItemAccess: (id: string, rule: AccessRule | null) => req('PUT', `/api/items/${id}/access`, { rule }),
  setEventAccess: (id: string, rule: AccessRule | null) => req('PUT', `/api/events/${id}/access`, { rule }),
  comments: (ws: string) => req<CommentItem[]>('GET', `/api/workspaces/${ws}/comments`),
  patchComment: async (pageId: string, commentId: string, b: { done?: boolean; message?: string }) => {
    const r = await req('PATCH', `/api/pages/${pageId}/comments/${commentId}`, b)
    pageCache.delete(pageId)
    return r
  },
  deleteComment: async (pageId: string, commentId: string) => {
    const r = await req('DELETE', `/api/pages/${pageId}/comments/${commentId}`)
    pageCache.delete(pageId)
    return r
  },
  createTemplate: (ws: string, b: { name: string; description?: string; content?: any }) => req<Template>('POST', `/api/workspaces/${ws}/templates`, b),
  patchTemplate: (id: string, b: { name?: string; description?: string; content?: any }) => req<Template>('PATCH', `/api/templates/${id}`, b),
  deleteTemplate: (id: string) => req('DELETE', `/api/templates/${id}`),
  createPageType: (ws: string, b: PageTypeBody) => req<PageType>('POST', `/api/workspaces/${ws}/page-types`, b),
  patchPageType: (id: string, b: PageTypeBody) => req<PageType>('PATCH', `/api/page-types/${id}`, b),
  deletePageType: (id: string) => req('DELETE', `/api/page-types/${id}`),
  createStatTemplate: (ws: string, b: StatTemplateBody) => req<StatTemplateRow>('POST', `/api/workspaces/${ws}/stat-templates`, b),
  patchStatTemplate: (id: string, b: StatTemplateBody) => req<StatTemplateRow>('PATCH', `/api/stat-templates/${id}`, b),
  deleteStatTemplate: (id: string) => req('DELETE', `/api/stat-templates/${id}`),
  sessionRecap: (ws: string, table?: string | null) => req<{ lines: string[]; highlights?: string[]; day?: string | null }>('GET', `/api/workspaces/${ws}/recap${table ? `?table=${encodeURIComponent(table)}` : ''}`),
  tables: (ws: string) => req<TableInfo[]>('GET', `/api/workspaces/${ws}/tables`),
  party: (ws: string) => req<PartyMember[]>('GET', `/api/workspaces/${ws}/party`),
  pageHp: (id: string, damage: number) => req<{ current: number; max: number; temp: number }>('POST', `/api/pages/${id}/hp`, { damage }),
  createTable: (ws: string, name: string) => req<TableInfo>('POST', `/api/workspaces/${ws}/tables`, { name }),
  renameTable: (id: string, name?: string, sort?: number) => req('PATCH', `/api/tables/${id}`, { name, sort }),
  deleteTable: (id: string) => req('DELETE', `/api/tables/${id}`),
  listPacks: (ws: string) => req<{ id: string; name: string; version: string; author: string; description: string; base: string; active: boolean; content: { rollTables: number; decks: number; macros: number }; pack: PackData }[]>('GET', `/api/workspaces/${ws}/packs`),
  installPack: (ws: string, b: { pack: unknown; importContent: boolean; replace: boolean }) => req<{ id: string; name: string; imported: { rollTables: number; decks: number; macros: number } }>('POST', `/api/workspaces/${ws}/packs`, b),
  removePack: (ws: string, slug: string) => req('DELETE', `/api/workspaces/${ws}/packs/${slug}`),
  getMapDoc: (ws: string, scene: string) => req<{ doc: unknown }>('GET', `/api/workspaces/${ws}/scenes/${scene}/map-doc`),
  putMapDoc: (ws: string, scene: string, doc: unknown) => req('PUT', `/api/workspaces/${ws}/scenes/${scene}/map-doc`, { doc }),
  listMacros: (ws: string) => req<Macro[]>('GET', `/api/workspaces/${ws}/macros`),
  createMacro: (ws: string, b: { name: string; text: string; shared: boolean }) => req<Macro>('POST', `/api/workspaces/${ws}/macros`, b),
  patchMacro: (id: string, b: { name: string; text: string; shared: boolean }) => req<Macro>('PATCH', `/api/macros/${id}`, b),
  deleteMacro: (id: string) => req('DELETE', `/api/macros/${id}`),
  listEncounters: (ws: string) => req<Encounter[]>('GET', `/api/workspaces/${ws}/encounters`),
  createEncounter: (ws: string, b: EncounterBody) => req<Encounter>('POST', `/api/workspaces/${ws}/encounters`, b),
  patchEncounter: (id: string, b: EncounterBody) => req<Encounter>('PATCH', `/api/encounters/${id}`, b),
  deleteEncounter: (id: string) => req('DELETE', `/api/encounters/${id}`),
  listDungeonPresets: () => req<{ id: string; name: string; data: DungeonPreset }[]>('GET', '/api/dungeon-presets'),
  saveDungeonPreset: (name: string, data: DungeonPreset) => req<{ id: string; name: string; data: DungeonPreset }>('POST', '/api/dungeon-presets', { name, data }),
  deleteDungeonPreset: (id: string) => req('DELETE', `/api/dungeon-presets/${id}`),
  listInvites: (ws: string) => req<Invite[]>('GET', `/api/workspaces/${ws}/invites`),
  createInvite: (ws: string, b: { role: 'editor' | 'viewer'; days: number | null; maxUses: number | null; label?: string }) => req<{ id: string; token: string; path: string }>('POST', `/api/workspaces/${ws}/invites`, b),
  revokeInvite: (id: string) => req('DELETE', `/api/invites/${id}`),
  users: () => req<any[]>('GET', '/api/users'),
  createUser: (b: any) => req('POST', '/api/users', b),
  changePassword: (current: string, next: string) => req('POST', '/api/auth/password', { current, next }),
  setUserPassword: (id: string, password: string) => req('POST', `/api/users/${id}/password`, { password }),
  deleteUser: (id: string) => req('DELETE', `/api/users/${id}`),
  maps: (ws: string) => req<MapMeta[]>('GET', `/api/workspaces/${ws}/maps`),
  map: (id: string) => req<MapFull>('GET', `/api/maps/${id}`),
  patchMap: (id: string, b: any) => req('PATCH', `/api/maps/${id}`, b),
  deleteMap: (id: string) => req('DELETE', `/api/maps/${id}`),
  createLayer: (mapId: string, name: string) => req<MapLayer>('POST', `/api/maps/${mapId}/layers`, { name }),
  patchLayer: (id: string, b: any) => req('PATCH', `/api/layers/${id}`, b),
  deleteLayer: (id: string) => req('DELETE', `/api/layers/${id}`),
  createItem: (mapId: string, b: any) => req<MapItem>('POST', `/api/maps/${mapId}/items`, b),
  patchItem: (id: string, b: any) => req<MapItem>('PATCH', `/api/items/${id}`, b),
  deleteItem: (id: string) => req('DELETE', `/api/items/${id}`),
  rollTables: (ws: string) => req<{ id: string; name: string; secret: boolean }[]>('GET', `/api/workspaces/${ws}/rolltables`),
  travel: (mapId: string, b: { item: string; to: [number, number]; pace: string }) => req<{
    item: MapItem; meters: number; hours: number; took: string; pace: string; clock: { t: number; hour: number } | null
    encounters: { day: number; region: string; table: string; text: string; encounter: { id: string; name: string } | null }[]
  }>('POST', `/api/maps/${mapId}/travel`, b),
  pagePins: (id: string) => req<{ id: string; mapId: string; mapName: string; kind: string }[]>('GET', `/api/pages/${id}/pins`),
  calendar: (ws: string) => req<{ custom: boolean; calendar: Calendar }>('GET', `/api/workspaces/${ws}/calendar`),
  saveCalendar: (ws: string, c: Calendar) => req('PUT', `/api/workspaces/${ws}/calendar`, c),
  events: (ws: string) => req<EventRow[]>('GET', `/api/workspaces/${ws}/events`),
  createEvent: (ws: string, b: any) => req<EventRow>('POST', `/api/workspaces/${ws}/events`, b),
  patchEvent: (id: string, b: any) => req<EventRow>('PATCH', `/api/events/${id}`, b),
  copyPreview: (pageIds: string[], targetWorkspaceId: string) => req<CopyPreview>('POST', '/api/copy/preview', { pageIds, targetWorkspaceId }),
  copyPages: (pageIds: string[], targetWorkspaceId: string) => req<CopyResult>('POST', '/api/copy', { pageIds, targetWorkspaceId }),
  shareStatus: (pageId: string) => req<{ token: string | null }>('GET', `/api/pages/${pageId}/share`),
  share: (pageId: string) => req<{ token: string }>('POST', `/api/pages/${pageId}/share`),
  unshare: (pageId: string) => req('DELETE', `/api/pages/${pageId}/share`),
  shares: (ws: string) => req<{ token: string; pageId: string; title: string; createdAt: number }[]>('GET', `/api/workspaces/${ws}/shares`),
  sessions: (ws: string) => req<GameSession[]>('GET', `/api/workspaces/${ws}/sessions`),
  createSession: (ws: string, b: any) => req<GameSession>('POST', `/api/workspaces/${ws}/sessions`, b),
  patchSession: (id: string, b: any) => req<GameSession>('PATCH', `/api/sessions/${id}`, b),
  deleteSession: (id: string) => req('DELETE', `/api/sessions/${id}`),
  stats: (ws: string, from?: string, to?: string) => {
    const q = new URLSearchParams()
    if (from) q.set('from', from)
    if (to) q.set('to', to)
    return req<StatsResult>('GET', `/api/workspaces/${ws}/stats${q.size ? `?${q}` : ''}`)
  },
  relations: (ws: string) => req<Relation[]>('GET', `/api/workspaces/${ws}/relations`),
  createRelation: (ws: string, b: any) => req<Relation>('POST', `/api/workspaces/${ws}/relations`, b),
  patchRelation: (id: string, b: any) => req<Relation>('PATCH', `/api/relations/${id}`, b),
  deleteRelation: (id: string) => req('DELETE', `/api/relations/${id}`),
  deleteEvent: (id: string) => req('DELETE', `/api/events/${id}`),
  async uploadMap(ws: string, file: File, name: string, parentMapId: string | null): Promise<MapMeta> {
    const fd = new FormData()
    fd.append('name', name)
    if (parentMapId) fd.append('parentMapId', parentMapId)
    fd.append('file', file)
    let r: Response
    try { r = await fetch(`/api/workspaces/${ws}/maps`, { method: 'POST', body: fd }) } catch { throw new ApiError(0, 'Network unreachable') }
    const data = await r.json().catch(() => null)
    if (!r.ok) throw new ApiError(r.status, data?.error ?? r.statusText)
    return data
  },
  backups: () => req<string[]>('GET', '/api/backups'),
  backupInfo: () => req<BackupInfo[]>('GET', '/api/backups/info'),
  restoreBackup: (name: string) => req<{ ok: boolean; safety: string }>('POST', `/api/backups/${encodeURIComponent(name)}/restore`, {}),
  deleteBackup: (name: string) => req('DELETE', `/api/backups/${encodeURIComponent(name)}`),
  runBackup: () => req<{ name: string }>('POST', '/api/backups', {}),
  plugins: () => req<PluginInfo[]>('GET', '/api/plugins'),
  patchPlugin: (id: string, body: { enabled?: boolean; config?: Record<string, string | number | boolean> }) => req<PluginInfo>('PATCH', `/api/plugins/${id}`, body),
  pluginAction: (id: string, route: string) => req<{ message?: string }>('POST', `/api/plugins/${id}${route}`, {}),

  /** Full page content, cached in memory and IndexedDB so previously opened pages still open offline. */
  async getPage(id: string, fresh = false): Promise<FullPage> {
    if (!fresh && pageCache.has(id)) return pageCache.get(id)!
    try {
      const p = await req<FullPage>('GET', `/api/pages/${id}`)
      pageCache.set(id, p)
      set(`page:${id}`, p).catch(() => {})
      return p
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        const cached = await get<FullPage>(`page:${id}`)
        if (cached) { pageCache.set(id, cached); return cached }
      }
      throw e
    }
  },
  invalidate(id: string) { pageCache.delete(id) },
}
