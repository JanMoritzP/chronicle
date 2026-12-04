import { Extension, type Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/** What is being looked for in the page, and which hit is the current one. */
export interface FindState { query: string; caseSensitive: boolean; current: number; hits: { from: number; to: number }[] }

export const FIND_KEY = new PluginKey<FindState>('find')
const EMPTY: FindState = { query: '', caseSensitive: false, current: 0, hits: [] }

/** Every place the text occurs, inside one text block each (a word split by a link or a mark still counts). */
export function findHits(doc: PMNode, query: string, caseSensitive: boolean): { from: number; to: number }[] {
  if (!query) return []
  const q = caseSensitive ? query : query.toLowerCase()
  const out: { from: number; to: number }[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // a map from each character of the block's text to its position in the document; atoms (links, dice) count as one gap
    let text = ''
    const at: number[] = []
    node.forEach((child, offset) => {
      if (child.isText) { for (let i = 0; i < child.text!.length; i++) { text += child.text![i]; at.push(pos + 1 + offset + i) } }
      else { text += '￼'; at.push(pos + 1 + offset) }
    })
    const hay = caseSensitive ? text : text.toLowerCase()
    for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) out.push({ from: at[i], to: at[i + q.length - 1] + 1 })
    return false
  })
  return out
}

export const FindReplace = Extension.create({
  name: 'findReplace',
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key: FIND_KEY,
      state: {
        init: () => EMPTY,
        apply(tr, prev) {
          const meta = tr.getMeta(FIND_KEY) as Partial<FindState> | undefined
          if (!meta && !tr.docChanged) return prev
          const next = { ...prev, ...meta }
          const hits = findHits(tr.doc, next.query, next.caseSensitive)
          return { ...next, hits, current: hits.length ? Math.min(next.current, hits.length - 1) : 0 }
        },
      },
      props: {
        decorations(state) {
          const f = FIND_KEY.getState(state)
          if (!f?.hits.length) return null
          return DecorationSet.create(state.doc, f.hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === f.current ? 'find-hit current' : 'find-hit' })))
        },
      },
    })]
  },
})

export const findState = (editor: Editor): FindState => FIND_KEY.getState(editor.state) ?? EMPTY

/** Looks for `query`, or changes the options; the current hit is scrolled to. */
export function setFind(editor: Editor, patch: Partial<FindState>) {
  editor.view.dispatch(editor.state.tr.setMeta(FIND_KEY, patch))
  reveal(editor)
}

function reveal(editor: Editor) {
  const f = findState(editor)
  const h = f.hits[f.current]
  if (!h) return
  const dom = editor.view.domAtPos(h.from).node
  ;(dom instanceof HTMLElement ? dom : dom.parentElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

export function stepFind(editor: Editor, by: 1 | -1) {
  const f = findState(editor)
  if (!f.hits.length) return
  setFind(editor, { current: (f.current + by + f.hits.length) % f.hits.length })
}

/** Replaces the current hit and moves on to the next one. */
export function replaceOne(editor: Editor, text: string) {
  const f = findState(editor)
  const h = f.hits[f.current]
  if (!h) return
  editor.view.dispatch(editor.state.tr.insertText(text, h.from, h.to).setMeta(FIND_KEY, { current: f.current }))
  reveal(editor)
}

/** Replaces every hit in one step (one undo brings them all back). Returns how many. */
export function replaceAll(editor: Editor, text: string): number {
  const f = findState(editor)
  if (!f.hits.length) return 0
  const tr = editor.state.tr
  for (const h of [...f.hits].reverse()) tr.insertText(text, h.from, h.to)
  editor.view.dispatch(tr)
  return f.hits.length
}

/** Puts the cursor on the current hit (when the bar closes, writing goes on there). */
export function selectCurrent(editor: Editor) {
  const f = findState(editor)
  const h = f.hits[f.current]
  if (h) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, h.from, h.to)))
}
