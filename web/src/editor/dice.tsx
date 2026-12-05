import { InputRule, Node, PasteRule, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Dices } from 'lucide-react'
import { useRef, useState } from 'react'
import { rollLocal, type LocalRoll } from '../lib/dice'
import { featureOn } from '../lib/useFeature'

/**
 * `[[2d6+3]]` in a page, the same roll syntax as the chat and roll tables: a chip that rolls when clicked.
 * A word after the dice names the roll (`[[1d20+5 Stealth]]`).
 */
export function parseDice(text: string): { expr: string; label: string } | null {
  const t = text.trim()
  if (!t || t.length > 80) return null
  if (rollLocal(t)) return { expr: t, label: '' }
  const words = t.split(/\s+/)
  for (let i = words.length - 1; i > 0; i--) {
    const expr = words.slice(0, i).join(' ')
    if (rollLocal(expr)) return { expr, label: words.slice(i).join(' ') }
  }
  return null
}

const describe = (r: LocalRoll) => `${r.total}${r.dice.length > 1 || r.dice.length && r.total !== r.dice[0] ? ` (${r.dice.join(', ')}${r.dropped !== undefined ? `, dropped ${r.dropped}` : ''})` : ''}${r.crit === 'hit' ? ', a natural 20' : r.crit === 'miss' ? ', a natural 1' : ''}`

function DiceView({ node, selected }: NodeViewProps) {
  const expr: string = node.attrs.expr ?? ''
  const label: string = node.attrs.label ?? ''
  const [last, setLast] = useState<LocalRoll | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const roll = () => {
    const r = rollLocal(expr, label)
    if (!r) return
    setLast(r)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setLast(null), 8000)
  }
  return (
    <NodeViewWrapper as="span" className={`dice-chip${selected ? ' selected' : ''}${last?.crit ? ` ${last.crit}` : ''}`} data-dice="">
      <button type="button" contentEditable={false} title={`Roll ${expr}${label ? ` for ${label}` : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={roll}>
        <Dices size={13} aria-hidden />
        <span>{label ? `${label} ` : ''}{expr}</span>
        {last && <b className="dice-result">= {last.total}</b>}
      </button>
      <span className="sr-only" aria-live="polite">{last ? `${label || expr}: ${describe(last)}` : ''}</span>
    </NodeViewWrapper>
  )
}

const TYPED = /\[\[([^[\]\n]{1,80})\]\]$/
const PASTED = /\[\[([^[\]\n]{1,80})\]\]/g

export const DiceRoll = Node.create({
  name: 'diceRoll',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      expr: { default: '1d20', parseHTML: (el) => el.getAttribute('data-expr') ?? '1d20', renderHTML: (a) => ({ 'data-expr': a.expr }) },
      label: { default: '', parseHTML: (el) => el.getAttribute('data-label') ?? '', renderHTML: (a) => (a.label ? { 'data-label': a.label } : {}) },
    }
  },
  parseHTML() { return [{ tag: 'span[data-dice]' }] },
  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-dice': '' }), `[[${node.attrs.expr}${node.attrs.label ? ` ${node.attrs.label}` : ''}]]`]
  },
  renderText({ node }) { return `[[${node.attrs.expr}${node.attrs.label ? ` ${node.attrs.label}` : ''}]]` },
  addNodeView() { return ReactNodeViewRenderer(DiceView, { as: 'span' } as any) },
  addInputRules() {
    return [new InputRule({
      find: TYPED,
      handler: ({ state, range, match }) => {
        const d = featureOn('dice') ? parseDice(match[1]) : null
        if (!d) return null
        state.tr.replaceWith(range.from, range.to, this.type.create(d))
      },
    })]
  },
  addPasteRules() {
    return [new PasteRule({
      find: PASTED,
      handler: ({ state, range, match }) => {
        const d = featureOn('dice') ? parseDice(match[1]) : null
        if (!d) return null
        state.tr.replaceWith(range.from, range.to, this.type.create(d))
      },
    })]
  },
})
