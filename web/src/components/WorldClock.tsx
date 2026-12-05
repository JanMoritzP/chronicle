import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useCan } from '../lib/access'
import { formatDate, type Calendar } from '../lib/calendar'
import { alertDialog } from '../lib/dialog'
import { useWorld } from '../lib/world'
import { useStore } from '../store'
import { useFeature } from '../lib/useFeature'
import type { WorldClock } from '../types'
import { DateField } from './DateField'

/** "Today in the world": a day of the world's calendar and an hour, kept on the world and moved on by whoever may change the calendar. */
export function useWorldClock() {
  const wsId = useStore((s) => s.wsId)
  const clock = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.settings?.clock ?? null)
  const cal = useWorld((s) => s.calendar)
  const canSet = useCan('calendar')
  const set = (next: WorldClock | null) => { if (wsId) useStore.getState().setWorldSettings(wsId, { clock: next }).catch((e) => alertDialog(e.message)) }
  return { clock, cal, canSet, set }
}

export const hourText = (h: number) => `${String(h).padStart(2, '0')}:00`

/** The date and hour in words, for the clock and for /worlddate. */
export const worldDateText = (cal: Calendar, c: WorldClock, withHour = true) => `${formatDate(cal, c.t)}${withHour ? `, ${hourText(c.hour)}` : ''}`

/** Moves a clock on by hours (or back, with a negative number), across midnight into the next or the day before. */
export function addHours(c: WorldClock, hours: number): WorldClock {
  const total = c.hour + hours
  return { t: c.t + Math.floor(total / 24), hour: ((total % 24) + 24) % 24 }
}

/** The world's date with buttons to move it on: shown on the timeline and on Home. */
/** Gone while a GM has turned the feature off for the world. */
export function WorldClockBar(props: { compact?: boolean; hideEmpty?: boolean }) {
  return useFeature('worldclock') ? <WorldClockBarShown {...props} /> : null
}

function WorldClockBarShown({ compact = false, hideEmpty = false }: { compact?: boolean; hideEmpty?: boolean }) {
  const { clock, cal, canSet, set } = useWorldClock()
  const [editing, setEditing] = useState<WorldClock | null>(null)
  if (!clock && (!canSet || hideEmpty)) return null
  if (!clock) {
    return (
      <div className="world-clock empty">
        <CalendarClock size={16} />
        <span className="muted grow">No date set for today in the world.</span>
        <button className="btn sm" onClick={() => setEditing({ t: 0, hour: 8 })}>Set today in the world</button>
        {editing && <ClockEditor value={editing} cal={cal} onChange={setEditing} onSave={() => { set(editing); setEditing(null) }} onCancel={() => setEditing(null)} />}
      </div>
    )
  }
  return (
    <div className={`world-clock ${compact ? 'compact' : ''}`} role="group" aria-label="Today in the world">
      <CalendarClock size={16} />
      <span className="grow"><span className="muted">Today in the world: </span><b>{worldDateText(cal, clock)}</b></span>
      {canSet && !editing && (
        <span className="row" style={{ gap: 4 }}>
          <button className="icon-btn" title="One day back" aria-label="One day back" onClick={() => set({ ...clock, t: clock.t - 1 })}><ChevronLeft size={15} /></button>
          <button className="btn sm" title="One hour later" onClick={() => set(addHours(clock, 1))}>+1 h</button>
          <button className="btn sm" title="Eight hours later (a long rest)" onClick={() => set(addHours(clock, 8))}>+8 h</button>
          <button className="btn sm" title="The next day, in the morning" onClick={() => set({ t: clock.t + 1, hour: 8 })}>Next day</button>
          <button className="btn sm" title="A week later" onClick={() => set({ ...clock, t: clock.t + 7 })}>+7 days</button>
          <button className="icon-btn" title="One day on" aria-label="One day on" onClick={() => set({ ...clock, t: clock.t + 1 })}><ChevronRight size={15} /></button>
          <button className="btn sm" onClick={() => setEditing(clock)}>Set…</button>
        </span>
      )}
      {editing && <ClockEditor value={editing} cal={cal} onChange={setEditing} onSave={() => { set(editing); setEditing(null) }} onCancel={() => setEditing(null)} onClear={() => { set(null); setEditing(null) }} />}
    </div>
  )
}

function ClockEditor({ value, cal, onChange, onSave, onCancel, onClear }: { value: WorldClock; cal: Calendar; onChange: (c: WorldClock) => void; onSave: () => void; onCancel: () => void; onClear?: () => void }) {
  return (
    <div className="world-clock-edit row" style={{ flexWrap: 'wrap', gap: 8, width: '100%' }}>
      <DateField cal={cal} value={value.t} onChange={(t) => onChange({ ...value, t })} />
      <label className="row" style={{ gap: 6 }}>Hour
        <input className="input" type="number" min={0} max={23} style={{ width: 64 }} aria-label="Hour" value={value.hour}
          onChange={(e) => onChange({ ...value, hour: Math.max(0, Math.min(23, Math.round(Number(e.target.value) || 0))) })} />
      </label>
      <button className="btn sm primary" onClick={onSave}>Save</button>
      <button className="btn sm" onClick={onCancel}>Cancel</button>
      {onClear && <button className="btn sm danger" onClick={onClear}>Clear</button>}
    </div>
  )
}
