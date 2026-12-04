import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { highlight } from '../lib/fuzzy'
import { useSuggest } from './suggest'

// below the line being written when it fits, so the text stays in view; above it only when the space below is too small
const MIN_BELOW = 220

export function SuggestPopup() {
  const { open, items, index, rect, range } = useSuggest()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number } | null>(null)
  // a mouse resting where the popup opens must not pick an item; only a mouse that moves does
  const moved = useRef(false)
  useEffect(() => { if (!open) moved.current = false }, [open])

  useLayoutEffect(() => {
    if (!open || !rect) return setPos(null)
    const w = 340
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8))
    const below = window.innerHeight - rect.bottom - 14
    const above = rect.top - 14
    if (below >= MIN_BELOW || below >= above) setPos({ left, top: rect.bottom + 6, maxHeight: Math.min(380, below) })
    else setPos({ left, bottom: window.innerHeight - rect.top + 6, maxHeight: Math.min(380, above) })
  }, [open, rect, items.length])

  useEffect(() => {
    ref.current?.querySelector('.result.sel')?.scrollIntoView({ block: 'nearest' })
  }, [index, items])

  if (!open || !items.length) return null
  let lastGroup: string | undefined
  return (
    <div className="suggest" ref={ref} role="listbox" aria-label="Suggestions"
      style={pos ? { left: pos.left, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight } : { left: -999, top: -999 }}
      onMouseDown={(e) => e.preventDefault()} onMouseMove={() => { moved.current = true }}>
      {items.map((it, i) => {
        const header = it.group !== lastGroup ? it.group : undefined
        lastGroup = it.group
        return (
          <div key={it.key}>
            {header && <div className="group">{header}</div>}
            <div role="option" aria-selected={i === index} className={`result ${i === index ? 'sel' : ''} ${it.disabled ? 'disabled' : ''} ${it.typing ? 'typing' : ''}`}
              onMouseEnter={() => moved.current && !it.disabled && useSuggest.getState().set({ index: i })}
              onClick={() => range && !it.disabled && it.run(range)}>
              {it.icon && <span className="muted row">{it.icon}</span>}
              <div className="grow">
                <div className="ellipsis">{it.indices?.length ? highlight(it.label, it.indices).map((p, k) => typeof p === 'string' ? p : <mark key={k}>{p.m}</mark>) : it.label}</div>
                {it.sub && <div className="sub ellipsis">{it.sub}</div>}
              </div>
              {it.hint && <kbd className="suggest-hint" title={`Or type ${it.hint} at the start of a line`}>{it.hint}</kbd>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
