import { Check, ChevronDown } from 'lucide-react'
import { Children, isValidElement, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface SelectOption { value: string; label: ReactNode; text: string; group?: string }

interface Props {
  value: string
  onChange: (value: string) => void
  /** Same <option> children a native select takes. */
  children?: ReactNode
  className?: string
  style?: CSSProperties
  disabled?: boolean
  title?: string
  placeholder?: string
  /** a small button on each option (a preview of it, say): clicking it does not choose the option */
  optionAction?: { icon: ReactNode; label: (text: string) => string; onClick: (value: string, text: string, option: HTMLElement) => void }
}

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : isValidElement(n) ? textOf((n.props as any).children) : ''

/** The options, with the label of the <optgroup> each is in (shown as a heading in the menu). */
function optionsOf(children: ReactNode, group?: string): SelectOption[] {
  const out: SelectOption[] = []
  Children.toArray(children).forEach((c) => {
    if (!isValidElement(c)) return
    const p = c.props as any
    if (c.type === 'option') out.push({ value: String(p.value ?? textOf(p.children)), label: p.children, text: textOf(p.children), group })
    else if (p.children) out.push(...optionsOf(p.children, c.type === 'optgroup' ? String(p.label ?? '') : group))
  })
  return out
}

/** A dropdown in the app's own style, used instead of the browser's native select (whose popup can't be themed). */
export function Select({ value, onChange, children, className = '', style, disabled, title, placeholder, optionAction }: Props) {
  const options = useMemo(() => optionsOf(children), [children])
  const current = options.find((o) => o.value === value)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typed = useRef({ s: '', t: 0 })

  const close = () => { setOpen(false); btn.current?.focus() }
  const openMenu = () => {
    if (disabled) return
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }
  const choose = (i: number) => { const o = options[i]; if (o) { if (o.value !== value) onChange(o.value); close() } }

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const below = window.innerHeight - r.bottom - 8
    const above = r.top - 8
    const flip = below < 180 && above > below
    const width = Math.max(r.width, 140)
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
      maxHeight: Math.min(320, flip ? above : below),
      ...(flip ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (list.current?.contains(t) || btn.current?.contains(t)) return
      setOpen(false)
    }
    // a scroll closes the menu only when it moved the button (a scroll that ends just after the menu opened leaves it where it was)
    const at = btn.current?.getBoundingClientRect()
    const away = (e: Event) => {
      if (list.current?.contains(e.target as Node)) return
      const r = btn.current?.getBoundingClientRect()
      if (e.type === 'scroll' && at && r && Math.abs(r.top - at.top) < 1 && Math.abs(r.left - at.left) < 1) return
      setOpen(false)
    }
    document.addEventListener('mousedown', down)
    window.addEventListener('resize', away)
    window.addEventListener('scroll', away, true)
    return () => {
      document.removeEventListener('mousedown', down)
      window.removeEventListener('resize', away)
      window.removeEventListener('scroll', away, true)
    }
  }, [open])

  // the chosen option in view: only the menu scrolls (scrollIntoView could scroll the panel around the menu too, and any scroll closes it)
  useEffect(() => {
    const l = list.current, a = l?.querySelector<HTMLElement>('[data-active="true"]')
    if (!open || !l || !a) return
    if (a.offsetTop < l.scrollTop) l.scrollTop = a.offsetTop
    else if (a.offsetTop + a.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = a.offsetTop + a.offsetHeight - l.clientHeight
  }, [open, active, pos])

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return
    const n = options.length
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu() }
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % n) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + n) % n) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(n - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active) }
    else if (e.key === 'Tab') setOpen(false)
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const t = typed.current, nowMs = Date.now()
      t.s = nowMs - t.t > 700 ? e.key.toLowerCase() : t.s + e.key.toLowerCase()
      t.t = nowMs
      const i = options.findIndex((o) => o.text.toLowerCase().startsWith(t.s))
      if (i >= 0) setActive(i)
    }
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={title}
        className={`select ${className}`}
        style={style}
        disabled={disabled}
        title={title}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKey}
      >
        <span className="select-value">{current ? current.label : <span className="muted">{placeholder ?? ''}</span>}</span>
        <ChevronDown size={14} className="select-caret" />
      </button>
      {open && pos && createPortal(
        <div ref={list} className="select-list" role="listbox" style={pos}>
          {options.map((o, i) => [
            o.group && o.group !== options[i - 1]?.group && <div key={'g' + i} className="select-group" role="presentation">{o.group}</div>,
            <div
              key={o.value + i}
              role="option"
              aria-selected={o.value === value}
              aria-label={optionAction ? o.text : undefined}
              data-active={i === active}
              className={`select-opt${o.value === value ? ' sel' : ''}${i === active ? ' act' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <span className="grow">{o.label}</span>
              {o.value === value && <Check size={14} />}
              {optionAction && (
                <button type="button" className="select-opt-action" aria-label={optionAction.label(o.text)} title={optionAction.label(o.text)}
                  onClick={(e) => { e.stopPropagation(); optionAction.onClick(o.value, o.text, e.currentTarget.parentElement as HTMLElement) }}>
                  {optionAction.icon}
                </button>
              )}
            </div>,
          ])}
        </div>,
        document.body,
      )}
    </>
  )
}
