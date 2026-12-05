import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FEATURE_GROUPS, FEATURES, featureOnIn, type Feature } from '../lib/features'
import { alertDialog } from '../lib/dialog'
import { fold } from '../lib/searchQuery'
import { useStore } from '../store'

/**
 * The GM's switches for the open world: every feature of Chronicle that can be turned off for everyone in it (lib/features.ts).
 * Turning one off hides its places in the app and the server refuses its own changes; what was made with it stays.
 */
export function FeaturesSection() {
  const world = useStore((s) => s.workspaces.find((w) => w.id === s.wsId))
  const [q, setQ] = useState('')
  const switches = world?.settings?.features
  const shown = useMemo(() => {
    const words = fold(q).split(/\s+/).filter(Boolean)
    return FEATURES.filter((f) => words.every((w) => fold(`${f.label} ${f.hint} ${f.group}`).includes(w)))
  }, [q])
  if (!world) return <p className="muted">Open a world first.</p>

  const save = (patch: Record<string, boolean>) =>
    useStore.getState().setWorldSettings(world.id, { features: patch }).catch((e) => alertDialog(e.message))
  const setAll = (list: Feature[], on: boolean) => save(Object.fromEntries(list.map((f) => [f.id, on])))
  const offCount = FEATURES.filter((f) => !featureOnIn(switches, f.id)).length

  return (
    <div className="features">
      <p className="muted">
        What everyone in “{world.name}” can use. A feature that is off is gone from the sidebar, the search, the slash menu and Home, for
        players and GMs alike. Nothing made with it is deleted: blocks already in pages still show, and turning it on again brings everything back.
      </p>
      <div className="row features-top">
        <label className="features-search grow">
          <Search size={15} className="muted" />
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Boards, dice, export…" aria-label="Find a feature" />
        </label>
        <span className="muted" style={{ fontSize: 13 }}>{offCount ? `${offCount} of ${FEATURES.length} turned off` : 'Everything is on'}</span>
      </div>
      {FEATURE_GROUPS.map((g) => {
        const list = shown.filter((f) => f.group === g)
        if (!list.length) return null
        const allOn = list.every((f) => featureOnIn(switches, f.id))
        const allOff = list.every((f) => !featureOnIn(switches, f.id))
        return (
          <section key={g} className="features-group" aria-label={g}>
            <div className="row features-head">
              <h3 className="grow">{g}</h3>
              <button className="btn sm" disabled={allOn} onClick={() => setAll(list, true)}>Turn all on</button>
              <button className="btn sm" disabled={allOff} onClick={() => setAll(list, false)}>Turn all off</button>
            </div>
            {list.map((f) => {
              const on = featureOnIn(switches, f.id)
              return (
                <div key={f.id} className={`feature-row ${on ? '' : 'off'}`}>
                  <div className="grow">
                    <div className="feature-name" id={`feature-${f.id}`}>{f.label}</div>
                    <div className="muted feature-hint">{f.hint}</div>
                  </div>
                  <button type="button" role="switch" className="switch" aria-checked={on} aria-labelledby={`feature-${f.id}`}
                    title={on ? `Turn ${f.label.toLowerCase()} off` : `Turn ${f.label.toLowerCase()} on`} onClick={() => save({ [f.id]: !on })}>
                    <span className="switch-knob" />
                  </button>
                </div>
              )
            })}
          </section>
        )
      })}
      {!shown.length && <p className="muted">No feature matches “{q}”.</p>}
    </div>
  )
}
