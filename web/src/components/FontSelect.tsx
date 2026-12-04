import { FONT_GROUPS, FONTS } from '../fonts'
import { Select } from './Select'

/** A font picker: the fonts by group, each name written in its own font. `first` comes before the groups (a default, say). */
export function FontSelect({ value, onChange, first, omit, label, className = 'input', custom }: {
  value: string
  onChange: (id: string) => void
  first?: { id: string; name: string }[]
  omit?: string[]
  label: string
  className?: string
  /** offer "Custom font name…" (value "__custom") */
  custom?: boolean
}) {
  return (
    <Select className={className} value={value} onChange={onChange} aria-label={label} title={label}>
      {first?.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      {FONT_GROUPS.map((g) => (
        <optgroup key={g} label={g}>
          {FONTS.filter((x) => x.group === g && !omit?.includes(x.id)).map((x) => <option key={x.id} value={x.id}><span style={{ fontFamily: x.stack }}>{x.name}</span></option>)}
        </optgroup>
      ))}
      {custom && <option value="__custom">Custom font name…</option>}
    </Select>
  )
}
