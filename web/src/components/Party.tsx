import { Eye, Heart, MapPin, Moon, Shield, Star, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { liveBus } from '../lib/bus'
import { askText, confirmDialog } from '../lib/dialog'
import {
  abilityMod, armorClass, characterLevel, longRestPatch, passivePerception, signed, skillBonus, speedText, spellDC, type Sheet,
} from '../lib/sheet'
import { useStore } from '../store'
import type { PartyMember } from '../types'

// The party at a glance, for the GM between sessions or beside the table: hit points, armour class, the passive senses,
// spell slots left, conditions on their tokens and where they stand. Hit points changed here reach the sheet and the tokens.

const passive = (s: Sheet, skill: string) => 10 + skillBonus(s, skill)
const slotsLeft = (s: Sheet) => (s.spellcasting?.slots ?? []).map((x, i) => ({ level: i + 1, left: x.total - x.used, total: x.total })).filter((x) => x.total > 0)

export function PartyView() {
  const wsId = useStore((s) => s.wsId)!
  const navigate = useStore((s) => s.navigate)
  const [party, setParty] = useState<PartyMember[] | null>(null)
  const [err, setErr] = useState('')
  const [sort, setSort] = useState<'name' | 'hp'>('name')

  const reload = () => api.party(wsId).then((p) => { setParty(p); setErr('') }).catch((e) => setErr(e.message))
  useEffect(() => { setParty(null); void reload() }, [wsId])
  // a sheet changed somewhere (a player, the table): read the party again
  useEffect(() => liveBus.on((c) => { if (c.area === 'pages' || c.area === 'tabletop') void reload() }), [wsId])

  const list = useMemo(() => {
    const l = (party ?? []).filter((p) => p.sheet && p.sheet.hp)
    const ratio = (p: PartyMember) => { const h = p.sheet!.hp; return h.max ? (h.current ?? h.max) / h.max : 1 }
    return sort === 'hp' ? [...l].sort((a, b) => ratio(a) - ratio(b)) : l
  }, [party, sort])

  const hp = async (p: PartyMember, sign: 1 | -1) => {
    const raw = await askText(sign === 1 ? `Damage to ${p.title}` : `Healing for ${p.title}`, { label: 'Amount', placeholder: '7', okLabel: sign === 1 ? 'Take damage' : 'Heal' })
    const n = Math.abs(parseInt(raw ?? '', 10))
    if (!n) return
    try { await api.pageHp(p.id, sign * n); await reload() } catch (e: any) { setErr(e.message) }
  }
  const inspire = async (p: PartyMember) => {
    try { await api.patchPage(p.id, { propsPatch: { sheet: { inspiration: !p.sheet!.inspiration } } }); await reload() } catch (e: any) { setErr(e.message) }
  }
  /** A long rest for everyone: the hit points through the tokens too, the rest on the sheets. */
  const restAll = async () => {
    if (!(await confirmDialog('Every character gets their hit points, spell slots and the uses of their features back, and half their hit dice (all of them by the 2024 rules).', { title: 'Long rest for the party', okLabel: 'Rest' }))) return
    try {
      for (const p of list) {
        const s = p.sheet!
        const { ['hp.current']: _hp, ...rest } = longRestPatch(s)
        const missing = s.hp.max - (s.hp.current ?? s.hp.max)
        if (missing > 0) await api.pageHp(p.id, -missing)
        await api.patchPage(p.id, { propsPatch: { sheet: rest } })
      }
      await reload()
    } catch (e: any) { setErr(e.message) }
  }

  const totals = list.reduce((t, p) => ({ cur: t.cur + (p.sheet!.hp.current ?? p.sheet!.hp.max), max: t.max + p.sheet!.hp.max }), { cur: 0, max: 0 })
  return (
    <div className="view party-view">
      <div className="row party-head">
        <h1 className="grow" style={{ margin: 0 }}><Users size={20} /> Party</h1>
        {list.length > 1 && (
          <div className="seg" role="radiogroup" aria-label="Order">
            <button role="radio" aria-checked={sort === 'name'} className={sort === 'name' ? 'on' : ''} onClick={() => setSort('name')}>By name</button>
            <button role="radio" aria-checked={sort === 'hp'} className={sort === 'hp' ? 'on' : ''} onClick={() => setSort('hp')}>Most hurt first</button>
          </div>
        )}
        {list.length > 0 && <button className="btn" onClick={() => void restAll()}><Moon size={14} /> Long rest for everyone</button>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {party === null ? <p className="muted">Loading the party…</p>
        : !list.length ? <p className="muted">No player characters yet. Make a Player character page and add a character sheet to it, and it shows up here.</p>
        : (
          <>
            <p className="muted party-sum">{list.length} {list.length === 1 ? 'character' : 'characters'}, {totals.cur} of {totals.max} hit points in all{list.some((p) => (p.sheet!.hp.current ?? p.sheet!.hp.max) === 0) ? ', someone is down' : ''}.</p>
            <div className="party-grid">
              {list.map((p) => {
                const s = p.sheet!
                const cur = s.hp.current ?? s.hp.max
                const ratio = s.hp.max ? Math.max(0, Math.min(1, cur / s.hp.max)) : 0
                const dc = spellDC(s)
                const slots = slotsLeft(s)
                const hd = (s.hitDice ?? []).reduce((n, d) => n + d.total - d.used, 0)
                return (
                  <article key={p.id} className={`party-card${cur === 0 ? ' down' : ''}`} aria-label={p.title}>
                    <header>
                      {p.portrait ? <img className="ps-portrait" src={p.portrait} alt="" /> : <span className="ps-portrait empty">{p.title.slice(0, 1).toUpperCase()}</span>}
                      <div className="grow" style={{ minWidth: 0 }}>
                        <button className="link party-name" onClick={() => navigate({ type: 'page', id: p.id })}>{p.title}</button>
                        <small className="muted ellipsis">{[characterLevel(s) ? `Level ${characterLevel(s)}` : '', (s.classes ?? []).filter((c) => c.name).map((c) => c.name).join(' / '), p.players.length ? `played by ${p.players.join(', ')}` : ''].filter(Boolean).join(' · ')}</small>
                      </div>
                      <button className={`icon-btn${s.inspiration ? ' on' : ''}`} aria-pressed={!!s.inspiration} aria-label={`Inspiration for ${p.title}`} title={s.inspiration ? 'Has inspiration' : 'Give inspiration'} onClick={() => void inspire(p)}><Star size={15} fill={s.inspiration ? 'currentColor' : 'none'} /></button>
                    </header>
                    <div className="party-hp">
                      <Heart size={13} /><b>{cur}</b><span className="muted">/ {s.hp.max}</span>{(s.hp.temp ?? 0) > 0 && <span className="ps-temp">+{s.hp.temp}</span>}
                      <span className="grow" />
                      <button className="btn sm" aria-label={`Damage ${p.title}`} onClick={() => void hp(p, 1)}>Damage</button>
                      <button className="btn sm" aria-label={`Heal ${p.title}`} onClick={() => void hp(p, -1)}>Heal</button>
                    </div>
                    <div className="tt-hpbar" aria-hidden><span style={{ width: `${ratio * 100}%`, background: ratio > 0.5 ? '#4caf50' : ratio > 0.25 ? '#f1c40f' : '#e74c3c' }} /></div>
                    {cur === 0 && <p className="party-down">Down. Death saves: {s.deathSaves?.ok ?? 0} saved, {s.deathSaves?.fail ?? 0} failed.</p>}
                    <dl className="party-facts">
                      <div><dt><Shield size={12} /> AC</dt><dd>{armorClass(s)}</dd></div>
                      <div><dt><Eye size={12} /> Perception</dt><dd>{passivePerception(s)}</dd></div>
                      <div><dt>Insight</dt><dd>{passive(s, 'insight')}</dd></div>
                      <div><dt>Investigation</dt><dd>{passive(s, 'investigation')}</dd></div>
                      <div><dt>Speed</dt><dd>{speedText(s)}</dd></div>
                      <div><dt>Initiative</dt><dd>{signed(s.initiative ?? abilityMod(s.abilities.dex))}</dd></div>
                      {dc != null && <div><dt>Spell DC</dt><dd>{dc}</dd></div>}
                      {hd > 0 && <div><dt>Hit dice</dt><dd>{hd}</dd></div>}
                    </dl>
                    {slots.length > 0 && <p className="party-slots"><small className="muted">Spell slots left</small> {slots.map((x) => <span key={x.level} className={`party-slot${x.left === 0 ? ' empty' : ''}`} title={`Level ${x.level}`}>{x.level}: {x.left}/{x.total}</span>)}</p>}
                    {(p.conditions.length > 0 || p.effects.length > 0) && (
                      <div className="party-conds" aria-label="Conditions and effects">
                        {p.conditions.map((c) => <span key={c} className="tt-chip">{c}</span>)}
                        {p.effects.map((e) => <span key={e} className="tt-chip effect">{e}</span>)}
                      </div>
                    )}
                    {p.at && <small className="muted party-at"><MapPin size={11} /> {p.at.scene}{p.at.table ? ` (${p.at.table})` : ''}</small>}
                  </article>
                )
              })}
            </div>
          </>
        )}
    </div>
  )
}
