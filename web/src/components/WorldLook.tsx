import { alertDialog } from '../lib/dialog'
import { useStore } from '../store'
import { MOODS, THEMES, type Mood } from '../themes'
import { Select } from './Select'

// How a world looks to everyone in it: a theme the GM picks for the world, and the mood (weather over the app) the GM
// sets during play. Each person can still keep their own theme (Appearance) and still or turn off the atmosphere.

const save = (id: string, patch: { look?: string | null; mood?: Mood | null }) =>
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

/** Settings for the GM: the world's look and its mood. */
export function WorldLookOptions({ id }: { id: string }) {
  const look = useStore((s) => s.workspaces.find((w) => w.id === id)?.settings?.look ?? null)
  return (
    <>
      <label className="field" style={{ maxWidth: 420, marginTop: 14 }}>
        <span>Look of this world</span>
        <Select className="input" value={look ?? ''} aria-label="Look of this world" onChange={(v) => save(id, { look: v || null })}>
          <option value="">Each person's own theme</option>
          {THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Everyone in the world sees this theme and its atmosphere, so a horror campaign can look different from a pirate one. A person can still keep their own theme in Appearance.</p>
      <label className="field" style={{ maxWidth: 420, marginTop: 14 }}>
        <span>Mood</span>
        <MoodSelect id={id} />
      </label>
      <p className="muted" style={{ fontSize: 13, margin: '4px 0 0' }}>Weather over everyone's app while you play: a storm, a starry night, fire, mist or snow. It changes for everyone at once; you can also set it from the tabletop.</p>
    </>
  )
}
