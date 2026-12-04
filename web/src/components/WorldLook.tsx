import { useState } from 'react'
import { alertDialog } from '../lib/dialog'
import { useStore } from '../store'
import { MOODS, THEMES, ownTheme, type Mood } from '../themes'
import type { CustomLook, WorldSettings } from '../types'
import { FontSelect } from './FontSelect'
import { Select } from './Select'
import { ThemeEditor } from './ThemeEditor'

// How a world looks to everyone in it: a theme the GM picks for the world, and the mood (weather over the app) the GM
// sets during play. Each person can still keep their own theme (Appearance) and still or turn off the atmosphere.

const save = (id: string, patch: Partial<WorldSettings>) =>
  useStore.getState().setWorldSettings(id, patch).catch((e) => alertDialog(e.message))

/** The GM's choice of mood for the world. */
export function MoodSelect({ id, className = 'input' }: { id: string; className?: string }) {
  const mood = useStore((s) => s.workspaces.find((w) => w.id === id)?.settings?.mood ?? null)
  return (
    <Select className={className} value={mood ?? ''} aria-label="Mood" title="Mood: weather over everyone's app in this world" onChange={(v) => save(id, { mood: (v || null) as Mood | null })}>
      <option value="">No mood</option>
      {MOODS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
    </Select>
  )
}

/** Settings for the GM: the world's look, its own colours, its fonts and its mood. */
export function WorldLookOptions({ id }: { id: string }) {
  const settings = useStore((s) => s.workspaces.find((w) => w.id === id)?.settings)
  const look = settings?.look ?? null
  const custom = settings?.customLook ?? null
  const font = settings?.font ?? null
  const [editing, setEditing] = useState<CustomLook | null>(null)
  const startEditing = () => {
    const t = THEMES.find((x) => x.id === (look && look !== 'custom' ? look : ownTheme())) ?? THEMES[0]
    setEditing(custom ?? { name: '', base: t.id, bg: t.swatch[0], accent: t.swatch[1], text: t.swatch[2] })
  }
  return (
    <>
      <label className="field" style={{ maxWidth: 420, marginTop: 14 }}>
        <span>Look of this world</span>
        <Select className="input" value={look ?? ''} aria-label="Look of this world" onChange={(v) => { if (v === '__new') startEditing(); else save(id, { look: v || null }) }}>
          <option value="">Each person's own theme</option>
          {custom && <option value="custom">{`The world's colours: ${custom.name}`}</option>}
          {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value="__new">{custom ? "Change the world's colours…" : "Make the world's own colours…"}</option>
        </Select>
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Everyone in the world sees this theme and its atmosphere, so a horror campaign can look different from a pirate one. A person can still keep their own theme in Appearance.</p>
      {editing && (
        <ThemeEditor title="The world's colours" start={editing} onClose={() => setEditing(null)}
          onSave={(c) => { save(id, { customLook: c, look: 'custom' }); setEditing(null) }} />
      )}
      <div className="row" style={{ flexWrap: 'wrap', gap: 16, marginTop: 14 }}>
        <label className="field" style={{ minWidth: 230 }}>
          <span>Font of the page text</span>
          <FontSelect label="Font of the page text" value={font?.body ?? ''} first={[{ id: '', name: "Each person's own" }]} onChange={(v) => save(id, { font: { ...font, body: v || null } })} />
        </label>
        <label className="field" style={{ minWidth: 230 }}>
          <span>Font of titles and headings</span>
          <FontSelect label="Font of titles and headings" value={font?.display ?? ''} first={[{ id: '', name: 'Same as the page text' }]} onChange={(v) => save(id, { font: { ...font, display: v || null } })} />
        </label>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Everyone who keeps the default page text font (Appearance) reads the world in these. A block of its own font, such as a letter in a handwriting font, keeps it.</p>
      <label className="field" style={{ maxWidth: 420, marginTop: 14 }}>
        <span>Mood</span>
        <MoodSelect id={id} />
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Weather over everyone's app while you play: a storm, a starry night, fire, mist or snow. It changes for everyone at once; you can also set it from the tabletop, or give one page a mood of its own (the page's … menu).</p>
    </>
  )
}
