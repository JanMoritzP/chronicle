import { CalendarDays, Check, HelpCircle, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api'
import { useCan } from '../lib/access'
import { liveBus } from '../lib/bus'
import { alertDialog } from '../lib/dialog'
import { usePrefs } from '../lib/prefs'
import { useStore } from '../store'
import { useFeature } from '../lib/useFeature'
import type { Answer, NextSession } from '../types'

const pad = (n: number) => String(n).padStart(2, '0')
/** ms ⇄ the value of a datetime-local field, in local time */
const toLocal = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
const fromLocal = (v: string) => (v ? new Date(v).getTime() : NaN)

export const whenText = (ms: number) => new Date(ms).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

/** "in 3 days", "tomorrow", "in 5 hours", "today", or "2 days ago" for a date that passed. */
export function fromNow(ms: number, now = Date.now()): string {
  const day = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
  const days = Math.round((day(ms) - day(now)) / 86_400_000)
  if (days === 0) {
    const h = Math.round((ms - now) / 3_600_000)
    return h > 1 ? `today, in ${h} hours` : h >= 0 ? 'today' : 'earlier today'
  }
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  return days > 0 ? `in ${days} days` : `${-days} days ago`
}

export function useNextSession() {
  const wsId = useStore((s) => s.wsId)
  const plan = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.settings?.nextSession ?? null)
  const canPlan = useCan('sessions')
  const save = (next: NextSession | null) => { if (wsId) useStore.getState().setWorldSettings(wsId, { nextSession: next }).catch((e) => alertDialog(e.message)) }
  return { wsId, plan, canPlan, save }
}

type Answers = { userId: string; username: string; answers: Record<string, Answer> }[]

/** Everyone's answers about the proposed dates, kept up to date when someone answers. */
function useAnswers(wsId: string | null, on: boolean) {
  const [rows, setRows] = useState<Answers>([])
  useEffect(() => {
    if (!wsId || !on) return
    const load = () => api.nextAnswers(wsId).then(setRows).catch(() => {})
    load()
    return liveBus.on((c) => { if (c.area === 'answers') load() })
  }, [wsId, on])
  return [rows, setRows] as const
}

const ICON: Record<Answer, React.ReactNode> = { yes: <Check size={13} />, maybe: <HelpCircle size={13} />, no: <X size={13} /> }
const WORD: Record<Answer, string> = { yes: 'Can come', maybe: 'Maybe', no: 'Can not come' }

/** The next game: when, a line about it, and, while no date is fixed, the dates proposed with who can come. */
/** Gone while a GM has turned the feature off for the world. */
export function NextSessionPanel(props: { compact?: boolean }) {
  return useFeature('nextsession') ? <NextSessionPanelShown {...props} /> : null
}

function NextSessionPanelShown({ compact = false }: { compact?: boolean }) {
  const { wsId, plan, canPlan, save } = useNextSession()
  const me = useStore((s) => s.user?.id)
  const prefs = usePrefs((s) => s.prefs)
  const [editing, setEditing] = useState(false)
  const [at, setAt] = useState('')
  const [note, setNote] = useState('')
  const [option, setOption] = useState('')
  const options = plan?.options ?? []
  const [rows, setRows] = useAnswers(wsId, options.length > 0)
  if (!plan && !canPlan) return null

  const start = () => { setAt(plan?.at ? toLocal(plan.at) : ''); setNote(plan?.note ?? ''); setEditing(true) }
  const base: NextSession = plan ?? { at: null, note: '', options: [] }
  const answer = async (o: number, v: Answer) => {
    const mine = prefs?.answers[String(o)] === v ? null : v
    await usePrefs.getState().answer(o, mine).catch((e) => alertDialog(e.message))
    const name = useStore.getState().user?.username ?? ''
    setRows((r) => {
      const others = r.filter((x) => x.userId !== me)
      const answers = { ...(r.find((x) => x.userId === me)?.answers ?? {}) }
      if (mine) answers[String(o)] = mine; else delete answers[String(o)]
      return me ? [...others, { userId: me, username: name, answers }] : r
    })
  }

  return (
    <section className={`next-session ${compact ? 'compact' : ''}`} aria-label="Next session">
      <div className="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <CalendarDays size={16} style={{ alignSelf: 'center' }} />
        <b>Next session</b>
        {plan?.at
          ? <span className="grow">{whenText(plan.at)} <span className="muted">({fromNow(plan.at)})</span></span>
          : <span className="grow muted">{options.length ? 'Not fixed yet: say which dates you can make.' : 'No date yet.'}</span>}
        {canPlan && !editing && <button className="btn sm" onClick={start}>{plan ? 'Change' : 'Plan it'}</button>}
      </div>
      {plan?.note && !editing && <div className="next-note">{plan.note}</div>}

      {editing && (
        <div className="next-edit">
          <label className="field"><span>Date and time</span>
            <input className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>
          <label className="field grow"><span>A line for everyone</span>
            <input className="input" maxLength={300} placeholder="At Sam's, bring snacks. We start in the Sunken Temple." value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm primary" onClick={() => { const t = fromLocal(at); save({ ...base, at: Number.isFinite(t) ? t : null, note: note.trim() }); setEditing(false) }}>Save</button>
            <button className="btn sm" onClick={() => setEditing(false)}>Cancel</button>
            {plan && <button className="btn sm danger" onClick={() => { save(null); setEditing(false) }}>Clear</button>}
          </div>
        </div>
      )}

      {(options.length > 0 || (canPlan && !plan?.at && editing)) && (
        <div className="next-poll">
          {options.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Dates proposed</div>}
          {[...options].sort((a, b) => a - b).map((o) => {
            const who = (v: Answer) => rows.filter((r) => r.answers[String(o)] === v).map((r) => r.username)
            const mine = prefs?.answers[String(o)]
            return (
              <div key={o} className="poll-row">
                <span className="grow">{whenText(o)}</span>
                <span className="poll-who" title={(['yes', 'maybe', 'no'] as Answer[]).map((v) => `${WORD[v]}: ${who(v).join(', ') || 'nobody'}`).join('\n')}>
                  <b>{who('yes').length}</b> can come{who('maybe').length ? <>, {who('maybe').length} maybe</> : null}
                </span>
                <span className="seg" role="group" aria-label={`Your answer for ${whenText(o)}`}>
                  {(['yes', 'maybe', 'no'] as Answer[]).map((v) => (
                    <button key={v} className={mine === v ? 'on' : ''} aria-pressed={mine === v} title={WORD[v]} aria-label={WORD[v]} onClick={() => answer(o, v)}>{ICON[v]}</button>
                  ))}
                </span>
                {canPlan && <>
                  <button className="btn sm" title="Make this the date of the next session" onClick={() => save({ ...base, at: o, options: [] })}>Pick</button>
                  <button className="icon-btn" title="Take this date away" aria-label="Take this date away" onClick={() => save({ ...base, options: options.filter((x) => x !== o) })}><Trash2 size={13} /></button>
                </>}
              </div>
            )
          })}
        </div>
      )}
      {canPlan && !plan?.at && (
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <input className="input" type="datetime-local" aria-label="A date to propose" value={option} onChange={(e) => setOption(e.target.value)} />
          <button className="btn sm" disabled={!option || options.length >= 8} onClick={() => { const t = fromLocal(option); if (Number.isFinite(t) && !options.includes(t)) save({ ...base, options: [...options, t] }); setOption('') }}><Plus size={13} /> Propose this date</button>
        </div>
      )}
    </section>
  )
}
