import { create } from 'zustand'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { api, ApiError } from './api'
import { resolveTypes, startingDoc } from './lib/pageTypes'
import { askText } from './lib/dialog'
import type { Bootstrap, WorldSettings, Folder, LinkRow, PageMeta, PageType, StatTemplateRow, Template, User, Workspace, Zettel } from './types'
import { findPageByName } from './lib/data'
import { loadBindings, saveBindings, type Action } from './lib/keys'

export type View =
  | { type: 'home' }
  | { type: 'page'; id: string; anchor?: string }
  | { type: 'graph' }
  | { type: 'zettels' }
  | { type: 'tag'; tag: string }
  | { type: 'trash' }
  | { type: 'maps' }
  | { type: 'tabletop' }
  | { type: 'map'; id: string; item?: string; place?: string }
  | { type: 'timeline' }
  | { type: 'relations' }
  | { type: 'sessions' }
  | { type: 'party' }
  | { type: 'permissions' }
  | { type: 'todos' }
  | { type: 'quests' }
  | { type: 'generators' }
  | { type: 'boards' }
  | { type: 'board'; id: string }
  | { type: 'comments' }
  | { type: 'library'; key?: string }
  | { type: 'templates' }
  | { type: 'template'; id: string }
  | { type: 'pagetypes' }
  | { type: 'pagetype'; id: string }
  | { type: 'stattemplates' }
  | { type: 'stattemplate'; id: string }
  | { type: 'settings'; section?: string }
  | { type: 'manual' }

export interface OnlinePerson { id: string; username: string }

export interface Tab { id: string; history: View[]; index: number }

const tid = () => Math.random().toString(36).slice(2, 9)
const viewKey = (v: View) => JSON.stringify(v)

interface State {
  /** The signed-in account with its real role. `user` is the same account as it behaves in the open world: a viewer there is read-only everywhere in the app. */
  account: User | null
  user: User | null
  online: OnlinePerson[]
  authChecked: boolean
  workspaces: Workspace[]
  wsId: string | null
  data: Bootstrap
  loaded: boolean
  offline: boolean

  tabs: Tab[]
  activeTab: string
  splitTab: string | null

  sidebarOpen: boolean
  zen: boolean
  searchOpen: boolean
  searchInitial: string
  captureOpen: boolean
  /** the quick note to the session page (Alt+S) */
  sessionNoteOpen: boolean
  libraryOpen: boolean
  copyPages: string[] | null
  /** the import dialog is open */
  importOpen: boolean
  bindings: Record<Action, string[]>

  init: () => Promise<void>
  login: (u: string, p: string) => Promise<void>
  logout: () => Promise<void>
  selectWorkspace: (id: string) => Promise<void>
  refreshWorlds: () => Promise<void>
  createWorkspace: (name: string) => Promise<void>
  deleteWorkspace: (id: string) => Promise<void>
  setWorldSettings: (id: string, patch: Partial<WorldSettings>) => Promise<void>
  ensureWorkspace: () => Promise<string | null>
  refresh: () => Promise<void>

  navigate: (v: View, opts?: { newTab?: boolean; split?: boolean }) => void
  back: () => void
  forward: () => void
  closeTab: (id: string) => void
  setActiveTab: (id: string) => void
  setSplit: (id: string | null) => void

  patchPageMeta: (id: string, patch: Partial<PageMeta>) => void
  setLinksFor: (sourceId: string, links: LinkRow[]) => void
  createPage: (opts?: { title?: string; folderId?: string | null; content?: any; props?: any; tags?: string[]; type?: string; sourceZettelId?: string; open?: boolean; imported?: boolean }) => Promise<PageMeta | null>
  /** A copy of a page (as this person reads it) next to it, called "… (copy)", opened. */
  duplicatePage: (id: string) => Promise<PageMeta | null>
  createPageFromName: (name: string) => Promise<PageMeta | null>
  deletePage: (id: string) => Promise<void>
  addFolder: (name: string, parentId: string | null) => Promise<void>
  upsertFolder: (f: Folder) => void
  addZettel: (body: string, tags: string[]) => Promise<void>
  updateZettelLocal: (id: string, patch: Partial<Zettel>) => void
  removeZettelLocal: (id: string) => void
  upsertTemplate: (t: Template) => void
  removeTemplateLocal: (id: string) => void
  upsertPageType: (t: PageType) => void
  removePageTypeLocal: (id: string) => void
  upsertStatTemplate: (t: StatTemplateRow) => void
  removeStatTemplateLocal: (id: string) => void

  setUi: (p: Partial<Pick<State, 'sidebarOpen' | 'zen' | 'searchOpen' | 'searchInitial' | 'captureOpen' | 'sessionNoteOpen' | 'libraryOpen' | 'copyPages' | 'importOpen'>>) => void
  setBindings: (b: Record<Action, string[]>) => void
}

const roleIn = (account: User | null, world: Workspace | undefined): User | null =>
  account && world?.role === 'viewer' && account.role !== 'viewer' ? { ...account, role: 'viewer' } : account

const emptyData: Bootstrap = { pages: [], folders: [], links: [], zettels: [], templates: [], pageTypes: [], statTemplates: [] }
const initialTab = (): Tab => ({ id: tid(), history: [{ type: 'home' }], index: 0 })
const firstTab = initialTab()
const resolveActive = (s: Pick<State, 'tabs' | 'activeTab'>) => s.tabs.find((t) => t.id === s.activeTab) ?? s.tabs[0]

export const useStore = create<State>((set, get) => ({
  account: null, user: null, online: [], authChecked: false, workspaces: [], wsId: null, data: emptyData, loaded: false, offline: false,
  tabs: [firstTab], activeTab: firstTab.id, splitTab: null,
  sidebarOpen: window.innerWidth > 900, zen: false, searchOpen: false, searchInitial: '', captureOpen: false, sessionNoteOpen: false, libraryOpen: false, copyPages: null, importOpen: false,
  bindings: loadBindings(),

  async init() {
    try {
      const user = await api.me()
      set({ user, account: user, authChecked: true })
      const workspaces = await api.workspaces()
      set({ workspaces })
      if (workspaces.length) {
        const last = localStorage.getItem('workspace')
        await get().selectWorkspace(workspaces.find((w) => w.id === last)?.id ?? workspaces[0].id)
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        // offline start: reuse the last known session + data
        const cached = await idbGet<{ user: User; workspaces: Workspace[] }>('session')
        if (cached) {
          set({ user: cached.user, account: cached.user, workspaces: cached.workspaces, authChecked: true, offline: true })
          const last = localStorage.getItem('workspace')
          if (last) await get().selectWorkspace(last)
          return
        }
      }
      set({ authChecked: true })
    }
  },

  async login(username, password) {
    const user = await api.login(username, password)
    set({ user })
    await get().init()
  },

  async logout() {
    await api.logout().catch(() => {})
    await idbSet('session', null)
    set({ user: null, account: null, online: [], wsId: null, data: emptyData, loaded: false, workspaces: [] })
  },

  async selectWorkspace(id) {
    localStorage.setItem('workspace', id)
    set((s) => ({ user: roleIn(s.account, s.workspaces.find((w) => w.id === id)), online: [] }))
    const cacheKey = `bootstrap:${id}`
    const cached = await idbGet<Bootstrap>(cacheKey)
    const saved = (() => { try { return JSON.parse(localStorage.getItem(`tabs:${id}`) ?? 'null') } catch { return null } })()
    const tabs: Tab[] = saved?.tabs?.length ? saved.tabs : [initialTab()]
    set({
      wsId: id, tabs, activeTab: saved?.active && tabs.some((t) => t.id === saved.active) ? saved.active : tabs[0].id,
      splitTab: null, data: cached ?? emptyData, loaded: !!cached,
    })
    try {
      const data = await api.bootstrap(id)
      set({ data, loaded: true, offline: false })
      idbSet(cacheKey, data).catch(() => {})
      const { user, workspaces } = get()
      idbSet('session', { user, workspaces }).catch(() => {})
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) set({ offline: true })
      else throw e
    }
  },

  /** The list of worlds changed on the server (an admin changed who can open what): follow it. */
  async refreshWorlds() {
    const workspaces = await api.workspaces()
    set({ workspaces })
    const { wsId, account } = get()
    if (wsId && workspaces.some((w) => w.id === wsId)) { set({ user: roleIn(account, workspaces.find((w) => w.id === wsId)) }); return }
    if (workspaces.length) return get().selectWorkspace(workspaces[0].id)
    localStorage.removeItem('workspace')
    set({ wsId: null, data: emptyData, loaded: false })
  },

  /** Everything lives inside a world; with none yet, offer to create one instead of calling /api/workspaces/null/... */
  async ensureWorkspace() {
    const { wsId, workspaces } = get()
    if (wsId && workspaces.some((w) => w.id === wsId)) return wsId
    const name = (await askText('Create your first world', { label: 'World name', okLabel: 'Create' }))?.trim()
    if (!name) return null
    await get().createWorkspace(name)
    return get().wsId
  },

  async createWorkspace(name) {
    const ws = await api.createWorkspace(name)
    set((s) => ({ workspaces: [...s.workspaces, ws] }))
    await get().selectWorkspace(ws.id)
  },

  async deleteWorkspace(id) {
    await api.deleteWorkspace(id)
    const workspaces = get().workspaces.filter((w) => w.id !== id)
    idbDel(`bootstrap:${id}`).catch(() => {})
    try { localStorage.removeItem(`tabs:${id}`) } catch { /* private mode */ }
    set({ workspaces })
    if (get().wsId !== id) return
    if (workspaces.length) await get().selectWorkspace(workspaces[0].id)
    else {
      localStorage.removeItem('workspace')
      set({ wsId: null, data: emptyData, loaded: false, tabs: [initialTab()] })
      set((s) => ({ activeTab: s.tabs[0].id, splitTab: null }))
    }
  },

  async setWorldSettings(id, patch) {
    const res = await api.updateWorkspace(id, { settings: patch })
    set((s) => ({ workspaces: s.workspaces.map((w) => (w.id === id ? { ...w, settings: res.settings } : w)) }))
  },

  async refresh() {
    const id = get().wsId
    if (!id) return
    try {
      const data = await api.bootstrap(id)
      set({ data, offline: false })
      idbSet(`bootstrap:${id}`, data).catch(() => {})
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) set({ offline: true })
    }
  },

  navigate(v, opts = {}) {
    set((s) => {
      const active = resolveActive(s).id
      if (opts.newTab || opts.split) {
        const t: Tab = { id: tid(), history: [v], index: 0 }
        return { tabs: [...s.tabs, t], activeTab: t.id, splitTab: opts.split ? t.id : s.splitTab }
      }
      const target = s.tabs.find((t) => t.id === active) ?? s.tabs[0]
      const cur = target.history[target.index]
      if (cur && viewKey(cur) === viewKey(v)) return {}
      const history = [...target.history.slice(0, target.index + 1), v].slice(-100)
      return { tabs: s.tabs.map((t) => (t.id === target.id ? { ...t, history, index: history.length - 1 } : t)), activeTab: target.id }
    })
  },

  back() {
    set((s) => { const a = resolveActive(s).id; return { activeTab: a, tabs: s.tabs.map((t) => (t.id === a && t.index > 0 ? { ...t, index: t.index - 1 } : t)) } })
  },
  forward() {
    set((s) => { const a = resolveActive(s).id; return { activeTab: a, tabs: s.tabs.map((t) => (t.id === a && t.index < t.history.length - 1 ? { ...t, index: t.index + 1 } : t)) } })
  },
  closeTab(id) {
    set((s) => {
      if (s.tabs.length === 1) { const t = initialTab(); return { tabs: [t], activeTab: t.id, splitTab: null } }
      const i = s.tabs.findIndex((t) => t.id === id)
      const tabs = s.tabs.filter((t) => t.id !== id)
      const activeTab = s.activeTab === id ? tabs[Math.max(0, i - 1)].id : s.activeTab
      return { tabs, activeTab, splitTab: s.splitTab === id ? null : s.splitTab }
    })
  },
  setActiveTab: (id) => set({ activeTab: id }),
  setSplit: (id) => set({ splitTab: id }),

  patchPageMeta(id, patch) {
    set((s) => ({ data: { ...s.data, pages: s.data.pages.map((p) => (p.id === id ? { ...p, ...patch } : p)) } }))
  },
  setLinksFor(sourceId, links) {
    set((s) => ({ data: { ...s.data, links: [...s.data.links.filter((l) => l.sourceId !== sourceId), ...links] } }))
  },

  async createPage(opts = {}) {
    const ws = await get().ensureWorkspace()
    if (!ws) return null
    const type = opts.type ? resolveTypes(get().data.pageTypes).find((t) => t.id === opts.type) : undefined
    const tags = [...new Set([...(opts.tags ?? []), ...(type?.tag ? [type.tag] : [])])]
    const created = await api.createPage(ws, {
      title: opts.title ?? '', folderId: opts.folderId ?? null, content: type ? startingDoc(type, opts.content) : opts.content,
      props: type ? { ...opts.props, type: type.id } : opts.props,
      tags: tags.length ? tags : undefined, sourceZettelId: opts.sourceZettelId, ...(opts.imported ? { imported: true } : {}),
    })
    const meta: PageMeta = {
      id: created.id, folderId: created.folderId, title: created.title, icon: created.icon, aliases: created.aliases ?? [],
      tags: created.tags ?? [], outline: [], text: '', hasStats: false, portrait: null, type: type?.id ?? null,
      wordCount: 0, createdAt: created.createdAt, updatedAt: created.updatedAt,
    }
    await get().refresh()
    if (opts.open !== false) get().navigate({ type: 'page', id: meta.id })
    return meta
  },

  async duplicatePage(id) {
    const p = await api.getPage(id, true)
    // who plays a character stays with the original; a copy is a new page with nothing to fill in
    const { players: _players, ...props } = p.props ?? {}
    return get().createPage({ title: `${p.title || 'Untitled'} (copy)`, folderId: p.folderId, content: p.content, props, tags: p.tags, imported: true })
  },

  async createPageFromName(name) {
    const existing = findPageByName(get().data.pages, name)
    if (existing) return existing
    return get().createPage({ title: name.trim(), open: false })
  },

  async deletePage(id) {
    await api.deletePage(id)
    api.invalidate(id)
    set((s) => ({
      tabs: s.tabs.map((t) => {
        const history = t.history.filter((v) => !(v.type === 'page' && v.id === id))
        const h = history.length ? history : [{ type: 'home' } as View]
        return { ...t, history: h, index: Math.min(t.index, h.length - 1) }
      }),
    }))
    await get().refresh()
  },

  async addFolder(name, parentId) {
    const ws = await get().ensureWorkspace()
    if (!ws) return
    const f = await api.createFolder(ws, name, parentId)
    set((s) => ({ data: { ...s.data, folders: [...s.data.folders, f] } }))
  },
  upsertFolder(f) {
    set((s) => ({ data: { ...s.data, folders: s.data.folders.some((x) => x.id === f.id) ? s.data.folders.map((x) => (x.id === f.id ? f : x)) : [...s.data.folders, f] } }))
  },

  async addZettel(body, tags) {
    const ws = await get().ensureWorkspace()
    if (!ws) return
    const z = await api.createZettel(ws, body, tags)
    set((s) => ({ data: { ...s.data, zettels: [z, ...s.data.zettels] } }))
  },
  updateZettelLocal(id, patch) {
    set((s) => ({ data: { ...s.data, zettels: s.data.zettels.map((z) => (z.id === id ? { ...z, ...patch } : z)) } }))
  },
  removeZettelLocal(id) {
    set((s) => ({ data: { ...s.data, zettels: s.data.zettels.filter((z) => z.id !== id) } }))
  },

  upsertTemplate(t) {
    set((s) => {
      const list = s.data.templates ?? []
      const next = list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]
      return { data: { ...s.data, templates: next.sort((a, b) => a.name.localeCompare(b.name)) } }
    })
  },
  removeTemplateLocal(id) {
    set((s) => ({ data: { ...s.data, templates: (s.data.templates ?? []).filter((t) => t.id !== id) } }))
  },

  upsertPageType(t) {
    set((s) => {
      const list = s.data.pageTypes ?? []
      const next = list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]
      return { data: { ...s.data, pageTypes: next.sort((a, b) => a.name.localeCompare(b.name)) } }
    })
  },
  upsertStatTemplate(t) {
    set((s) => {
      const list = s.data.statTemplates ?? []
      const next = list.some((x) => x.id === t.id) ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]
      return { data: { ...s.data, statTemplates: next.sort((a, b) => a.name.localeCompare(b.name)) } }
    })
  },
  removeStatTemplateLocal(id) {
    set((s) => ({ data: { ...s.data, statTemplates: (s.data.statTemplates ?? []).filter((t) => t.id !== id) } }))
  },
  removePageTypeLocal(id) {
    set((s) => ({ data: { ...s.data, pageTypes: (s.data.pageTypes ?? []).filter((t) => t.id !== id), pages: s.data.pages.map((p) => (p.type === id ? { ...p, type: null } : p)) } }))
  },

  setUi: (p) => set(p),
  setBindings(b) { saveBindings(b); set({ bindings: b }) },
}))

// Persist tab layout per workspace.
let saveTimer: number | undefined
useStore.subscribe((s, prev) => {
  if (!s.wsId || (s.tabs === prev.tabs && s.activeTab === prev.activeTab)) return
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    localStorage.setItem(`tabs:${s.wsId}`, JSON.stringify({ tabs: s.tabs, active: s.activeTab }))
  }, 300)
})

export const currentView = (t: Tab | undefined): View => (t ? t.history[t.index] : { type: 'home' })

