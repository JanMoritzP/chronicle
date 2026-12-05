import { X, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useState } from 'react'
import { featureOn } from '../lib/useFeature'

interface Shown { src: string; alt: string }

/** Opens a picture big over the app: from a page (double click, or a click in a page that is only read) or anywhere else. */
export function openLightbox(src: string, alt = '') {
  if (!featureOn('lightbox')) return
  window.dispatchEvent(new CustomEvent<Shown>('chronicle-lightbox', { detail: { src, alt } }))
}

/** The picture shown big: fits the window, a click on it or the zoom buttons shows it at full size, Escape or a click outside closes it. */
export function Lightbox() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const on = (e: Event) => { setShown((e as CustomEvent<Shown>).detail); setFull(false) }
    window.addEventListener('chronicle-lightbox', on)
    return () => window.removeEventListener('chronicle-lightbox', on)
  }, [])
  useEffect(() => {
    if (!shown) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setShown(null) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [shown])
  if (!shown) return null
  return (
    <div className="lightbox" role="dialog" aria-label={shown.alt ? `Picture: ${shown.alt}` : 'Picture'} onMouseDown={(e) => { if (e.target === e.currentTarget) setShown(null) }}>
      <div className="lightbox-bar">
        {shown.alt && <span className="grow ellipsis">{shown.alt}</span>}
        <button className="icon-btn" aria-label={full ? 'Fit to the window' : 'Full size'} title={full ? 'Fit to the window' : 'Full size'} onClick={() => setFull(!full)}>{full ? <ZoomOut size={18} /> : <ZoomIn size={18} />}</button>
        <button className="icon-btn" aria-label="Close picture" title="Close (Escape)" onClick={() => setShown(null)}><X size={18} /></button>
      </div>
      <div className={`lightbox-stage ${full ? 'full' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) setShown(null) }}>
        <img src={shown.src} alt={shown.alt} onClick={() => setFull(!full)} />
      </div>
    </div>
  )
}
