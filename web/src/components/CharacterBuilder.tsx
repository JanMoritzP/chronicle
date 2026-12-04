import { Check, ChevronLeft, ChevronRight, Dices, Plus, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  buildCharacter, CLASS_PICKS, CLASSES, classSkillCount, expertiseCount, extraSkillCount, finalScores, grantedSkills, kitsOf, languagesOf, LANGUAGES, levelOnePicks, pickProblems, POINT_BUDGET,
  POINT_COST, pointsSpent, problems, rollScores, spellPicks, STANDARD_ARRAY, startingGold, suggestedScores, targetLevel, type Choices, type FeaturesAt, type Ruleset,
} from '../lib/builder'
import { useLibrary } from '../lib/library'
import { classFeaturesGained } from '../lib/classFeatures'
import { featuresAt, open5eClass } from './LevelUpPanel'
import type { LibraryEntry } from '../types'
import { api } from '../api'
import { preferEdition } from '../lib/library'
import type { ClassSpell } from '../types'
import { classDef, homebrewCatalog, loadHomebrew, type HomebrewOption, type RulesCategory } from '../lib/homebrew'
import { useStore } from '../store'
import { HomebrewDialog } from './Homebrew'
import { ABILITIES, abilityMod, characterSpeedText, initiativeBonus, proficiency, signed, SKILLS, type Ability, type Sheet } from '../lib/sheet'
import { useRules } from '../lib/pack'
import { Select } from './Select'
import { LibraryInput } from './LibraryInput'

// Making a character step by step, for a person page. Each step shows only what has to be decided there, says what the
// choice does, and the last step shows the finished sheet's numbers before anything is written to the page.

type Method = 'standard' | 'points' | 'roll' | 'manual'
const titleCase = (s: string) => s.replace(/\b\w+/g, (w) => (w === 'of' || w === 'and' ? w : w[0].toUpperCase() + w.slice(1)))

export function CharacterBuilder({ ruleset, name, onCreate, onClose }: { ruleset: Ruleset; name: string; onCreate: (sheet: Sheet) => void; onClose: () => void }) {
  const rules = useRules()
  const an = rules.abilities
  const [stepId, setStepId] = useState('Class')
  const [reached, setReached] = useState<string[]>(['Class'])
  const setStep = (id: string) => { setStepId(id); setReached((r) => (r.includes(id) ? r : [...r, id])); setFilter('') }
  const [method, setMethod] = useState<Method>('standard')
  const [rolled, setRolled] = useState<number[]>([])
  const [c, setC] = useState<Choices>({
    ruleset, name, classId: '', speciesId: '', backgroundId: '',
    base: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, bonus: {}, skills: [], alignment: '',
  })
  const set = (patch: Partial<Choices>) => setC((x) => ({ ...x, ...patch }))
  // homebrew classes, species and backgrounds of the world and of the libraries sit next to the rules' own
  const pages = useStore((s) => s.data.pages)
  const canMake = useStore((s) => s.user?.role !== 'viewer')
  const [homebrew, setHomebrew] = useState<HomebrewOption[]>([])
  const [making, setMaking] = useState<RulesCategory | null>(null)
  useEffect(() => { let live = true; loadHomebrew(pages).then((h) => live && setHomebrew(h)).catch(() => {}); return () => { live = false } }, [])
  const cat = useMemo(() => homebrewCatalog(ruleset, homebrew), [ruleset, homebrew])
  /** Where a choice that is not the builder's own comes from: "Homebrew · this world", "Open5e · Tome of Heroes". */
  const origin = (id: string) => {
    const h = homebrew.find((x) => x.id === id)
    if (!h) return null
    return <span className="hb-from" title={h.guessed ? 'It has no rules for the builder yet: these are worked out from its page. Set them on its page.' : undefined}>{h.kind === 'open5e' ? 'Open5e' : 'Homebrew'} · {h.from}{h.guessed ? ' · rules guessed' : ''}</span>
  }
  // the lists grow long with Open5e and homebrew; a name filter keeps them usable
  const [filter, setFilter] = useState('')
  const shown = <T extends { id: string; name: string }>(list: T[], chosen: string) => {
    const q = filter.trim().toLowerCase()
    return q ? list.filter((x) => x.id === chosen || x.name.toLowerCase().includes(q) || (homebrew.find((h) => h.id === x.id)?.from ?? '').toLowerCase().includes(q)) : list
  }
  const filterBox = (count: number, label: string) => count > 12 && (
    <input className="input cb-filter" type="search" aria-label={`Filter ${label}`} placeholder={`Filter ${count} ${label} by name or book`} value={filter} onChange={(e) => setFilter(e.target.value)} />
  )
  const cls = cat.classes.find((x) => x.id === c.classId)
  const species = cat.species.find((s) => s.id === c.speciesId)
  const bg = cat.backgrounds.find((b) => b.id === c.backgroundId)
  const granted = grantedSkills(c, cat)
  const scores = finalScores(c, cat)
  const issues = problems(c, cat)
  // above level 1 the class's features of each level come from the library's class and subclass entries, when it has them
  const level = targetLevel(c)
  const index = useLibrary((s) => s.index)
  const [entries, setEntries] = useState<{ cls: LibraryEntry | null; sub: LibraryEntry | null }>({ cls: null, sub: null })
  const subclassName = c.options?.subclass?.trim() ?? ''
  useEffect(() => {
    setEntries({ cls: null, sub: null })
    if (level <= 1 || !cls || !CLASSES.some((k) => k.id === cls.id)) return
    let live = true
    Promise.all([open5eClass(index, cls.name, ruleset).catch(() => null), subclassName ? open5eClass(index, subclassName, ruleset, cls.name).catch(() => null) : Promise.resolve(null)])
      .then(([e, s]) => live && setEntries({ cls: e, sub: s }))
    return () => { live = false }
  }, [level > 1, cls?.id, subclassName, index, ruleset])
  const found = useMemo<FeaturesAt | undefined>(() => (entries.cls || entries.sub
    ? (l, sub) => [...(entries.cls ? featuresAt(entries.cls, l) : []), ...(entries.sub && sub ? featuresAt(entries.sub, l) : [])].map((f) => ({ name: f.name, text: f.detail && !/^\d+$/.test(f.detail) ? `${cls?.name} level ${l}: ${f.detail}.\n${f.text}` : f.text }))
    : undefined), [entries, cls?.name])
  const preview = useMemo(() => (issues.length ? null : buildCharacter(c, cat, found)), [c, cat, issues.length, found])

  useEffect(() => { const on = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on) }, [onClose])

  const pickClass = (id: string) => {
    const k = cat.classes.find((x) => x.id === id)!
    // the scores follow the class until the person places them by hand
    set({ classId: id, skills: [], expertise: [], spells: undefined, kit: undefined, options: keepOptions('species'), ...(method === 'standard' && !c.classId ? { base: suggestedScores(k) } : {}) })
  }
  /** The picks that belong to the class (kept when the species changes) or to the species and background (kept when the class changes). */
  const keepOptions = (of: 'class' | 'species') => Object.fromEntries(Object.entries(c.options ?? {}).filter(([k]) => CLASS_PICKS.includes(k) === (of === 'class')))
  const picks = levelOnePicks(c, cat)
  const langs = languagesOf(c, cat)
  const extraCount = extraSkillCount(c, cat)
  const exCount = expertiseCount(c)
  const spellCount = spellPicks(c, cat)

  // the class's spells from the library, for the spells step; an empty library leaves the class's suggestions on the sheet
  const [library, setLibrary] = useState<ClassSpell[] | null>(null)
  // an Eldritch Knight or Arcane Trickster chooses from the wizard's list
  const spellClass = spellCount && (spellCount.cantrips || spellCount.spells) ? (/eldritch knight|arcane trickster/i.test(c.options?.subclass ?? '') ? 'Wizard' : cls?.name ?? '') : ''
  const maxSpell = spellCount?.maxLevel ?? 1
  const [allSpells, setAllSpells] = useState<ClassSpell[] | null>(null)
  useEffect(() => {
    setAllSpells(null)
    if (!spellClass) return
    let live = true
    api.librarySpells(spellClass).then((s) => live && setAllSpells(preferEdition(s, ruleset))).catch(() => live && setAllSpells([]))
    return () => { live = false }
  }, [spellClass, ruleset])
  const arcanum = spellCount?.arcanum ?? []
  useEffect(() => setLibrary(allSpells && allSpells.filter((x) => x.level <= maxSpell)), [allSpells, maxSpell])
  // spells above the levels the character can cast (the level was lowered) are not chosen any more
  const chosenSpells = (c.spells ?? []).filter((s) => s.level <= maxSpell || arcanum.includes(s.level))
  const counted = (s: { level: number }) => s.level >= 1 && s.level <= maxSpell
  // a Mystic Arcanum level is done with one spell, or when the library has none of that level
  const arcanumDone = arcanum.every((l) => !(allSpells ?? []).some((s) => s.level === l) || chosenSpells.filter((s) => s.level === l).length === 1)
  const available = (lvl: 0 | 1) => (library ?? []).filter((s) => (lvl ? s.level >= 1 : s.level === 0)).length
  const need = { cantrips: Math.min(spellCount?.cantrips ?? 0, available(0)), spells: Math.min(spellCount?.spells ?? 0, available(1)) }
  const spellsDone = !!library && (!library.length || (chosenSpells.filter((s) => s.level === 0).length === need.cantrips && chosenSpells.filter(counted).length === need.spells && arcanumDone))

  const scoresDone = ABILITIES.every((a) => c.base[a] >= 3) && (ruleset !== '5e-2024' || !bg?.abilities?.length || !!c.bonus.spread || (!!c.bonus.plus2 && !!c.bonus.plus1 && c.bonus.plus1 !== c.bonus.plus2))
  const classSkills = classSkillCount(c, cat)
  const skillsDone = !!cls && c.skills.length === classSkills && (c.extraSkills ?? []).length === extraCount && (c.expertise ?? []).length === exCount

  // ---- the steps ----
  const classStep = (
    <>
    {filterBox(cat.classes.length, 'classes')}
    <div className="cb-cards" role="radiogroup" aria-label="Class">
      {shown(cat.classes, c.classId).map((k) => (
        <button key={k.id} role="radio" aria-checked={c.classId === k.id} className={`cb-card${c.classId === k.id ? ' on' : ''}`} onClick={() => pickClass(k.id)}>
          <b>{k.name}</b>
          {origin(k.id)}
          <span className="muted">d{k.die} hit die · {k.primary.map((a) => an[a].name).join(' and ')}{k.spell ? ' · casts spells' : ''}</span>
          {(() => { const f = (CLASSES.some((x) => x.id === k.id) ? classFeaturesGained(k.name, 1, ruleset) : k.features)[0]; return <small>{f ? `${f.name}: ${f.text}` : 'No features yet'}</small> })()}
        </button>
      ))}
      {canMake && <button className="cb-card hb-new" onClick={() => setMaking('class')}><Plus size={16} /><b>New class</b><small>Make a class of your own, right here.</small></button>}
    </div>
    <div className="cb-row cb-level">
      <label className="cb-field">Level
        <input className="input" type="number" min={1} max={20} aria-label="Level" value={level} onChange={(e) => set({ level: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
      </label>
      <p className="muted cb-hint">{level > 1 ? `Built at level 1 and levelled up to ${level}: average hit points, the subclass at its level, ability score improvements on the class's main scores${cls && !CLASSES.some((k) => k.id === cls.id) ? '' : ', and the class features the library has'}. Choose the spells above level 1 on the sheet.` : 'Most games start at level 1. A higher level is reached by levelling up from there.'}</p>
    </div>
    </>
  )
  const speciesStep = (
    <>
    {filterBox(cat.species.length, 'species')}
    <div className="cb-cards" role="radiogroup" aria-label="Species">
      {shown(cat.species, c.speciesId).map((s) => (
        <button key={s.id} role="radio" aria-checked={c.speciesId === s.id} className={`cb-card${c.speciesId === s.id ? ' on' : ''}`} onClick={() => set({ speciesId: s.id, bonus: { ...c.bonus, free: [] }, options: keepOptions('class'), languages: [], extraSkills: [], expertise: [] })}>
          <b>{s.name}</b>
          {origin(s.id)}
          <span className="muted">{s.size}, speed {s.speed} ft{s.darkvision ? `, darkvision ${s.darkvision} ft` : ''}</span>
          {s.asi && <small>{Object.entries(s.asi).map(([a, n]) => `${an[a as Ability].short} +${n}`).join(', ')}{s.freeAsi ? `, and +1 to two others` : ''}</small>}
          <small>{s.traits.map((t) => t.name).join(', ') || (s.asi ? 'Versatile: +1 to every score' : 'No traits')}</small>
        </button>
      ))}
      {canMake && <button className="cb-card hb-new" onClick={() => setMaking('species')}><Plus size={16} /><b>New species</b><small>Make a species of your own, right here.</small></button>}
    </div>
    </>
  )
  const backgroundStep = (
    <>
    {filterBox(cat.backgrounds.length, 'backgrounds')}
    <div className="cb-cards" role="radiogroup" aria-label="Background">
      {shown(cat.backgrounds, c.backgroundId).map((b) => (
        <button key={b.id} role="radio" aria-checked={c.backgroundId === b.id} className={`cb-card${c.backgroundId === b.id ? ' on' : ''}`} onClick={() => set({ backgroundId: b.id, skills: c.skills.filter((s) => !b.skills.includes(s)), bonus: { ...c.bonus, plus2: undefined, plus1: undefined }, languages: [], extraSkills: [], expertise: [] })}>
          <b>{b.name}</b>
          {origin(b.id)}
          <span className="muted">{b.skills.map(titleCase).join(' and ')}</span>
          {b.abilities && <small>Raises {b.abilities.map((a) => an[a].short).join(', ')}; feat: {b.feat}</small>}
          <small>{b.tools}</small>
        </button>
      ))}
      {canMake && <button className="cb-card hb-new" onClick={() => setMaking('background')}><Plus size={16} /><b>New background</b><small>Make a background of your own, right here.</small></button>}
    </div>
    </>
  )

  const placeArray = (a: Ability, v: number) => {
    // swapping keeps every number of the array used once
    const other = ABILITIES.find((x) => x !== a && c.base[x] === v)
    set({ base: { ...c.base, [a]: v, ...(other ? { [other]: c.base[a] } : {}) } })
  }
  const pool = method === 'roll' ? rolled : STANDARD_ARRAY
  const abilitiesStep = (
    <div className="cb-abilities">
      <div className="seg" role="group" aria-label="How to find the scores">
        {([['standard', 'Standard array'], ['points', 'Point buy'], ['roll', 'Roll 4d6'], ['manual', 'Type them']] as const).map(([m, label]) => (
          <button key={m} className={method === m ? 'on' : ''} onClick={() => {
            setMethod(m)
            if (m === 'standard') set({ base: cls ? suggestedScores(cls) : Object.fromEntries(ABILITIES.map((a, i) => [a, STANDARD_ARRAY[i]])) as Record<Ability, number> })
            if (m === 'points') set({ base: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } })
            if (m === 'roll') { const r = rollScores().sort((x, y) => y - x); setRolled(r); const order = cls ? [...new Set<Ability>([...cls.primary, 'con', 'dex', ...ABILITIES])] : [...ABILITIES]; set({ base: Object.fromEntries(order.map((a, i) => [a, r[i]])) as Record<Ability, number> }) }
          }}>{label}</button>
        ))}
      </div>
      <p className="muted cb-hint">
        {method === 'standard' && 'Six numbers, 15, 14, 13, 12, 10 and 8, each used once. They start on what your class needs most; pick a number to swap two scores.'}
        {method === 'points' && `Every score starts at 8. Spend ${POINT_BUDGET} points; higher scores cost more. ${POINT_BUDGET - pointsSpent(c.base)} left.`}
        {method === 'roll' && <>Four six-sided dice for each score, the lowest left out: {rolled.join(', ')}. <button className="btn ghost sm" onClick={() => setMethod('manual')}>Place them by hand</button></>}
        {method === 'manual' && 'Type the scores your table agreed on (3 to 20).'}
      </p>
      <div className="cb-scores">
        {ABILITIES.map((a) => {
          const bonus = scores[a] - c.base[a]
          return (
            <div key={a} className={`cb-score${cls?.primary.includes(a) ? ' key' : ''}`}>
              <b title={an[a].name}>{an[a].short}</b>
              {(method === 'standard' || method === 'roll') && (
                <Select className="input cb-pick" title={an[a].name} value={String(c.base[a])} onChange={(v) => placeArray(a, Number(v))}>
                  {[...new Set(pool)].map((v) => <option key={v} value={String(v)}>{v}</option>)}
                </Select>
              )}
              {method === 'points' && (
                <span className="cb-step">
                  <button className="btn ghost sm square" aria-label={`Lower ${an[a].name}`} disabled={c.base[a] <= 8} onClick={() => set({ base: { ...c.base, [a]: c.base[a] - 1 } })}>−</button>
                  <span aria-label={an[a].name}>{c.base[a]}</span>
                  <button className="btn ghost sm square" aria-label={`Raise ${an[a].name}`} disabled={c.base[a] >= 15 || pointsSpent({ ...c.base, [a]: c.base[a] + 1 }) > POINT_BUDGET} onClick={() => set({ base: { ...c.base, [a]: c.base[a] + 1 } })}>+</button>
                </span>
              )}
              {method === 'manual' && <input type="number" min={3} max={20} aria-label={an[a].name} value={c.base[a]} onChange={(e) => set({ base: { ...c.base, [a]: Math.max(3, Math.min(20, Number(e.target.value) || 3)) } })} />}
              <span className="cb-final">{scores[a]}{bonus ? <small> (+{bonus})</small> : null}</span>
              <span className="muted">{signed(abilityMod(scores[a]))}</span>
            </div>
          )
        })}
      </div>
      {method === 'points' && <p className="muted cb-hint">Costs: {Object.entries(POINT_COST).map(([s, n]) => `${s}: ${n}`).join(', ')}</p>}
      {ruleset === '5e-2024' && bg?.abilities && (
        <div className="cb-bonus" role="group" aria-label="What the background raises">
          <b>Your {bg.name.toLowerCase()} background raises {bg.abilities.map((a) => an[a].name).join(', ')}</b>
          <label className="tt-check"><input type="checkbox" checked={!!c.bonus.spread} onChange={(e) => set({ bonus: { ...c.bonus, spread: e.target.checked } })} />One point to each of the three</label>
          {!c.bonus.spread && (
            <div className="cb-row">
              <span>+2 to</span>{bg.abilities.map((a) => <button key={a} className={`btn sm${c.bonus.plus2 === a ? ' primary' : ''}`} onClick={() => set({ bonus: { ...c.bonus, plus2: a, plus1: c.bonus.plus1 === a ? undefined : c.bonus.plus1 } })}>{an[a].short}</button>)}
              <span>+1 to</span>{bg.abilities.map((a) => <button key={a} disabled={c.bonus.plus2 === a} className={`btn sm${c.bonus.plus1 === a ? ' primary' : ''}`} onClick={() => set({ bonus: { ...c.bonus, plus1: a } })}>{an[a].short}</button>)}
            </div>
          )}
        </div>
      )}
      {ruleset === '5e' && species?.freeAsi && (
        <div className="cb-bonus" role="group" aria-label="Two more scores">
          <b>As a {species.name.toLowerCase()}, raise two more scores by 1</b>
          <div className="cb-row">{ABILITIES.filter((a) => !species.asi?.[a]).map((a) => {
            const on = (c.bonus.free ?? []).includes(a)
            return <button key={a} className={`btn sm${on ? ' primary' : ''}`} onClick={() => set({ bonus: { ...c.bonus, free: on ? (c.bonus.free ?? []).filter((x) => x !== a) : [...(c.bonus.free ?? []), a].slice(-2) } })}>{an[a].short}</button>
          })}</div>
        </div>
      )}
    </div>
  )

  const choosable = cls ? (cls.skills.from === 'any' ? Object.keys(SKILLS) : cls.skills.from) : []
  const proficient = [...granted, ...c.skills, ...(c.extraSkills ?? [])].filter((k, i, a) => a.indexOf(k) === i)
  const extraFrom = () => [ruleset === '5e' && species?.id === 'half-elf' && 'Skill Versatility', ruleset === '5e-2024' && species?.id === 'human' && 'Skillful', (bg?.feat === 'Skilled' || c.options?.originFeat === 'Skilled') && 'the Skilled feat'].filter(Boolean).join(', ')
  const skillsStep = cls && (
    <div>
      <p className="muted cb-hint">As a {cls.name.toLowerCase()}, choose {classSkills}{classSkills > cls.skills.count ? ' (one for Primal Knowledge)' : ''}. {granted.length ? `You already have ${granted.map(titleCase).join(', ')} from your ${[bg && 'background', species?.skills?.length && 'species'].filter(Boolean).join(' and ')}.` : ''}</p>
      <div className="cb-skills">
        {Object.keys(SKILLS).map((k) => {
          const has = granted.includes(k), picked = c.skills.includes(k), allowed = choosable.includes(k) && !has
          const bonus = abilityMod(scores[SKILLS[k]]) + (has || picked ? 2 : 0)
          return (
            <label key={k} className={`cb-skill${has ? ' granted' : ''}${!allowed && !has ? ' off' : ''}`}>
              <input type="checkbox" checked={has || picked} disabled={has || !allowed || (!picked && c.skills.length >= classSkills)} onChange={(e) => set({ skills: e.target.checked ? [...c.skills, k] : c.skills.filter((x) => x !== k), ...(e.target.checked ? {} : { expertise: (c.expertise ?? []).filter((x) => x !== k) }) })} />
              <span className="grow">{titleCase(k)} <small className="muted">{an[SKILLS[k]].short}</small></span>
              <b>{signed(bonus)}</b>
            </label>
          )
        })}
      </div>
      {extraCount > 0 && (
        <div className="cb-bonus" role="group" aria-label="Skills of your own">
          <b>Choose {extraCount} more skill{extraCount === 1 ? '' : 's'} of your own <span className="muted">({extraFrom()})</span></b>
          <div className="cb-row">{Object.keys(SKILLS).filter((k) => !granted.includes(k) && !c.skills.includes(k)).map((k) => {
            const on = (c.extraSkills ?? []).includes(k)
            return <button key={k} className={`btn sm${on ? ' primary' : ''}`} aria-pressed={on} disabled={!on && (c.extraSkills ?? []).length >= extraCount} onClick={() => set({ extraSkills: on ? (c.extraSkills ?? []).filter((x) => x !== k) : [...(c.extraSkills ?? []), k], expertise: on ? (c.expertise ?? []).filter((x) => x !== k) : c.expertise })}>{titleCase(k)}</button>
          })}</div>
        </div>
      )}
      {exCount > 0 && (
        <div className="cb-bonus" role="group" aria-label="Expertise">
          <b>Expertise: double your proficiency bonus for {exCount} of your skills</b>
          <div className="cb-row">{proficient.map((k) => {
            const on = (c.expertise ?? []).includes(k)
            return <button key={k} className={`btn sm${on ? ' primary' : ''}`} aria-pressed={on} disabled={!on && (c.expertise ?? []).length >= exCount} onClick={() => set({ expertise: on ? (c.expertise ?? []).filter((x) => x !== k) : [...(c.expertise ?? []), k] })}>{titleCase(k)}</button>
          })}</div>
          {!proficient.length && <span className="muted">Choose your skills first.</span>}
        </div>
      )}
    </div>
  )

  // ---- level 1 picks and languages
  const choicesStep = (
    <div className="cb-choices">
      {picks.map((p) => {
        const value = c.options?.[p.id] ?? ''
        const choose = (v: string) => set({ options: { ...(c.options ?? {}), [p.id]: v } })
        const typed = p.free && value && !p.options.some((o) => o.value === value)
        return (
          <section key={p.id} className="cb-pick-group" aria-label={p.label}>
            <h4>{p.label}{p.default && !value ? <span className="muted"> · {p.options.find((o) => o.value === p.default)?.label ?? p.default} unless you choose another</span> : null}</h4>
            <p className="muted cb-hint">{p.hint}</p>
            <div className="cb-cards small" role="radiogroup" aria-label={p.label}>
              {p.options.map((o) => {
                const on = (value || p.default) === o.value
                return (
                  <button key={o.value} role="radio" aria-checked={on} className={`cb-card${on ? ' on' : ''}`} onClick={() => choose(o.value)}>
                    <b>{o.label}</b>
                    {o.text && <small>{o.text}</small>}
                  </button>
                )
              })}
            </div>
            {p.free && <input className={`input cb-free${typed ? ' on' : ''}`} aria-label={`${p.label} by name`} placeholder="Or type its name" value={typed ? value : ''} onChange={(e) => choose(e.target.value)} />}
          </section>
        )
      })}
      {langs.open > 0 && (
        <section className="cb-pick-group" aria-label="Languages">
          <h4>Languages</h4>
          <p className="muted cb-hint">You speak {langs.known.join(' and ') || 'no language yet'}. Choose {langs.open} more ({(c.languages ?? []).length} chosen).</p>
          <div className="cb-row">{LANGUAGES.filter((l) => !langs.known.includes(l)).map((l) => {
            const on = (c.languages ?? []).includes(l)
            return <button key={l} className={`btn sm${on ? ' primary' : ''}`} aria-pressed={on} disabled={!on && (c.languages ?? []).length >= langs.open} onClick={() => set({ languages: on ? (c.languages ?? []).filter((x) => x !== l) : [...(c.languages ?? []), l] })}>{l}</button>
          })}</div>
        </section>
      )}
    </div>
  )

  // ---- spells from the class's list
  const toggleSpell = (s: ClassSpell) => {
    const on = chosenSpells.some((x) => x.name === s.name && x.level === s.level)
    set({ spells: on ? chosenSpells.filter((x) => !(x.name === s.name && x.level === s.level)) : [...chosenSpells, { name: s.name, level: s.level, key: s.key }] })
  }
  /** "level 1 spells", or "spells of level 1 to 3" when the character casts higher ones */
  const spellWords = maxSpell > 1 ? `spells of level 1 to ${maxSpell}` : 'level 1 spells'
  const spellSection = (lvl: 0 | 1, max: number) => {
    const list = (library ?? []).filter((s) => (lvl ? s.level >= 1 : s.level === 0))
    const count = chosenSpells.filter((s) => (lvl ? counted(s) : s.level === 0)).length
    if (!max) return null
    const levels = lvl ? [...new Set(list.map((s) => s.level))].sort((a, b) => a - b) : [0]
    const name = lvl ? (maxSpell > 1 ? `Spells of level 1 to ${maxSpell}` : 'Level 1 spells') : 'Cantrips'
    return (
      <section className="cb-pick-group" aria-label={name}>
        <h4>{lvl && spellCount?.book ? 'Spells for your spellbook' : name} <span className="muted">· {count} of {max}</span></h4>
        {levels.map((l) => (
          <div key={l}>
            {lvl && levels.length > 1 ? <h5 className="muted">Level {l}</h5> : null}
            <div className="cb-skills">
              {list.filter((s) => s.level === l).map((s) => {
                const on = chosenSpells.some((x) => x.name === s.name && x.level === s.level)
                return (
                  <label key={s.key} className={`cb-skill${!on && count >= max ? ' off' : ''}`}>
                    <input type="checkbox" checked={on} disabled={!on && count >= max} onChange={() => toggleSpell(s)} />
                    <span className="grow" data-lib-key={s.key}>{s.name} <small className="muted">{[s.school, s.ritual && 'ritual', s.concentration && 'concentration'].filter(Boolean).join(' · ')}</small></span>
                  </label>
                )
              })}
            </div>
          </div>
        ))}
      </section>
    )
  }
  const spellsStep = cls && spellCount && (
    <div>
      {library == null ? <p className="muted">Loading the {cls.name.toLowerCase()} spells…</p>
        : !library.length ? <p className="muted cb-hint">The library has no {cls.name.toLowerCase()} spells yet, so the sheet starts with suggested ones you can change there. The owner can download the library in Library.</p>
          : <>
            <p className="muted cb-hint">
              {spellCount.book
                ? `A wizard writes ${spellCount.spells} ${spellWords} in their spellbook and prepares some of them each day on the sheet.`
                : spellCount.prepares ? `A ${cls.name.toLowerCase()} prepares ${spellCount.spells} ${spellWords}; you can change them after a long rest.` : `A ${cls.name.toLowerCase()} knows ${spellCount.spells} ${spellWords}.`}
              {' '}Click a name on the sheet later to read the spell.
            </p>
            {spellSection(0, need.cantrips)}
            {spellSection(1, need.spells)}
            {arcanum.map((l) => {
              const list = (allSpells ?? []).filter((s) => s.level === l)
              const mine = chosenSpells.find((s) => s.level === l)
              if (!list.length) return null
              return (
                <section key={l} className="cb-pick-group" aria-label={`Mystic Arcanum (level ${l})`}>
                  <h4>Mystic Arcanum (level {l}) <span className="muted">· cast once a long rest without a slot</span></h4>
                  <div className="cb-skills" role="radiogroup" aria-label={`Mystic Arcanum (level ${l})`}>
                    {list.map((s) => {
                      const on = mine?.name === s.name
                      return (
                        <label key={s.key} className="cb-skill">
                          <input type="radio" name={`arcanum-${l}`} checked={on} onChange={() => set({ spells: [...chosenSpells.filter((x) => x.level !== l), { name: s.name, level: s.level, key: s.key }] })} />
                          <span className="grow" data-lib-key={s.key}>{s.name} <small className="muted">{s.school}</small></span>
                        </label>
                      )
                    })}
                  </div>
                </section>
              )
            })}
          </>}
    </div>
  )

  // ---- equipment: a kit or gold
  const kitId = c.kit || 'kit'
  const finalMods = Object.fromEntries(ABILITIES.map((a) => [a, abilityMod(scores[a])])) as Record<Ability, number>
  const equipmentStep = cls && (
    <div>
      <p className="muted cb-hint">Start with a ready kit, or take gold and buy your own gear from the equipment list with your GM.</p>
      <div className="cb-cards" role="radiogroup" aria-label="Equipment">
        {kitsOf(cls, ruleset).map((k) => {
          const ac = k.ac(finalMods)
          return (
            <button key={k.id} role="radio" aria-checked={kitId === k.id} className={`cb-card${kitId === k.id ? ' on' : ''}`} onClick={() => set({ kit: k.id })}>
              <b>{k.id === 'kit' ? 'The usual kit' : k.label.split(':')[0]}</b>
              <span className="muted">Armor class {ac.value} ({ac.note})</span>
              <small>{k.kit.map((i) => (i.qty && i.qty > 1 ? `${i.qty} ${i.name.toLowerCase()}` : i.name)).join(', ')}{k.gold ? `, ${k.gold} gp` : ''}</small>
            </button>
          )
        })}
        <button role="radio" aria-checked={kitId === 'gold'} className={`cb-card${kitId === 'gold' ? ' on' : ''}`} onClick={() => set({ kit: 'gold' })}>
          <b>Gold: {startingGold(c)} gp</b>
          <span className="muted">Buy your own equipment</span>
          <small>{ruleset === '5e-2024' ? 'The class’s gold and the background’s 50 gp, in place of both kits.' : 'The average starting wealth of the class, in place of the class and background equipment.'}</small>
        </button>
      </div>
    </div>
  )

  const finishStep = (
    <div className="cb-finish">
      <div className="cb-row">
        <label className="cb-field">Name<input className="input" value={c.name} placeholder="Aria Thornwood" onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="cb-field">Alignment<LibraryInput className="input" label="Alignment" categories={['alignment']} value={c.alignment ?? ''} placeholder="Neutral good" onChange={(v) => set({ alignment: v })} /></label>
      </div>
      {issues.length > 0 && <ul className="cb-issues">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
      {preview && (
        <div className="cb-summary" aria-label="The finished character">
          <h3>{preview.name}</h3>
          <p className="muted">Level {level} {species?.name.toLowerCase()} {cls?.name.toLowerCase()}, {bg?.name.toLowerCase()}</p>
          <div className="cb-stats">
            <span><b>{preview.hp.max}</b>hit points</span>
            <span><b>{preview.ac.value}</b>armor class<small>{preview.ac.note}</small></span>
            <span><b>{characterSpeedText(preview)}</b>speed</span>
            <span><b>{signed(initiativeBonus(preview))}</b>initiative</span>
            <span><b>{signed(proficiency(preview))}</b>proficiency</span>
          </div>
          <div className="cb-stats">{ABILITIES.map((a) => <span key={a}><b>{preview.abilities[a]}</b>{an[a].short} {signed(abilityMod(preview.abilities[a]))}</span>)}</div>
          <p><b>Saves:</b> {preview.profs!.saves.map((a) => an[a].name).join(', ')}. <b>Skills:</b> {Object.keys(preview.profs!.skills).map(titleCase).join(', ')}.</p>
          {(preview.profs!.armor || preview.profs!.weapons) && <p><b>Training:</b> {[preview.profs!.armor, preview.profs!.weapons].filter(Boolean).join('; ')}.</p>}
          {preview.classes?.[0]?.subclass && <p><b>{picks.find((p) => p.id === 'subclass')?.label ?? 'Subclass'}:</b> {preview.classes[0].subclass}.</p>}
          <p><b>Features:</b> {preview.features.traits.map((f) => f.name).join(', ')}.</p>
          <p><b>Languages:</b> {preview.languages}.</p>
          <p><b>Gear:</b> {preview.inventory!.length ? preview.inventory!.map((i) => (i.qty > 1 ? `${i.qty} ${i.name.toLowerCase()}` : i.name.toLowerCase())).join(', ') : 'none'}{preview.currency?.gp ? `; ${preview.currency.gp} gp` : ''}.</p>
          {preview.spellcasting?.ability && <p><b>Spells:</b> {an[preview.spellcasting.ability].name}; {(preview.spellcasting.slots[0]?.total ?? 0) || 'no'} first-level slots.{preview.spellList?.length ? ` ${preview.spellList.map((x) => x.name).join(', ')}.` : ' A starting list is on the sheet to change.'}</p>}
        </div>
      )}
    </div>
  )

  // the steps this character needs: the picks, spells and equipment steps only when there is something to choose
  const steps: { id: string; done: boolean; body: React.ReactNode }[] = [
    { id: 'Class', done: !!cls, body: classStep },
    { id: 'Species', done: !!species, body: speciesStep },
    { id: 'Background', done: !!bg, body: backgroundStep },
    { id: 'Abilities', done: scoresDone, body: abilitiesStep },
    { id: 'Skills', done: skillsDone, body: skillsStep },
    ...(picks.length || langs.open ? [{ id: 'Choices', done: !pickProblems(c, cat).length, body: choicesStep }] : []),
    ...(spellClass ? [{ id: 'Spells', done: spellsDone, body: spellsStep }] : []),
    ...(cls ? [{ id: 'Equipment', done: true, body: equipmentStep }] : []),
    { id: 'Finish', done: !issues.length, body: finishStep },
  ]
  const step = Math.max(0, steps.findIndex((s) => s.id === stepId))
  const canNext = steps[step].done
  const body = steps[step].body
  return (
    <div className="overlay dialog-overlay" onMouseDown={onClose}>
      <div className="dialog cb" role="dialog" aria-modal="true" aria-label="Build a character" onMouseDown={(e) => e.stopPropagation()}>
        <header className="cb-head">
          <div>
            <h2>Build a character</h2>
            <span className="muted">{ruleset === '5e-2024' ? 'D&D 5e, 2024 rules' : 'D&D 5e, 2014 rules'}, level 1. Level up from the sheet afterwards.</span>
          </div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </header>
        <ol className="cb-steps">
          {steps.map((s, i) => {
            const was = reached.includes(s.id) && i !== step
            return (
              <li key={s.id}><button className={`${i === step ? 'on' : ''}${s.done && was ? ' done' : ''}`} disabled={i > 0 && !steps.slice(0, i).every((x) => x.done)} onClick={() => setStep(s.id)}>
                <span className="cb-num">{s.done && was ? <Check size={12} /> : i + 1}</span>{s.id}
              </button></li>
            )
          })}
        </ol>
        <div className="cb-body">{body}</div>
        <footer className="cb-foot">
          <span className="muted cb-sofar">{[cls?.name, species?.name, bg?.name].filter(Boolean).join(' · ') || 'Nothing chosen yet'}</span>
          {step > 0 && <button className="btn" onClick={() => setStep(steps[step - 1].id)}><ChevronLeft size={14} /> Back</button>}
          {step < steps.length - 1
            ? <button className="btn primary" disabled={!canNext} onClick={() => setStep(steps[step + 1].id)}>Next <ChevronRight size={14} /></button>
            : <button className="btn primary" disabled={!preview} onClick={() => preview && onCreate(preview)}><Dices size={14} /> Create the character</button>}
        </footer>
        {making && <HomebrewDialog category={making} ruleset={ruleset} onClose={() => setMaking(null)} onDone={(m) => {
          const category = making
          setMaking(null)
          if (!m.rules) return
          const opt: HomebrewOption = { id: m.pageId ? `page:${m.pageId}` : `lib:${m.key}`, category, name: m.name, rules: m.rules, from: m.pageId ? 'this world' : 'a library', pageId: m.pageId, libKey: m.key }
          setHomebrew((h) => [...h, opt])
          // what was just made is chosen
          if (category === 'class') set({ classId: opt.id, skills: [], expertise: [], spells: undefined, kit: undefined, options: keepOptions('species'), ...(method === 'standard' && !c.classId ? { base: suggestedScores(classDef(opt.id, m.name, m.rules)) } : {}) })
          if (category === 'species') set({ speciesId: opt.id, bonus: { ...c.bonus, free: [] }, options: keepOptions('class'), languages: [], extraSkills: [], expertise: [] })
          if (category === 'background') set({ backgroundId: opt.id, bonus: { ...c.bonus, plus2: undefined, plus1: undefined }, languages: [], extraSkills: [], expertise: [] })
        }} />}
      </div>
    </div>
  )
}
