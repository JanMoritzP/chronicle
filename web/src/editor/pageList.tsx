import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { ArrowDown, ArrowUp, ListFilter, Settings2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { ago } from '../lib/data'
import { askText } from '../lib/dialog'
import { resolveTypes } from '../lib/pageTypes'
import { filterPages, fold, parseQuery, wordsAt } from '../lib/searchQuery'
import { useStore } from '../store'
import type { PageMeta } from '../types'

/**
 * A list of pages that fills itself: "/list type:person in:Saltmarsh #npc" shows every page that fits, as a table that follows
 * the world as pages are made, renamed or retagged. Columns are the page's own (type, folder, tags, todos, words, changed) or
 * fields of special pages (faction, cr, level…), read from the server.
 */

const OWN: Record<string, string> = { type: 'Type', folder: 'Folder', tags: 'Tags', todos: 'Open todos', words: 'Words', changed: 'Changed' }
export const columnsOf = (s: string) => s.split(',').map((c) => c.trim()).filter(Boolean).slice(0, 8)
const label = (c: string) => OWN[c.toLowerCase()] ?? c.charAt(0).toUpperCase() + c.slice(1)

function ListView({ node, updateAttributes, editor }: NodeViewProps) {
  const query: string = node.attrs.query ?? ''
  const columns = columnsOf(node.attrs.columns ?? '')
  const sort: string = node.attrs.sort ?? 'title'
  const desc: boolean = !!node.attrs.desc
  const pages = useStore((s) => s.data.pages)
  const folders = useStore((s) => s.data.folders)
  const pageTypes = useStore((s) => s.data.pageTypes)
  const wsId = useStore((s) => s.wsId)
  const navigate = useStore((s) => s.navigate)
  const types = useMemo(() => resolveTypes(pageTypes), [pageTypes])
  const typeName = (id: string | null | undefined) => types.find((t) => t.id === id)?.name ?? 'Page'
  const folderName = (id: string | null) => folders.find((f) => f.id === id)?.name ?? ''

  const rows = useMemo(() => {
    const p = parseQuery(query)
    const self = (editor.storage as any).pageList?.pageId as string | undefined
    return filterPages(pages, folders, p, typeName).filter((pg) => pg.id !== self && (!p.words.length || wordsAt(`${pg.title}\n${pg.text}`, p.words) >= 0))
  }, [query, pages, folders, types])

  // fields of special pages come from the server, for the pages listed
  const fieldKeys = columns.filter((c) => !OWN[c.toLowerCase()])
  const [fields, setFields] = useState<Record<string, Record<string, string | null>>>({})
  const ids = rows.map((r) => r.id).join(',')
  useEffect(() => {
    if (!wsId || !fieldKeys.length || !rows.length) { setFields({}); return }
    let alive = true
    api.pageFields(wsId, rows.slice(0, 500).map((r) => r.id), fieldKeys).then((f) => alive && setFields(f)).catch(() => {})
    return () => { alive = false }
  }, [wsId, ids, fieldKeys.join(',')])

  const cell = (p: PageMeta, c: string): string => {
    switch (c.toLowerCase()) {
      case 'type': return typeName(p.type)
      case 'folder': return folderName(p.folderId)
      case 'tags': return p.tags.map((t) => `#${t}`).join(' ')
      case 'todos': return p.todos ? String(p.todos) : ''
      case 'words': return String(p.wordCount)
      case 'changed': return ago(p.updatedAt)
      default: return fields[p.id]?.[c] ?? ''
    }
  }
  const sortValue = (p: PageMeta): string | number => {
    const s = sort.toLowerCase()
    if (s === 'title') return fold(p.title || 'Untitled')
    if (s === 'changed') return p.updatedAt
    if (s === 'words') return p.wordCount
    if (s === 'todos') return p.todos ?? 0
    const v = cell(p, sort)
    const n = Number(String(v).replace(/[^\d.\/-]/g, '').replace(/^(\d+)\/(\d+)$/, (_, a, b) => String(Number(a) / Number(b))))
    return v !== '' && Number.isFinite(n) && /\d/.test(v) ? n : fold(v)
  }
  const sorted = [...rows].sort((a, b) => {
    const x = sortValue(a), y = sortValue(b)
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
    return (desc ? -r : r) || fold(a.title).localeCompare(fold(b.title))
  })
  const limit = Number(node.attrs.limit) || 100
  const editable = editor.isEditable

  const setup = async () => {
    const q = await askText('Pages in the list', { label: 'Which pages: type:, in: (a folder), #tags and words', initial: query, placeholder: 'type:person in:Saltmarsh #npc', okLabel: 'Next' })
    if (q === null) return
    const c = await askText('Columns', { label: 'Separated by commas: type, folder, tags, todos, words, changed, or a field of the pages (faction, cr, level…)', initial: columns.join(', '), placeholder: 'type, tags, changed', okLabel: 'Save' })
    updateAttributes({ query: q.trim(), ...(c === null ? {} : { columns: columnsOf(c).join(', ') }) })
  }
  const head = (key: string, text: string) => (
    <th key={key} aria-sort={sort === key ? (desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className="page-list-sort" onClick={() => editable ? updateAttributes(sort === key ? { desc: !desc } : { sort: key, desc: false }) : undefined} disabled={!editable}>
        {text}{sort === key && (desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
      </button>
    </th>
  )

  return (
    <NodeViewWrapper className="page-list" contentEditable={false} data-query={query}>
      <div className="page-list-head">
        <ListFilter size={14} />
        <span className="grow ellipsis" title={query}>{query ? <code>{query}</code> : <span className="muted">Every page</span>} <span className="muted">· {rows.length} {rows.length === 1 ? 'page' : 'pages'}</span></span>
        {editable && <button type="button" className="icon-btn" title="Which pages and columns" aria-label="Change the list" onClick={setup}><Settings2 size={14} /></button>}
      </div>
      {rows.length ? (
        <div className="page-list-scroll">
          <table>
            <thead><tr>{head('title', 'Page')}{columns.map((c) => head(c, label(c)))}</tr></thead>
            <tbody>
              {sorted.slice(0, limit).map((p) => (
                <tr key={p.id}>
                  <td><a data-page-id={p.id} onClick={(e) => navigate({ type: 'page', id: p.id }, { newTab: e.ctrlKey || e.metaKey })}>{p.title || 'Untitled'}</a></td>
                  {columns.map((c) => <td key={c}>{cell(p, c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {sorted.length > limit && <div className="muted page-list-more">and {sorted.length - limit} more</div>}
        </div>
      ) : <div className="muted page-list-empty">No pages fit yet.</div>}
    </NodeViewWrapper>
  )
}

export const PageList = Node.create<{ pageId: string | null }>({
  name: 'pageList',
  group: 'block',
  atom: true,
  draggable: true,
  addOptions() { return { pageId: null } },
  addStorage() { return { pageId: this.options.pageId } },
  addAttributes() {
    return {
      query: { default: '', parseHTML: (el) => el.getAttribute('data-query') ?? '', renderHTML: (a) => ({ 'data-query': a.query }) },
      columns: { default: 'type, tags, changed', parseHTML: (el) => el.getAttribute('data-columns') ?? '', renderHTML: (a) => ({ 'data-columns': a.columns }) },
      sort: { default: 'title', parseHTML: (el) => el.getAttribute('data-sort') ?? 'title', renderHTML: (a) => ({ 'data-sort': a.sort }) },
      desc: { default: false, parseHTML: (el) => el.getAttribute('data-desc') === 'true', renderHTML: (a) => ({ 'data-desc': String(!!a.desc) }) },
      limit: { default: 100, parseHTML: (el) => Number(el.getAttribute('data-limit')) || 100, renderHTML: (a) => ({ 'data-limit': String(a.limit) }) },
    }
  },
  parseHTML() { return [{ tag: 'div[data-page-list]' }] },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-page-list': '' })] },
  addNodeView() { return ReactNodeViewRenderer(ListView) },
})
