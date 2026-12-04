import { useEffect, useRef, useState } from 'react'
import { THEMES, contrast, customCss } from '../themes'
import type { CustomLook } from '../types'
import { Select } from './Select'

/** A small page drawn in a theme: its title font, a ruled heading, a drop cap, a link and a button. */
export function ThemePreview({ id }: { id: string }) {
  return (
    <div className="theme-preview" data-theme={id} aria-hidden>
      <b className="tp-title">The Drowned Market</b>
      <i className="tp-rule" />
      <p><span className="tp-cap">S</span>alt stalls sell <u>ship charts</u> and secrets.</p>
      <div><span className="tp-btn">Roll</span><span className="tp-muted">3 notes</span></div>
    </div>
  )
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  return (
    <label className="field te-color">
      <span>{label}</span>
      <span className="row" style={{ gap: 8 }}>
        <input type="color" value={value} aria-label={`${label} colour`} onChange={(e) => onChange(e.target.value)} />
        <input className="input" value={draft} aria-label={`${label} colour code`} maxLength={7} placeholder="#2a211b" onChange={(e) => {
          setDraft(e.target.value)
          if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value.toLowerCase())
        }} />
      </span>
    </label>
  )
}

const PREVIEW_ID = 'theme-editor-preview'

/** Make or change a theme of one's own (or a world's colours): three colours, and the texture and background of a built-in theme. */
export function ThemeEditor({ start, title, onSave, onClose }: { start: CustomLook; title: string; onSave: (c: CustomLook) => void; onClose: () => void }) {
  const [c, setC] = useState<CustomLook>(start)
  const set = (patch: Partial<CustomLook>) => setC((x) => ({ ...x, ...patch }))
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])
  const textOk = contrast(c.text, c.bg) >= 4.5
  const accentOk = contrast(c.accent, c.bg) >= 3
  const fromTheme = (id: string) => {
    const t = THEMES.find((x) => x.id === id)
    if (t) set({ base: id, bg: t.swatch[0], accent: t.swatch[1], text: t.swatch[2] })
  }
  return (
    <div className="overlay" onMouseDown={onClose} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
      <div className="dialog theme-editor" role="dialog" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        <style>{customCss(PREVIEW_ID, c)}</style>
        <h3 style={{ margin: 0 }}>{title}</h3>
        <div className="te-grid">
          <div className="te-fields">
            <label className="field"><span>Name</span><input ref={first} className="input" maxLength={40} value={c.name} placeholder="Stormreach blue" onChange={(e) => set({ name: e.target.value })} /></label>
            <label className="field">
              <span>Texture and background from</span>
              <Select className="input" value={c.base} aria-label="Texture and background from" onChange={(v) => set({ base: v })}>
                {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </label>
            {([['bg', 'Background'], ['text', 'Text'], ['accent', 'Accent']] as const).map(([k, label]) => (
              <ColorField key={k} label={label} value={c[k]} onChange={(v) => set({ [k]: v })} />
            ))}
            <div className="field">
              <span>Start from the colours of</span>
              <Select className="input" value="" placeholder="A built-in theme" aria-label="Start from the colours of" onChange={fromTheme}>
                {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </Select>
            </div>
          </div>
          <div>
            <ThemePreview id={PREVIEW_ID} />
            <p className={textOk ? 'muted te-check' : 'error te-check'}>Text on background: {contrast(c.text, c.bg).toFixed(1)} to 1 {textOk ? '(easy to read)' : '(too faint: 4.5 or more reads well)'}</p>
            <p className={accentOk ? 'muted te-check' : 'error te-check'}>Accent on background: {contrast(c.accent, c.bg).toFixed(1)} to 1 {accentOk ? '' : '(links and buttons will be hard to see)'}</p>
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => onSave({ ...c, name: c.name.trim() || 'My theme' })}>Save theme</button>
        </div>
      </div>
    </div>
  )
}
