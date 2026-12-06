import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// A part of the page in a window of its own (the chat on a second screen, a sheet beside the map). The window belongs to this page:
// it shows the same table, live, and closes with it. Closing the window puts the part back.

/** Copies the looks of this page (its styles, theme and mood) into another window. */
function copyLooks(to: Document) {
  for (const n of document.querySelectorAll('link[rel="stylesheet"], style')) {
    const c = n.cloneNode(true) as HTMLElement
    if (c instanceof HTMLLinkElement) c.href = (n as HTMLLinkElement).href
    to.head.appendChild(c)
  }
  for (const a of document.documentElement.attributes) to.documentElement.setAttribute(a.name, a.value)
  to.body.className = document.body.className
}

export function PopOut({ name, title, onClose, children }: { name: string; title: string; onClose: (blocked: boolean) => void; children: ReactNode }) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const closed = useRef(onClose)
  closed.current = onClose
  const win = useRef<Window | null>(null)
  useEffect(() => {
    const w = window.open('', `chronicle-${name}`, 'popup,width=440,height=680')
    if (!w) { closed.current(true); return }
    win.current = w
    w.document.title = title
    w.document.body.replaceChildren()
    copyLooks(w.document)
    const root = w.document.createElement('div')
    root.className = 'popout'
    w.document.body.appendChild(root)
    setHost(root)
    const gone = () => closed.current(false)
    w.addEventListener('pagehide', gone)
    const leave = () => w.close()
    window.addEventListener('pagehide', leave)
    // the theme or mood of the page can change while the window is open
    const watch = new MutationObserver(() => { for (const a of document.documentElement.attributes) w.document.documentElement.setAttribute(a.name, a.value) })
    watch.observe(document.documentElement, { attributes: true })
    return () => { watch.disconnect(); w.removeEventListener('pagehide', gone); window.removeEventListener('pagehide', leave); w.close() }
  }, [name])
  useEffect(() => { if (win.current) win.current.document.title = title }, [title])
  return host ? createPortal(<div className="popout-body" aria-label={title}>{children}</div>, host) : null
}
