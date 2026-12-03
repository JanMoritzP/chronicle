// "For whom": the world's current party (the default when it has one) or levels the GM gives. Used by the encounter generator and by the
// enemies of the dungeon generator; each keeps its own choice.

export type PartyMode = 'current' | 'custom' | null
type Members = { name: string; level: number }[] | null

/** The party's levels as chosen; null while the current party is loading. */
export function partyLevels(members: Members, mode: PartyMode, levels: number[]): { current: boolean; levels: number[] | null } {
  const current = members === null ? mode !== 'custom' : members.length > 0 && mode !== 'custom'
  return { current, levels: current ? (members === null ? null : members.map((m) => m.level)) : levels }
}

export function PartyPicker({ members, mode, levels, name, levelsLabel, onChange }: {
  members: Members; mode: PartyMode; levels: number[]
  /** the radio group's name, unique on the page */
  name: string
  /** the accessible name of the levels box */
  levelsLabel: string
  onChange: (p: { party?: PartyMode; levels?: number[] }) => void
}) {
  const { current } = partyLevels(members, mode, levels)
  return (
    <fieldset className="me-fieldset">
      <legend>For whom</legend>
      <label className="tt-check"><input type="radio" name={name} checked={current} disabled={!members?.length} onChange={() => onChange({ party: 'current' })} />
        The current party <span className="muted">{members === null ? '(…)' : members.length ? `(${members.map((m) => `${m.name} ${m.level}`).join(', ')})` : '(the world has no party yet)'}</span></label>
      <label className="tt-check"><input type="radio" name={name} checked={!current} onChange={() => onChange({ party: 'custom' })} />Other levels</label>
      {!current && (
        <input className="input" placeholder="3, 3, 4, 4" aria-label={levelsLabel} defaultValue={levels.join(', ')}
          onBlur={(e) => onChange({ levels: e.target.value.split(/[ ,]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 20).slice(0, 12) })} />
      )}
    </fieldset>
  )
}
