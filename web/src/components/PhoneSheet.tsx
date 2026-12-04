import { Backpack, Dices, Heart, Moon, Shield, Sparkles, Swords, Zap } from 'lucide-react'
import { useState } from 'react'
import { askText } from '../lib/dialog'
import { rollLocal, type LocalRoll } from '../lib/dice'
import { useRules } from '../lib/pack'
import {
  ABILITIES, FEATURE_GROUPS, SKILLS, abilityMod, characterLevel, initiativeBonus, longRestPatch, passivePerception, proficiency, rollsIn, saveBonus, signed,
  skillBonus, speedText, spellAttack, spellDC, usesLeft, usesOf, armorClass, type Ability, type Feature, type FeatureGroup, type Sheet,
} from '../lib/sheet'

// A character sheet made for a phone: the numbers that matter in play at the top, the rest behind five tabs, and every
// check, save, attack and spell a button big enough for a thumb. Away from the table the dice are rolled right here; at the
// table they go to the table chat. Advantage and disadvantage are a switch, since a phone has no Shift key.

export type PhoneRoll = (expr: string, label: string) => void
type Tab = 'checks' | 'actions' | 'spells' | 'gear' | 'rest'
type Mode = '' | 'adv' | 'dis'
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'checks', label: 'Checks', icon: <Dices size={16} /> },
  { id: 'actions', label: 'Actions', icon: <Swords size={16} /> },
  { id: 'spells', label: 'Spells', icon: <Sparkles size={16} /> },
  { id: 'gear', label: 'Gear', icon: <Backpack size={16} /> },
  { id: 'rest', label: 'Rest', icon: <Moon size={16} /> },
]
const GROUP: Record<FeatureGroup, string> = { actions: 'Actions', bonus: 'Bonus actions', reactions: 'Reactions', traits: 'Features and traits', legendary: 'Legendary actions' }
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())
const bonus = (n: number) => `${n >= 0 ? '+' : '-'}${Math.abs(n)}`

export function PhoneSheet({ sheet, name, portrait, set, roll, onHp, onFullSheet }: {
  sheet: Sheet; name: string; portrait?: string
  /** changes fields of the sheet by path; missing for people who may only look */
  set?: (patch: Record<string, unknown>) => void
  /** sends a roll to the table; without it the dice are rolled on this phone */
  roll?: PhoneRoll
  /** at the table the hit points are the token's: a change goes there instead of to the sheet */
  onHp?: (damage: number) => void
  onFullSheet?: () => void
}) {
  const an = useRules().abilities
  const [tab, setTab] = useState<Tab>(() => { try { return (localStorage.getItem('ps-tab') as Tab) || 'checks' } catch { return 'checks' } })
  const [mode, setMode] = useState<Mode>('')
  const [rolls, setRolls] = useState<LocalRoll[]>([])
  const pick = (t: Tab) => { setTab(t); try { localStorage.setItem('ps-tab', t) } catch { /* private window */ } }

  const level = characterLevel(sheet)
  const cur = sheet.hp.current ?? sheet.hp.max
  const temp = sheet.hp.temp ?? 0
  const ratio = sheet.hp.max ? Math.max(0, Math.min(1, cur / sheet.hp.max)) : 0
  const slots = sheet.spellcasting?.slots ?? []
  const pact = sheet.spellcasting?.pact
  const spells = sheet.spellList ?? []
  const items = sheet.inventory ?? []

  /** Any roll: a d20 roll takes the advantage switch along, which then goes back to normal. */
  const doRoll = (expr: string, label: string, d20 = false) => {
    const full = d20 && mode ? `${expr} ${mode}` : expr
    if (d20) setMode('')
    if (roll) { roll(full, label); return }
    const r = rollLocal(full, label)
    if (r) setRolls((l) => [r, ...l].slice(0, 6))
  }
  const check = (n: number, label: string) => doRoll(`1d20${bonus(n)}`, label, true)

  /** Damage takes temporary hit points first; healing stops at the maximum. */
  const hurt = (n: number) => {
    if (onHp) { onHp(n); return }
    if (n > 0) { const fromTemp = Math.min(temp, n); set?.({ 'hp.temp': temp - fromTemp, 'hp.current': Math.max(0, cur - (n - fromTemp)) }) }
    else set?.({ 'hp.current': Math.min(sheet.hp.max, cur - n), ...(cur === 0 ? { deathSaves: { ok: 0, fail: 0 } } : {}) })
  }
  const askHp = async (sign: 1 | -1) => {
    const raw = await askText(sign === 1 ? 'Damage taken' : 'Healing received', { label: 'Amount', placeholder: '7', okLabel: sign === 1 ? 'Take damage' : 'Heal' })
    const n = Math.abs(parseInt(raw ?? '', 10))
    if (n) hurt(sign * n)
  }
  const useFeature = (g: FeatureGroup, i: number) => set?.({ [`features.${g}`]: sheet.features[g].map((x, k) => (k === i ? { ...x, used: (x.used ?? 0) + 1 } : x)) })
  const deaths = sheet.deathSaves ?? { ok: 0, fail: 0 }
  const can = !!set || !!onHp

  return (
    <div className="ps" aria-label={`${name} character sheet`}>
      <header className="ps-head">
        {portrait ? <img className="ps-portrait" src={portrait} alt="" /> : <span className="ps-portrait empty">{name.slice(0, 1).toUpperCase()}</span>}
        <div className="ps-who">
          <b>{name}</b>
          <small className="muted">{[level ? `Level ${level}` : '', (sheet.classes ?? []).filter((c) => c.name).map((c) => `${c.name}${(sheet.classes ?? []).length > 1 ? ` ${c.level}` : ''}`).join(' / '), sheet.species].filter(Boolean).join(' · ')}</small>
        </div>
        {onFullSheet && <button className="btn sm" onClick={onFullSheet}>Full sheet</button>}
      </header>

      <section className="ps-vitals" aria-label="Hit points and defences">
        <div className="ps-hp">
          <div className="ps-hp-num"><Heart size={14} /> <b>{cur}</b><span className="muted"> / {sheet.hp.max}</span>{temp > 0 && <span className="ps-temp"> +{temp}</span>}</div>
          <div className="tt-hpbar" aria-hidden><span style={{ width: `${ratio * 100}%`, background: ratio > 0.5 ? '#4caf50' : ratio > 0.25 ? '#f1c40f' : '#e74c3c' }} /></div>
          {can && <div className="ps-hp-btns"><button className="btn" onClick={() => void askHp(1)}>Damage</button><button className="btn" onClick={() => void askHp(-1)}>Heal</button></div>}
        </div>
        <div className="ps-stats">
          <span className="ps-stat"><Shield size={13} /><b>{armorClass(sheet)}</b><small>AC</small></span>
          <button className="ps-stat" aria-label={`Roll initiative ${signed(initiativeBonus(sheet))}`} onClick={() => check(initiativeBonus(sheet), 'Initiative')}><Zap size={13} /><b>{signed(initiativeBonus(sheet))}</b><small>Initiative</small></button>
          <span className="ps-stat"><b>{speedText(sheet)}</b><small>Speed</small></span>
          <span className="ps-stat"><b>{signed(proficiency(sheet))}</b><small>Proficiency</small></span>
          <span className="ps-stat"><b>{passivePerception(sheet)}</b><small>Passive Perception</small></span>
          {set && <button className={`ps-stat${sheet.inspiration ? ' on' : ''}`} aria-pressed={!!sheet.inspiration} onClick={() => set({ inspiration: !sheet.inspiration })}><b>{sheet.inspiration ? '★' : '☆'}</b><small>{sheet.ruleset === '5e-2024' ? 'Heroic Inspiration' : 'Inspiration'}</small></button>}
        </div>
        {cur === 0 && (
          <div className="ps-death" role="group" aria-label="Death saves">
            <b>Death saves</b>
            <span>Successes {[0, 1, 2].map((i) => <button key={i} className={`cs-bubble${i < deaths.ok ? ' on' : ''}`} aria-label={`Success ${i + 1}`} disabled={!set} onClick={() => set?.({ deathSaves: { ...deaths, ok: i + 1 === deaths.ok ? i : i + 1 } })} />)}</span>
            <span>Failures {[0, 1, 2].map((i) => <button key={i} className={`cs-bubble fail${i < deaths.fail ? ' on' : ''}`} aria-label={`Failure ${i + 1}`} disabled={!set} onClick={() => set?.({ deathSaves: { ...deaths, fail: i + 1 === deaths.fail ? i : i + 1 } })} />)}</span>
            <button className="btn sm" onClick={() => doRoll('1d20', 'Death save', true)}>Roll a death save</button>
          </div>
        )}
      </section>

      <div className="ps-mode" role="radiogroup" aria-label="Next d20 roll">
        {([['', 'Normal'], ['adv', 'Advantage'], ['dis', 'Disadvantage']] as const).map(([m, l]) => (
          <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{l}</button>
        ))}
      </div>

      <nav className="ps-tabs" role="tablist" aria-label="Parts of the sheet">
        {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => pick(t.id)}>{t.icon}<span>{t.label}</span></button>)}
      </nav>

      <div className="ps-body" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
        {tab === 'checks' && (
          <>
            <div className="ps-abilities">
              {ABILITIES.map((a) => (
                <div key={a} className="ps-ab">
                  <button className="ps-ab-check" aria-label={`${an[a].short} check ${signed(abilityMod(sheet.abilities[a]))}`} onClick={() => check(abilityMod(sheet.abilities[a]), `${an[a].short} check`)}>
                    <small>{an[a].short}</small><b>{signed(abilityMod(sheet.abilities[a]))}</b><span className="muted">{sheet.abilities[a]}</span>
                  </button>
                  <button className={`ps-ab-save${sheet.profs?.saves.includes(a) ? ' prof' : ''}`} aria-label={`${an[a].short} save ${signed(saveBonus(sheet, a))}`} onClick={() => check(saveBonus(sheet, a), `${an[a].short} save`)}>Save {signed(saveBonus(sheet, a))}</button>
                </div>
              ))}
            </div>
            <ul className="ps-list" aria-label="Skills">
              {Object.entries(SKILLS).map(([k, ab]) => {
                const p = sheet.profs?.skills[k]
                return (
                  <li key={k}><button className="ps-row" aria-label={`${title(k)} ${signed(skillBonus(sheet, k))}${p === 'e' ? ', expertise' : p ? ', proficient' : ''}`} onClick={() => check(skillBonus(sheet, k), `${title(k)} check`)}>
                    <span className={`ps-prof${p ? ' on' : ''}`} aria-label={p === 'e' ? 'expertise' : p ? 'proficient' : 'not proficient'}>{p === 'e' ? '◆' : p ? '●' : '○'}</span>
                    <span className="grow">{title(k)} <small className="muted">{an[ab as Ability].short}</small></span><b>{signed(skillBonus(sheet, k))}</b>
                  </button></li>
                )
              })}
            </ul>
          </>
        )}

        {tab === 'actions' && (
          <>
            {FEATURE_GROUPS.every((g) => !sheet.features[g].length) && <p className="muted">No attacks or features on this sheet yet. Add them with Full sheet.</p>}
            {(['actions', 'bonus', 'reactions', 'traits', 'legendary'] as const).map((g) => sheet.features[g].length > 0 && (
              <section key={g} className="ps-group">
                <h4>{GROUP[g]}</h4>
                {sheet.features[g].map((f, i) => <FeatureRow key={i} f={f} canUse={!!set} onUse={() => useFeature(g, i)} check={check} doRoll={doRoll} />)}
              </section>
            ))}
          </>
        )}

        {tab === 'spells' && (
          <>
            {spellDC(sheet) != null && (
              <div className="ps-stats">
                <span className="ps-stat"><b>{spellDC(sheet)}</b><small>Spell save DC</small></span>
                <button className="ps-stat" onClick={() => check(spellAttack(sheet)!, 'Spell attack')}><b>{signed(spellAttack(sheet)!)}</b><small>Spell attack</small></button>
              </div>
            )}
            {(slots.some((s) => s.total > 0) || pact) && (
              <div className="ps-slots" role="group" aria-label="Spell slots">
                {slots.map((sl, i) => sl.total > 0 && (
                  <div key={i} className="ps-slot"><small>Level {i + 1}</small>
                    <span>{Array.from({ length: sl.total }, (_, j) => (
                      <button key={j} className={`tt-pip${j < sl.total - sl.used ? ' on' : ''}`} disabled={!set} aria-label={`Level ${i + 1} slot ${j + 1}, ${j < sl.total - sl.used ? 'ready' : 'spent'}`}
                        onClick={() => set?.({ 'spellcasting.slots': slots.map((x, k) => (k === i ? { ...x, used: j < sl.total - sl.used ? Math.min(sl.total, sl.used + 1) : Math.max(0, sl.used - 1) } : x)) })} />
                    ))}</span>
                  </div>
                ))}
                {pact && (
                  <div className="ps-slot"><small>Pact, level {pact.level}</small>
                    <span>{Array.from({ length: pact.total }, (_, j) => (
                      <button key={j} className={`tt-pip${j < pact.total - pact.used ? ' on' : ''}`} disabled={!set} aria-label={`Pact slot ${j + 1}, ${j < pact.total - pact.used ? 'ready' : 'spent'}`}
                        onClick={() => set?.({ 'spellcasting.pact': { ...pact, used: j < pact.total - pact.used ? Math.min(pact.total, pact.used + 1) : Math.max(0, pact.used - 1) } })} />
                    ))}</span>
                  </div>
                )}
              </div>
            )}
            {spells.length > 0 ? [...new Set(spells.map((s) => s.level))].sort((a, b) => a - b).map((lv) => (
              <section key={lv} className="ps-group">
                <h4>{lv === 0 ? 'Cantrips' : `Level ${lv}`}</h4>
                <ul className="ps-list">
                  {spells.filter((s) => s.level === lv).map((s, i) => (
                    <li key={i} className="ps-row static">
                      <span className="grow">{s.name}</span>
                      {lv > 0 && (s.always ? <small className="muted">always</small> : s.prepared ? <small className="ps-tag">prepared</small> : null)}
                      {lv > 0 && set && ((slots[lv - 1]?.total ?? 0) > 0 || (pact && pact.level >= lv)) && ((() => {
                        // a slot of the spell's level, else a Pact Magic slot (they are all of the pact's level)
                        const own = slots[lv - 1] && slots[lv - 1].total - slots[lv - 1].used > 0
                        const usePact = !own && !!pact && pact.level >= lv && pact.total - pact.used > 0
                        return <button className="btn sm" disabled={!own && !usePact} aria-label={`Cast ${s.name}`}
                          onClick={() => set(usePact ? { 'spellcasting.pact': { ...pact!, used: pact!.used + 1 } } : { 'spellcasting.slots': slots.map((x, k) => (k === lv - 1 ? { ...x, used: Math.min(x.total, x.used + 1) } : x)) })}>Cast</button>
                      })()
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )) : sheet.spells ? <p className="ps-pre">{sheet.spells}</p> : <p className="muted">No spells on this sheet.</p>}
          </>
        )}

        {tab === 'gear' && (
          <>
            {items.length ? (
              <ul className="ps-list" aria-label="Inventory">
                {items.map((it, i) => (
                  <li key={i} className="ps-row static">
                    <span className={`ps-prof${it.equipped ? ' on' : ''}`} title={it.equipped ? 'Equipped' : 'Carried'}>{it.equipped ? '●' : '○'}</span>
                    <span className="grow">{it.name}{it.qty > 1 ? ` ×${it.qty}` : ''}{it.note ? <small className="muted"> {it.note}</small> : null}</span>
                    {it.charges && (
                      <span className="ps-charges">
                        <small>{it.charges.max - it.charges.used}/{it.charges.max}</small>
                        {set && <button className="btn sm" aria-label={`Use a charge of ${it.name}`} disabled={it.charges.used >= it.charges.max} onClick={() => set({ inventory: items.map((x, k) => (k === i && x.charges ? { ...x, charges: { ...x.charges, used: x.charges.used + 1 } } : x)) })}>Use</button>}
                      </span>
                    )}
                    {set && it.qty > 1 && /potion|ration|arrow|bolt|torch|dart/i.test(it.name) && (
                      <button className="btn sm" aria-label={`Use one ${it.name}`} onClick={() => set({ inventory: items.map((x, k) => (k === i ? { ...x, qty: x.qty - 1 } : x)) })}>−1</button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nothing carried yet.</p>}
            {sheet.currency && (
              <div className="ps-coins" aria-label="Coins">
                {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((c) => <span key={c}><b>{sheet.currency![c]}</b><small>{c}</small></span>)}
              </div>
            )}
          </>
        )}

        {tab === 'rest' && (
          <>
            {(sheet.hitDice ?? []).length > 0 && (
              <section className="ps-group">
                <h4>Hit dice</h4>
                <p className="muted">On a short rest, spend hit dice to heal: each heals its roll plus your Constitution modifier.</p>
                {(sheet.hitDice ?? []).map((d, i) => (
                  <div key={i} className="ps-row static">
                    <span className="grow">d{d.sides}: {d.total - d.used} of {d.total} left</span>
                    {can && <button className="btn sm" disabled={d.used >= d.total || cur >= sheet.hp.max} onClick={() => {
                      const r = rollLocal(`1d${d.sides}${bonus(abilityMod(sheet.abilities.con))}`, `Hit die d${d.sides}`)
                      if (!r) return
                      const heal = Math.max(0, r.total)
                      setRolls((l) => [r, ...l].slice(0, 6))
                      set?.({ hitDice: (sheet.hitDice ?? []).map((x, k) => (k === i ? { ...x, used: x.used + 1 } : x)), ...(onHp ? {} : { 'hp.current': Math.min(sheet.hp.max, cur + heal) }) })
                      if (onHp && heal) onHp(-heal)
                    }}>Spend one</button>}
                  </div>
                ))}
              </section>
            )}
            {set && (
              <section className="ps-group">
                <h4>Long rest</h4>
                <p className="muted">Full hit points, every spell slot back, half the hit dice back, and uses of features again.</p>
                <button className="btn primary" onClick={() => {
                  const uses = Object.fromEntries(FEATURE_GROUPS.filter((g) => sheet.features[g].some((f) => f.used)).map((g) => [`features.${g}`, sheet.features[g].map((f) => ({ ...f, used: 0 }))]))
                  set({ ...longRestPatch(sheet), ...uses })
                  if (onHp && cur < sheet.hp.max) onHp(-(sheet.hp.max - cur))
                }}><Moon size={14} /> Take a long rest</button>
              </section>
            )}
          </>
        )}
      </div>

      {rolls.length > 0 && (
        <div className="ps-rolls" aria-live="polite" aria-label="Rolls">
          {rolls.map((r, i) => (
            <div key={rolls.length - i} className={`ps-roll${i === 0 ? ' last' : ''}${r.crit ? ` ${r.crit}` : ''}`}>
              <span className="grow">{r.label || r.expr}<small className="muted"> {r.expr} [{r.dice.join(', ')}{r.dropped !== undefined ? `, not ${r.dropped}` : ''}]</small></span>
              <b>{r.total}</b>
            </div>
          ))}
          <button className="btn ghost sm" onClick={() => setRolls([])}>Clear</button>
        </div>
      )}
    </div>
  )
}

function FeatureRow({ f, canUse, onUse, check, doRoll }: { f: Feature; canUse: boolean; onUse: () => void; check: (n: number, label: string) => void; doRoll: (expr: string, label: string) => void }) {
  const r = rollsIn(f.text)
  const left = usesLeft(f)
  return (
    <details className="ps-feature">
      <summary>
        <b className="grow">{f.name}</b>
        {f.usage?.type === 'recharge' && <small className="muted">Recharge {f.usage.min}{f.usage.min < 6 ? '-6' : ''}</small>}
        {left != null && <small className="muted">{left}/{usesOf(f)} left</small>}
      </summary>
      <div className="ps-feature-rolls">
        {r.attack != null && <button className="btn" onClick={(e) => { e.preventDefault(); check(r.attack!, `${f.name}, attack`) }}>To hit {signed(r.attack)}</button>}
        {r.damage.map((d, j) => <button key={j} className="btn" onClick={(e) => { e.preventDefault(); doRoll(d.expr, `${f.name}, ${d.type ? `${d.type} damage` : 'damage'}`) }}>{d.expr}{d.type ? ` ${d.type}` : ''}</button>)}
        {left != null && canUse && <button className="btn" disabled={left <= 0} onClick={(e) => { e.preventDefault(); onUse() }}>Use</button>}
      </div>
      <p>{f.text}</p>
    </details>
  )
}
