import { Extension, type Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { useStore } from '../store'
import type { PageMeta } from '../types'

// Names of pages written in the text without a link get a faint underline; a click on one offers to link it (or every
// mention of it). The text is never changed by itself.

export interface Mention { from: number; to: number; pageId: string; title: string }
interface HintState { hits: Mention[]; open: Mention | null; deco: DecorationSet }

export const LINK_HINTS = new PluginKey<HintState>('linkHints')
const PREF = 'link-hints'
export const linkHintsOn = () => { try { return localStorage.getItem(PREF) !== 'off' } catch { return true } }
export const setLinkHints = (on: boolean) => { try { localStorage.setItem(PREF, on ? 'on' : 'off') } catch { /* private window */ } }

interface Matcher { re: RegExp; byName: Map<string, { page: PageMeta; name: string }> }
let cache: { pages: PageMeta[]; self: string | null; m: Matcher | null } | null = null

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One expression for every page name and alias (four letters or more), longest first so "Old Lighthouse" wins over "Old". */
function matcher(pages: PageMeta[], self: string | null): Matcher | null {
  if (cache && cache.pages === pages && cache.self === self) return cache.m
  const byName = new Map<string, { page: PageMeta; name: string }>()
  for (const p of pages) {
    if (p.id === self) continue
    // "The Tidecallers" is often written "the Tidecallers": the name without its article counts too
    const bare = /^the\s+(.+)$/i.exec(p.title?.trim() ?? '')?.[1]
    for (const n of [p.title, ...(p.aliases ?? []), ...(bare ? [bare] : [])]) {
      const name = n?.trim()
      if (name && name.length >= 4 && !byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), { page: p, name })
    }
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length)
  const m = names.length ? { re: new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), byName } : null
  cache = { pages, self, m }
  return m
}

/** The page names written as plain text: not in code, not in a heading's own id, and with the capital the name starts with. */
export function findMentions(doc: PMNode, pages: PageMeta[], self: string | null): Mention[] {
  const m = matcher(pages, self)
  if (!m) return []
  const out: Mention[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false
    if (!node.isText || !node.text) return true
    if (node.marks.some((x) => x.type.name === 'code' || x.type.name === 'link')) return false
    m.re.lastIndex = 0
    for (let hit = m.re.exec(node.text); hit; hit = m.re.exec(node.text)) {
      const known = m.byName.get(hit[0].toLowerCase())
      // "the market" in running text is not the page "Market": the first letter must be written as in the name
      // a rejected "the Tidecallers" may still hold a shorter name ("Tidecallers"): look again just after where it began
      if (!known || hit[0][0] !== known.name[0]) { m.re.lastIndex = hit.index + 1; continue }
      out.push({ from: pos + hit.index, to: pos + hit.index + hit[0].length, pageId: known.page.id, title: known.page.title })
    }
    return false
  })
  return out
}

const decorate = (doc: PMNode, hits: Mention[]) => DecorationSet.create(doc, hits.map((h) => Decoration.inline(h.from, h.to, { class: 'link-hint', title: `${h.title}: click to link` })))

export const LinkHints = Extension.create<{ pageId: string | null }>({
  name: 'linkHints',
  addOptions() { return { pageId: null } },
  addProseMirrorPlugins() {
    const self = () => this.options.pageId
    const compute = (doc: PMNode) => (linkHintsOn() ? findMentions(doc, useStore.getState().data.pages, self()) : [])
    return [new Plugin<HintState>({
      key: LINK_HINTS,
      state: {
        init: (_, state) => { const hits = compute(state.doc); return { hits, open: null, deco: decorate(state.doc, hits) } },
        apply(tr, prev) {
          const meta = tr.getMeta(LINK_HINTS) as { open?: Mention | null; refresh?: boolean } | undefined
          if (!tr.docChanged && !meta?.refresh) return meta && 'open' in meta ? { ...prev, open: meta.open ?? null } : prev.open && tr.selectionSet ? { ...prev, open: null } : prev
          const hits = compute(tr.doc)
          return { hits, open: null, deco: decorate(tr.doc, hits) }
        },
      },
      props: {
        decorations: (state) => LINK_HINTS.getState(state)?.deco ?? null,
        handleClick(view, pos) {
          const s = LINK_HINTS.getState(view.state)
          const hit = s?.hits.find((h) => pos >= h.from && pos <= h.to) ?? null
          if (hit || s?.open) setTimeout(() => view.dispatch(view.state.tr.setMeta(LINK_HINTS, { open: hit })))
          return false
        },
      },
      view(view) {
        // pages made, renamed or removed elsewhere change what counts as a name
        const off = useStore.subscribe((st, prev) => { if (st.data.pages !== prev.data.pages) view.dispatch(view.state.tr.setMeta(LINK_HINTS, { refresh: true })) })
        return { destroy: off }
      },
    })]
  },
})

/** Turns mentions into links: the one given, or every mention of its page. Returns how many. */
export function linkMentions(editor: Editor, one: Mention, every: boolean): number {
  const hits = (LINK_HINTS.getState(editor.state)?.hits ?? []).filter((h) => (every ? h.pageId === one.pageId : h.from === one.from))
  if (!hits.length) return 0
  const tr = editor.state.tr
  for (const h of [...hits].reverse()) {
    const written = editor.state.doc.textBetween(h.from, h.to)
    tr.replaceWith(h.from, h.to, editor.schema.nodes.wikilink.create({ name: h.title, pageId: h.pageId, alias: written !== h.title ? written : null }))
  }
  editor.view.dispatch(tr)
  return hits.length
}

/** Every mention in the page, for "Link all page names". */
export function linkAllMentions(editor: Editor): number {
  const hits = LINK_HINTS.getState(editor.state)?.hits ?? []
  if (!hits.length) return 0
  const tr = editor.state.tr
  for (const h of [...hits].reverse()) {
    const written = editor.state.doc.textBetween(h.from, h.to)
    tr.replaceWith(h.from, h.to, editor.schema.nodes.wikilink.create({ name: h.title, pageId: h.pageId, alias: written !== h.title ? written : null }))
  }
  editor.view.dispatch(tr)
  return hits.length
}
