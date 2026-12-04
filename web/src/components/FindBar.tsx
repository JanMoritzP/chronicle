import type { Editor } from '@tiptap/core'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { findState, replaceAll, replaceOne, selectCurrent, setFind, stepFind } from '../editor/find'

/** Find (and replace) in the open page. Enter goes to the next hit, Shift+Enter to the one before, Escape closes. */
export function FindBar({ editor, canReplace, onClose }: { editor: Editor; canReplace: boolean; onClose: () => void }) {
  const [query, setQuery] = useState(() => {
    const { from, to } = editor.state.selection
    return to > from && to - from < 80 ? editor.state.doc.textBetween(from, to) : ''
  })
  const [replace, setReplace] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [showReplace, setShowReplace] = useState(false)
  const [, redraw] = useState(0)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => { input.current?.focus(); input.current?.select() }, [])
  useEffect(() => { setFind(editor, { query, caseSensitive, current: 0 }) }, [editor, query, caseSensitive])
  useEffect(() => {
    const on = () => redraw((n) => n + 1)
    editor.on('transaction', on)
    return () => { editor.off('transaction', on); setFind(editor, { query: '' }) }
  }, [editor])

  const f = findState(editor)
  const close = (keepPlace = true) => { if (keepPlace) selectCurrent(editor); onClose(); editor.commands.focus() }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); stepFind(editor, e.shiftKey ? -1 : 1) }
  }
  return (
    <div className="find-bar" role="search" aria-label="Find in this page" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close() } }}>
      <div className="row">
        <input ref={input} className="input grow" placeholder="Find in this page" aria-label="Find" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={keys} />
        <span className="muted find-count" aria-live="polite">{query ? (f.hits.length ? `${f.current + 1} of ${f.hits.length}` : 'No match') : ''}</span>
        <button className="icon-btn" title="Previous (Shift+Enter)" aria-label="Previous match" disabled={!f.hits.length} onClick={() => stepFind(editor, -1)}><ChevronUp size={15} /></button>
        <button className="icon-btn" title="Next (Enter)" aria-label="Next match" disabled={!f.hits.length} onClick={() => stepFind(editor, 1)}><ChevronDown size={15} /></button>
        <button className={`icon-btn text${caseSensitive ? ' on' : ''}`} title="Match capitals" aria-label="Match capitals" aria-pressed={caseSensitive} onClick={() => setCase(!caseSensitive)}>Aa</button>
        {canReplace && <button className={`btn sm${showReplace ? ' on' : ''}`} aria-expanded={showReplace} onClick={() => setShowReplace(!showReplace)}>Replace</button>}
        <button className="icon-btn" title="Close (Escape)" aria-label="Close find" onClick={() => close()}><X size={15} /></button>
      </div>
      {canReplace && showReplace && (
        <div className="row">
          <input className="input grow" placeholder="Replace with" aria-label="Replace with" value={replace} onChange={(e) => setReplace(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); replaceOne(editor, replace) } }} />
          <button className="btn sm" disabled={!f.hits.length} onClick={() => { replaceOne(editor, replace); if (!findState(editor).hits.length) input.current?.focus() }}>Replace</button>
          <button className="btn sm" disabled={!f.hits.length} onClick={() => { replaceAll(editor, replace); input.current?.focus() }}>Replace all</button>
        </div>
      )}
    </div>
  )
}
