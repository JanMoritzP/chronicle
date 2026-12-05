import { create } from 'zustand'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { api } from '../api'
import type { Answer, MyPrefs, WhatsNew } from '../types'

/** What this person keeps for themselves in the open world: favourite pages, when they last looked, answers about the next session. */
interface PrefsState {
  wsId: string | null
  prefs: MyPrefs | null
  /** pages someone else changed since this person's last visit */
  news: WhatsNew | null
  load: (wsId: string) => Promise<void>
  /** a page was opened: it is no longer new */
  read: (pageId: string) => void
  toggleFavourite: (pageId: string) => Promise<void>
  moveFavourite: (pageId: string, to: number) => Promise<void>
  answer: (at: number, value: Answer | null) => Promise<void>
}

export const usePrefs = create<PrefsState>((set, get) => ({
  wsId: null,
  prefs: null,
  news: null,
  async load(wsId) {
    const same = get().wsId === wsId
    set({ wsId, prefs: same ? get().prefs : null, news: same ? get().news : null })
    // "I am looking now": what's new counts from the visit before this one
    // without a connection the copy kept in the browser stands in, so favourites stay
    const prefs = await api.patchMe(wsId, { seen: true }).catch(() => api.myPrefs(wsId)).catch(() => idbGet<MyPrefs>(`prefs:${wsId}`).catch(() => undefined))
    if (prefs) idbSet(`prefs:${wsId}`, prefs).catch(() => {})
    if (get().wsId === wsId && prefs) set({ prefs })
    const news = await api.whatsNew(wsId).catch(() => null)
    if (get().wsId === wsId && !same) set({ news })
  },
  read(pageId) {
    const news = get().news
    if (news?.pages.some((p) => p.pageId === pageId)) set({ news: { ...news, pages: news.pages.filter((p) => p.pageId !== pageId) } })
  },
  async toggleFavourite(pageId) {
    const { wsId, prefs } = get()
    if (!wsId || !prefs) return
    const favourites = prefs.favourites.includes(pageId) ? prefs.favourites.filter((x) => x !== pageId) : [...prefs.favourites, pageId]
    set({ prefs: { ...prefs, favourites } })
    set({ prefs: await api.patchMe(wsId, { favourites }) })
  },
  async moveFavourite(pageId, to) {
    const { wsId, prefs } = get()
    if (!wsId || !prefs) return
    const rest = prefs.favourites.filter((x) => x !== pageId)
    const favourites = [...rest.slice(0, to), pageId, ...rest.slice(to)]
    set({ prefs: { ...prefs, favourites } })
    set({ prefs: await api.patchMe(wsId, { favourites }) })
  },
  async answer(at, value) {
    const { wsId, prefs } = get()
    if (!wsId || !prefs) return
    set({ prefs: await api.patchMe(wsId, { answer: { at, value } }) })
  },
}))

export const useIsFavourite = (pageId: string) => usePrefs((s) => !!s.prefs?.favourites.includes(pageId))
