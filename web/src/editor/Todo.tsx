import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { CalendarClock, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Select } from '../components/Select'
import { worldPeople } from '../lib/people'
import { useDismiss } from '../lib/useDismiss'
import { useStore } from '../store'
import type { Person } from '../types'

const DAY = 86_400_000
const dayOf = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() }

/** How far off a due date is, in words: "today", "tomorrow", "in 3 days", "2 days late", or the date itself further out. */
export function dueText(due: string): string {
  const d = Math.round((dayOf(due) - today()) / DAY)
  if (d === 0) return 'today'
  if (d === 1) return 'tomorrow'
  if (d === -1) return 'a day late'
  if (d < 0) return `${-d} days late`
  if (d < 7) return `in ${d} days`
  return new Date(dayOf(due)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(new Date(dayOf(due)).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}
/** late, due today, or later */
export const dueState = (due: string) => { const d = dayOf(due) - today(); return d < 0 ? 'late' : d === 0 ? 'today' : 'later' }

/** By when and by whom: a date field and a person from the world. */
export function PlanPopover({ due, who, onChange, onClose }: { due: string | null; who: string | null; onChange: (v: { due?: string | null; who?: string | null }) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useDismiss(box, true, onClose)
  const wsId = useStore((s) => s.wsId)
  const [people, setPeople] = useState<Person[]>([])
  useEffect(() => { if (wsId) worldPeople(wsId).then(setPeople) }, [wsId])
  return (
    <span ref={box} className="todo-plan" role="dialog" aria-label="Due date and person" onMouseDown={(e) => e.stopPropagation()}>
      <label className="todo-plan-row">By <input type="date" className="input" value={due ?? ''} onChange={(e) => onChange({ due: e.target.value || null })} aria-label="Due date" /></label>
      <span className="todo-plan-row">For
        <Select value={who ?? ''} onChange={(v) => onChange({ who: v || null })} placeholder="Anyone">
          <option value="">Anyone</option>
          {people.map((p) => <option key={p.id} value={p.username}>{p.username}</option>)}
          {who && !people.some((p) => p.username === who) && <option value={who}>{who}</option>}
        </Select>
      </span>
      {(due || who) && <button type="button" className="btn sm" onClick={() => { onChange({ due: null, who: null }); onClose() }}>Clear</button>}
    </span>
  )
}

function TodoView({ node, updateAttributes, editor, getPos, deleteNode, selected }: NodeViewProps) {
  const { message, done, due, who } = node.attrs as { message: string; done: boolean; due: string | null; who: string | null }
  const editable = editor.isEditable
  const input = useRef<HTMLInputElement>(null)
  const [planning, setPlanning] = useState(false)
  useEffect(() => { if (editable && !message) input.current?.focus() }, [])
  const leave = () => {
    const pos = getPos()
    if (typeof pos === 'number') editor.chain().focus().setTextSelection(pos + node.nodeSize).run()
  }
  return (
    <NodeViewWrapper as="span" contentEditable={false} className={`todo-marker${done ? ' done' : ''}${selected ? ' selected' : ''}`} data-todo data-id={node.attrs.id ?? undefined}>
      <input type="checkbox" checked={done} disabled={!editable} onChange={(e) => updateAttributes({ done: e.target.checked })} title="Mark as done" />
      {editable ? (
        <input
          ref={input}
          className="todo-text"
          value={message}
          size={Math.max(8, Math.min(48, (message || 'What needs doing?').length))}
          placeholder="What needs doing?"
          onChange={(e) => updateAttributes({ message: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); if (!message.trim()) deleteNode(); else leave() }
            if (e.key === 'Backspace' && !message) { e.preventDefault(); deleteNode() }
          }}
          onBlur={(e) => { if (!message.trim() && !(e.relatedTarget as HTMLElement | null)?.closest('.todo-marker')) deleteNode() }}
        />
      ) : (
        <span className="todo-text">{message}</span>
      )}
      {who && <span className="todo-who" title={`For ${who}`}>@{who}</span>}
      {due && <span className={`todo-due ${dueState(due)}`} title={`Due ${due}`}>{dueText(due)}</span>}
      {editable && (
        <span className="todo-plan-anchor">
          <button type="button" className="todo-plan-btn" aria-label="Due date and person" title="Due date and person" aria-expanded={planning} onClick={() => setPlanning(!planning)}>
            {planning ? <X size={12} /> : <CalendarClock size={12} />}
          </button>
          {planning && <PlanPopover due={due} who={who} onChange={(v) => updateAttributes(v)} onClose={() => setPlanning(false)} />}
        </span>
      )}
    </NodeViewWrapper>
  )
}

export const Todo = Node.create({
  name: 'todo',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      message: { default: '', parseHTML: (el) => el.getAttribute('data-message') ?? '', renderHTML: (a) => ({ 'data-message': a.message }) },
      done: { default: false, parseHTML: (el) => el.getAttribute('data-done') === 'true', renderHTML: (a) => ({ 'data-done': String(!!a.done) }) },
      due: { default: null, parseHTML: (el) => el.getAttribute('data-due'), renderHTML: (a) => (a.due ? { 'data-due': a.due } : {}) },
      who: { default: null, parseHTML: (el) => el.getAttribute('data-who'), renderHTML: (a) => (a.who ? { 'data-who': a.who } : {}) },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-todo]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-todo': '' })]
  },
  addNodeView() {
    return ReactNodeViewRenderer(TodoView)
  },
})
