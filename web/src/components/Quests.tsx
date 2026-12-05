import { Flag, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useCan } from '../lib/access'
import { pageSavedBus } from '../lib/bus'
import { alertDialog, askText } from '../lib/dialog'
import { useStore } from '../store'
import { Select } from './Select'

/** The stages a quest goes through; a status written by hand that is none of these counts as active. */
export const QUEST_STATUSES = ['Rumoured', 'Active', 'Done', 'Failed'] as const
type Status = typeof QUEST_STATUSES[number]
const KEYS = ['status', 'giver', 'reward', 'location'] as const

export function questStatus(v: string | null | undefined): Status {
  const s = (v ?? '').trim().toLowerCase()
  if (/^(rumou?r|hook|heard|lead)/.test(s)) return 'Rumoured'
  if (/^(done|complete|finished|solved|won)/.test(s)) return 'Done'
  if (/^(fail|lost|abandon|dropped)/.test(s)) return 'Failed'
  return 'Active'
}

/**
 * Every quest of the world (pages of the special page type Quest), by how far along it is: rumoured, active, done or failed.
 * The status, who gave it, the reward and where it leads are fields of the quest's page; the status can be changed here.
 */
export function QuestsView() {
  const pages = useStore((s) => s.data.pages)
  const wsId = useStore((s) => s.wsId)!
  const navigate = useStore((s) => s.navigate)
  const canPages = useCan('pages')
  const quests = useMemo(() => pages.filter((p) => p.type === 'quest'), [pages])
  const [fields, setFields] = useState<Record<string, Record<string, string | null>>>({})
  const [tick, setTick] = useState(0)
  const ids = quests.map((q) => q.id).join(',')
  useEffect(() => {
    if (!quests.length) { setFields({}); return }
    let alive = true
    api.pageFields(wsId, quests.map((q) => q.id), [...KEYS]).then((f) => alive && setFields(f)).catch(() => {})
    return () => { alive = false }
  }, [wsId, ids, tick])
  useEffect(() => pageSavedBus.on(() => setTick((t) => t + 1)), [])

  const [shownDone, setShownDone] = useState(false)
  const lanes = QUEST_STATUSES.filter((s) => shownDone || (s !== 'Done' && s !== 'Failed'))
  const byStatus = (s: Status) => quests.filter((q) => questStatus(fields[q.id]?.status) === s).sort((a, b) => b.updatedAt - a.updatedAt)
  const finished = quests.filter((q) => ['Done', 'Failed'].includes(questStatus(fields[q.id]?.status))).length

  const setStatus = async (id: string, status: Status) => {
    setFields((f) => ({ ...f, [id]: { ...f[id], status } }))
    try { await api.patchPage(id, { propsPatch: { data: { status } } }) } catch (e: any) { alertDialog(e.message); setTick((t) => t + 1) }
  }
  const add = async () => {
    const title = await askText('New quest', { label: 'What is it called?', placeholder: 'The missing lighthouse keeper', okLabel: 'Create' })
    if (!title?.trim()) return
    await useStore.getState().createPage({ title: title.trim(), type: 'quest', props: { data: { status: 'Active' } } })
  }

  return (
    <div className="view quests">
      <div className="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <h1 className="grow" style={{ marginTop: 0 }}><Flag size={26} style={{ verticalAlign: -3 }} /> Quest log</h1>
        {finished > 0 && <button className="btn sm" aria-pressed={shownDone} onClick={() => setShownDone(!shownDone)}>{shownDone ? 'Hide finished' : `Show finished (${finished})`}</button>}
        {canPages && <button className="btn sm primary" onClick={add}><Plus size={14} /> New quest</button>}
      </div>
      <p className="muted">A quest is a page of the special page type Quest. Its status, who gave it, the reward and where it leads are fields at its side.</p>
      {!quests.length ? (
        <div className="muted">No quests yet.{canPages ? ' Make one with New quest, or make a page a quest with the type picker above its title.' : ''}</div>
      ) : (
        <div className="quest-lanes">
          {lanes.map((s) => {
            const list = byStatus(s)
            return (
              <section key={s} className={`quest-lane ${s.toLowerCase()}`} aria-label={s}>
                <h2>{s} <span className="muted">{list.length}</span></h2>
                {list.map((q) => {
                  const f = fields[q.id] ?? {}
                  return (
                    <div key={q.id} className="quest-card">
                      <a className="quest-title" data-page-id={q.id} onClick={(e) => navigate({ type: 'page', id: q.id }, { newTab: e.ctrlKey || e.metaKey })}>{q.title || 'Untitled'}</a>
                      {f.giver && <div className="muted">Given by {f.giver}</div>}
                      {f.location && <div className="muted">At {f.location}</div>}
                      {f.reward && <div>Reward: {f.reward}</div>}
                      {!!q.todos && <div className="muted">{q.todos} open {q.todos === 1 ? 'todo' : 'todos'}</div>}
                      {canPages && (q.level === undefined || q.level === 'edit') && (
                        <Select value={s} onChange={(v) => setStatus(q.id, v as Status)} title="Status">
                          {QUEST_STATUSES.map((x) => <option key={x} value={x}>{x}</option>)}
                        </Select>
                      )}
                    </div>
                  )
                })}
                {!list.length && <div className="muted quest-none">None</div>}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
