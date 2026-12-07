import { Heart, Link2, Shield, Swords, Unlink } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { heightOf, inTemplate, tokenDistance } from '../tabletop/grid'
import { coverOf } from '../tabletop/cover'
import { useStore } from '../store'
import { isLightSource, sendTable, useTable, type ChatMsg, type Combatant, type RollJson, type Token } from '../tabletop/state'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { PagePicker } from './PagePicker'
import { MacroBar, addToSessionNotes, draftRecap, saveMessageAsMacro } from './TableMacros'
import { macroLineOf, noteLineOf } from '../lib/macro'
import { useRules } from '../lib/pack'
import { Select } from './Select'
import { lightItems } from '../lib/lightitems'
import { LightFields } from './TableLight'
import { SheetCard, catchRoll, loadSheet, useSheet, type AttackKit } from './TableSheet'
import { PhoneSheet } from './PhoneSheet'
import { useNarrow } from '../lib/useNarrow'
import { armorClass, walkSpeed } from '../lib/sheet'
import { speedNow } from '../lib/systems'
import { HpBar } from './HpBar'
import { parseLoot } from '../tabletop/loot'

const VALUED = new Set(['Clumsy', 'Doomed', 'Drained', 'Dying', 'Enfeebled', 'Frightened', 'Sickened', 'Slowed', 'Stunned', 'Stupefied', 'Wounded'])
interface Effect { id: string; until?: 'turn'; name: string; rounds: number | null; ac?: number; attack?: string; save?: string; from?: string; concentration?: boolean; condition?: string }
const PRESETS: Record<string, Omit<Effect, 'id'>> = {
  Bless: { name: 'Bless', rounds: 10, attack: '+1d4', save: '+1d4', concentration: true },
  Bane: { name: 'Bane', rounds: 10, attack: '-1d4', save: '-1d4', concentration: true },
  'Shield of Faith': { name: 'Shield of Faith', rounds: 100, ac: 2, concentration: true },
  Haste: { name: 'Haste', rounds: 10, ac: 2, concentration: true },
}
const modsText = (e: Effect) => [e.ac ? `${e.ac > 0 ? '+' : ''}${e.ac} AC` : '', e.attack ? `${e.attack} attacks` : '', e.save ? `${e.save} saves` : ''].filter(Boolean).join(', ')

/** Spells and conditions that last a number of rounds and change armor class, attack rolls or saves. */
const effectsOf = (t: Token) => (t.data.effects ?? []) as Effect[]

function Effects({ token, can }: { token: Token; can: boolean }) {
  const effects = (token.data.effects ?? []) as Effect[]
  const [name, setName] = useState('')
  const [rounds, setRounds] = useState('')
  const [ac, setAc] = useState('')
  const [preset, setPreset] = useState('')
  const [untilTurn, setUntilTurn] = useState(false)
  const [condition, setCondition] = useState('')
  const conditionNames = useRules().conditions
  const caster = ((token.data.conditions ?? []) as string[]).includes('Concentrating')
  const add = (e: Omit<Effect, 'id'>) => sendTable({ t: 'effect.add', id: token.id, effect: { ...e, ...(e.concentration ? { from: token.id } : {}) } })
  if (!can && !effects.length) return null
  return (
    <div className="tt-effects">
      <div className="tt-chips" role="group" aria-label="Effects">
        {effects.map((e) => (
          <span key={e.id} className="tt-chip on" title={modsText(e)}>
            {e.name}{e.rounds != null ? ` (${e.rounds})` : e.until ? ' (until their turn ends)' : ''}{modsText(e) ? ` ${modsText(e)}` : ''}{e.condition && e.condition !== e.name ? `, ${e.condition}` : ''}
            {can && <button className="tt-x" aria-label={`End ${e.name}`} onClick={() => sendTable({ t: 'effect.remove', id: token.id, effectId: e.id })}>×</button>}
          </span>
        ))}
      </div>
      {can && (
        <div className="tt-row">
          <Select className="input tt-type" value={preset} title="Add a spell effect" onChange={(v) => { setPreset(''); if (v && PRESETS[v]) add(PRESETS[v]) }}>
            <option value="">Add a spell effect</option>
            {Object.keys(PRESETS).map((k) => <option key={k} value={k}>{k}</option>)}
          </Select>
          <input className="input" placeholder="Effect" aria-label="Spell effect" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input tt-num" inputMode="numeric" placeholder="Rounds" aria-label="Duration in rounds" value={rounds} onChange={(e) => setRounds(e.target.value.replace(/[^\d]/g, ''))} />
          <input className="input tt-num" inputMode="numeric" placeholder="AC" aria-label="Bonus to armor of the effect" value={ac} onChange={(e) => setAc(e.target.value.replace(/[^\d-]/g, ''))} />
          <button className="btn sm" disabled={!name.trim()} onClick={() => { add({ name: name.trim(), rounds: untilTurn ? null : rounds ? Math.min(999, Number(rounds)) : null, ...(untilTurn ? { until: 'turn' as const } : {}), ...(Number(ac) ? { ac: Math.max(-10, Math.min(10, Number(ac))) } : {}), ...(condition ? { condition } : {}) }); setName(''); setRounds(''); setAc(''); setUntilTurn(false); setCondition('') }}>Apply</button>
          <Select className="input tt-type" value={condition} title="A condition that lasts as long as the effect" onChange={(v) => { setCondition(v); if (v && !name.trim()) setName(v) }}>
            <option value="">No condition</option>
            {conditionNames.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <label className="tt-check"><input type="checkbox" checked={untilTurn} onChange={(e) => setUntilTurn(e.target.checked)} />Until the end of their next turn</label>
          {caster && <small className="muted">Spell effects end when this token stops concentrating.</small>}
        </div>
      )}
    </div>
  )
}

const AREA_NAMES: Record<string, string> = { cone: 'the cone', beam: 'the ray', blast: 'the burst', cube: 'the cube' }
const baseOf = (c: string) => c.replace(/\s+\d+$/, '')
/** What a level of exhaustion does, for the chip's title. The table takes the d20 part off attack rolls and saves by itself. */
export function exhaustionText(level: number, system: string): string {
  if (!level) return 'Click to add a level of exhaustion; each click adds one, a long rest takes one away'
  if (system === '5e-2024') return level >= 6 ? 'Level 6: dies' : `Level ${level}: ${2 * level} less on every d20 test, ${5 * level} feet less speed. Click for one more level`
  const steps = ['disadvantage on ability checks', 'speed halved', 'disadvantage on attack rolls and saving throws', 'hit point maximum halved', 'speed 0', 'dies']
  return `Level ${level}: ${steps.slice(0, level).join(', ')}. Click for one more level`
}

export const rollText = (expr: string, label: string) => sendTable({ t: 'chat', text: `/roll ${expr} ${label}` })

/** Can this person change the hit points, armor class and conditions of the token? */
export function useCanEdit(token: Token) {
  const role = useTable((s) => s.role)
  const settings = useTable((s) => s.settings)
  const you = useTable((s) => s.you)
  return role === 'gm' || (role === 'player' && settings.playersEditOwnStats && !!you && token.owners.includes(you.id))
}

const numberField = (value: number | undefined, commit: (n: number) => void, label: string, min = 0) => (
  <input className="input tt-num" type="number" min={min} aria-label={label} defaultValue={value ?? ''} key={`${label}${value}`}
    onBlur={(e) => { const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n) && n !== value) commit(Math.round(n)) }}
    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
)

export function TokenStats({ token }: { token: Token }) {
  const can = useCanEdit(token)
  const gm = useTable((s) => s.role === 'gm')
  const [amount, setAmount] = useState('')
  const [kind, setKind] = useState('')
  const [marker, setMarker] = useState('')
  // the long list of conditions, markers and spell effects opens on request; what the token has is always shown
  const [more, setMoreState] = useState(() => { try { return localStorage.getItem('tt-conditions-open') === '1' } catch { return false } })
  const setMore = (open: boolean) => { setMoreState(open); try { localStorage.setItem('tt-conditions-open', open ? '1' : '0') } catch { /* private window */ } }
  const damageTypes = useRules().damageTypes
  const auto = useTable((s) => s.settings.automation)
  const hp = token.data.hp as { value?: number; max?: number; temp?: number } | undefined
  const ac = token.data.ac as number | undefined
  const conditions = (token.data.conditions ?? []) as string[]
  const rules = useRules()
  const system = rules.base
  const names = rules.conditions
  const health = typeof token.data.health === 'string' ? token.data.health : ''
  if (!can && !hp && ac == null && !conditions.length && !health) return null
  const stat = (s: Record<string, unknown>) => sendTable({ t: 'token.stat', id: token.id, stat: s })
  const apply = (sign: 1 | -1) => {
    const n = Math.abs(parseInt(amount, 10))
    if (!n) return
    sendTable({ t: 'token.stat', id: token.id, damage: sign * n, ...(sign === 1 && auto?.damage && kind ? { type: kind } : {}) })
    setAmount('')
  }
  const current = (c: string) => conditions.find((x) => baseOf(x) === c)
  const toggle = (c: string) => {
    const have = current(c)
    const rest = conditions.filter((x) => x !== have)
    // Pathfinder's valued conditions go up to 4, 5e exhaustion to 6 (a click raises the level, past the last it goes)
    const exhaustion = system !== 'pf2e' && c === 'Exhaustion'
    const valued = (system === 'pf2e' && VALUED.has(c)) || exhaustion
    if (!have) return stat({ conditions: [...rest, valued ? c + ' 1' : c] })
    const n = Number(/\d+$/.exec(have)?.[0] ?? 1)
    stat({ conditions: valued && n < (exhaustion ? 6 : 4) ? [...rest, c + ' ' + (n + 1)] : rest })
  }
  const ratio = hp && hp.max ? Math.max(0, Math.min(1, (hp.value ?? 0) / hp.max)) : 0
  return (
    <div className="tt-stats">
      {health && !hp && <p className="tt-health" title="The GM keeps the numbers to themselves">Looks <b>{health.toLowerCase()}</b></p>}
      {(hp || can) && (
        <div className="tt-hp">
          <HpBar ratio={ratio} />
          {can ? (
            <div className="tt-row tt-hpfields">
              <label><Heart size={12} /> HP{numberField(hp?.value, (n) => stat({ hp: { value: n } }), 'Hit points', -999)}</label>
              <label>Max{numberField(hp?.max, (n) => stat({ hp: { max: n } }), 'Maximum hit points')}</label>
              <label>Temp{numberField(hp?.temp, (n) => stat({ hp: { temp: n } }), 'Temporary hit points')}</label>
              <label><Shield size={12} /> AC{numberField(ac, (n) => stat({ ac: n }), 'Armor class')}</label>
              <label>Speed{numberField(token.data.speed as number | undefined, (n) => stat({ speed: n }), 'Walking speed')}</label>
              {typeof token.data.speed === 'number' && speedNow(token.data.speed, conditions, token.data.effects as { name?: string }[] | undefined, system) !== token.data.speed && (
                <span className="muted" role="note" aria-label="Speed now">now {speedNow(token.data.speed, conditions, token.data.effects as { name?: string }[] | undefined, system)} ft.</span>
              )}
            </div>
          ) : (
            <div className="tt-facts"><span><Heart size={12} /> {hp?.value ?? 0} / {hp?.max ?? 0}{hp?.temp ? ` (+${hp.temp})` : ''}</span>{ac != null && <span><Shield size={12} /> {ac}</span>}</div>
          )}
          {can && (
            <div className="tt-row">
              <input className="input tt-num" inputMode="numeric" placeholder="Amount" aria-label="Amount of damage or healing" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && apply(1)} />
              <button className="btn sm" onClick={() => apply(1)}>Damage</button>
              <button className="btn sm" onClick={() => apply(-1)}>Heal</button>
              {auto?.damage && (
                <Select className="input tt-type" value={kind} onChange={setKind} title="Damage type">
                  <option value="">Any type</option>
                  {damageTypes.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
                </Select>
              )}
            </div>
          )}
          {can && token.pageId && (
            <div className="tt-row" role="group" aria-label="Rests and death saves">
              <button className="btn sm" onClick={async () => {
                const raw = await askText('Short rest', { label: 'Hit dice to spend', placeholder: '0', okLabel: 'Rest' })
                if (raw === null) return
                sendTable({ t: 'token.rest', id: token.id, kind: 'short', dice: Math.max(0, Math.min(40, parseInt(raw, 10) || 0)) })
              }}>Short rest</button>
              <button className="btn sm" onClick={() => sendTable({ t: 'token.rest', id: token.id, kind: 'long' })}>Long rest</button>
              {gm && <button className="btn sm" title="Puts things and coins onto the character's sheet" onClick={async () => {
                const raw = await askText(`Give to ${token.name || 'this character'}`, { label: 'Things and coins, separated by commas', placeholder: 'Longsword, 3 arrows, 12 gp', okLabel: 'Give' })
                if (raw === null) return
                const loot = parseLoot(raw)
                if (!loot.items.length && !Object.keys(loot.coins).length) return
                sendTable({ t: 'loot.give', id: token.id, items: loot.items, coins: loot.coins })
              }}>Give…</button>}
              {(hp?.value ?? 1) <= 0 && <button className="btn sm primary" onClick={() => sendTable({ t: 'token.deathsave', id: token.id })}>Death save</button>}
            </div>
          )}
        </div>
      )}
      <div className="tt-chips" role="group" aria-label="Conditions">
        {(can && more ? [...names, ...conditions.map(baseOf).filter((c) => !names.includes(c))] : conditions.map(baseOf)).map((c) => (
          <button key={c} className={`tt-chip${current(c) ? ' on' : ''}`} disabled={!can} aria-pressed={!!current(c)} title={c === 'Exhaustion' && system !== 'pf2e' ? exhaustionText(Number(/\d+$/.exec(current(c) ?? '')?.[0] ?? (current(c) ? 1 : 0)), system) : undefined} onClick={() => toggle(c)}>{current(c) ?? c}</button>
        ))}
        {can && <button className="tt-chip tt-chip-more" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Done' : conditions.length || effectsOf(token).length ? 'Conditions and effects' : 'Add a condition or effect'}</button>}
      </div>
      {can && more && (
        <div className="tt-row">
          <input className="input" aria-label="Custom marker" placeholder="A marker of your own" maxLength={30} value={marker} onChange={(e) => setMarker(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && marker.trim()) { stat({ conditions: [...new Set([...conditions, marker.trim()])] }); setMarker('') } }} />
          <button className="btn sm" disabled={!marker.trim()} onClick={() => { stat({ conditions: [...new Set([...conditions, marker.trim()])] }); setMarker('') }}>Put a marker on</button>
        </div>
      )}
      {(more || effectsOf(token).length > 0) && <Effects token={token} can={can && more} />}
      {gm && hp && (
        <label className="tt-check"><input type="checkbox" checked={!!token.data.hpPrivate} onChange={(e) => stat({ hpPrivate: e.target.checked })} />Hide hit points from other players</label>
      )}
    </div>
  )
}

/**
 * The picture of a token linked to a page and the page's own token picture, kept in step from the table: take the page's, or make
 * this one the page's (every token of the page that still wore the old one follows).
 */
export function PagePicture({ token }: { token: Token }) {
  const [own, setOwn] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => { let live = true; if (token.pageId) loadSheet(token.pageId, tick > 0).then((i) => live && setOwn(i.token)); else setOwn(null); return () => { live = false } }, [token.pageId, tick])
  if (!token.pageId) return null
  return (
    <div className="tt-row">
      {own && own !== token.image && <button className="btn sm" title="The picture set on the page as its token" onClick={() => sendTable({ t: 'token.update', id: token.id, patch: { image: own } })}>Use the page’s token picture</button>}
      {token.image && token.image !== own && <button className="btn sm" title="The page keeps this picture as its token picture, for the next tokens too" onClick={() => api.patchPage(token.pageId!, { propsPatch: { data: { token: token.image } } }).then(() => setTick((t) => t + 1)).catch((e) => alertDialog(e.message))}>Make it the page’s token picture</button>}
    </div>
  )
}

/** Gives a token the name, picture, hit points and armor class of a page, and keeps the page for its sheet. */
export function LinkPage({ token }: { token: Token }) {
  const [open, setOpen] = useState(false)
  const nav = useStore.getState().navigate
  const link = async (id: string, title: string) => {
    setOpen(false)
    const info = await loadSheet(id)
    // the character's own token picture first, else its portrait
    const picture = [info.token, info.portrait].find((u) => u && /^\/api\/uploads\/[A-Za-z0-9-]+$/.test(u))
    sendTable({ t: 'token.update', id: token.id, patch: { pageId: id, ...(token.name ? {} : { name: title }), ...(!token.image && picture ? { image: picture } : {}) } })
    if (info.sheet) sendTable({ t: 'token.stat', id: token.id, stat: { hp: { value: info.sheet.hp.current ?? info.sheet.hp.max, max: info.sheet.hp.max, temp: info.sheet.hp.temp ?? 0 }, ac: armorClass(info.sheet), ...(info.sheet.speed.walk ? { speed: walkSpeed(info.sheet) } : {}), hpPrivate: info.type === 'monster' } })
  }
  return (
    <div className="tt-link">
      <div className="tt-row">
        <button className="btn sm" onClick={() => setOpen(!open)}><Link2 size={13} /> {token.pageId ? 'Change page' : 'Link a page'}</button>
        {token.pageId && <button className="btn sm" onClick={() => nav({ type: 'page', id: token.pageId! }, { newTab: true })}>Open page</button>}
        {token.pageId && <button className="btn sm" title="Unlink the page" aria-label="Unlink the page" onClick={() => sendTable({ t: 'token.update', id: token.id, patch: { pageId: null } })}><Unlink size={13} /></button>}
      </div>
      {open && <PagePicker autoFocus placeholder="Find a monster or character…" onPick={(p) => link(p.id, p.title)} />}
    </div>
  )
}

export function TokenSheet({ token }: { token: Token }) {
  const { sheet, loading, reload } = useSheet(token.pageId, JSON.stringify(token.data.hp ?? null) + JSON.stringify(token.data.conditions ?? null))
  const can = useCanEdit(token)
  const auto = useTable((s) => s.settings.automation)
  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const walls = useTable((s) => s.walls)
  const drawings = useTable((s) => s.drawings)
  const scene = useTable((s) => s.scenes.find((x) => x.id === s.sceneId))
  const narrow = useNarrow()
  const nameOf = token.name || 'Token'
  if (!token.pageId) return null
  if (loading) return <p className="muted tt-hint">Loading the sheet…</p>
  if (!sheet) return <p className="muted tt-hint">This page has no stat block.</p>
  const patch = (p: Record<string, unknown>) => { if (token.pageId) void api.patchPage(token.pageId, { propsPatch: { sheet: p } }).then(reload).catch(() => reload()) }
  const areas = drawings.filter((d) => d.sceneId === token.sceneId && d.kind in AREA_NAMES && d.points.length > 1)
  const kit: AttackKit | undefined = auto?.attacks && can ? {
    targets: tokens.filter((t) => t.id !== token.id).map((t) => ({ id: t.id, name: t.name })),
    selected: selected.filter((id) => id !== token.id),
    templates: areas.map((d, i) => ({ id: d.id, label: `${AREA_NAMES[d.kind]} ${i + 1}` })),
    inside: (id) => {
      const d = areas.find((x) => x.id === id)
      if (!d || d.points.length < 2) return []
      // height counts: the area starts at the height of the token that carries it, else on the ground
      const g = scene?.gridSize ?? 70, px = (units: number) => (units / (scene?.dist ?? 5)) * g
      const base = heightOf(tokens.find((t) => t.id === d.tokenId) ?? { data: {} })
      return tokens.filter((t) => inTemplate(d.kind as 'cone', d.points[0], d.points[d.points.length - 1], t, g, px(heightOf(t) - base))).map((t) => t.id)
    },
    aim: (id) => {
      const t = tokens.find((x) => x.id === id)
      if (!t || !scene || t.sceneId !== token.sceneId) return null
      const body = (x: typeof t) => ({ id: x.id, x: x.x, y: x.y, size: x.size, height: heightOf(x) })
      const others = tokens.filter((x) => x.sceneId === token.sceneId && !x.hidden && !isLightSource(x)).map(body)
      return { distance: tokenDistance(token, t, scene), unit: scene.unit, cover: coverOf(body(token), body(t), walls, others, scene.gridSize) }
    },
    send: (targets, a) => sendTable({ t: 'attack', from: token.id, targets, ...a }),
  } : undefined
  const lit = (token.data.litItem as string | undefined) ?? ''
  const lights = lightItems(sheet.inventory)
  const tableRoll = (expr: string, label: string) => { if (!catchRoll(expr, `${nameOf}: ${label}`)) rollText(expr, `${nameOf}: ${label}`) }
  // on a phone, a character is played from the phone sheet; its hit points are the token's
  const phone = narrow && sheet.kind === 'character' && sheet.ruleset !== 'pf2e'
  return (
    <>
      {phone ? <PhoneSheet sheet={sheet} name={nameOf} portrait={token.image || undefined} roll={tableRoll} set={can ? patch : undefined}
        onHp={can && (token.data.hp as { max?: number } | undefined)?.max ? (n) => sendTable({ t: 'token.stat', id: token.id, damage: n }) : undefined} /> : <SheetCard sheet={sheet} roll={(expr, label) => { if (!catchRoll(expr, `${nameOf}: ${label}`)) rollText(expr, `${nameOf}: ${label}`) }} onPatch={can && sheet.kind === 'character' ? patch : undefined} attack={kit} />}
      {can && lights.length > 0 && (
        <div className="tt-form" role="group" aria-label="Light from what is carried">
          <b>Light</b>
          <div className="tt-row">
            {lights.map((l) => (
              <button key={l.name} className={`btn sm${lit === l.name ? ' primary' : ''}`} aria-pressed={lit === l.name} onClick={() => sendTable({ t: 'token.light', id: token.id, light: lit === l.name ? null : l.light, item: l.name })}>
                {lit === l.name ? `Put out ${l.name}` : `Light ${l.name}`}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// ---------- chat ----------

function RollView({ r }: { r: RollJson }) {
  const selected = useTable((s) => s.selected)
  const canApply = useTable((s) => s.role !== 'spectator')
  // a damage or healing roll can be put on the selected tokens with one click
  const isDamage = /damage/i.test(r.label), isHeal = /heal/i.test(r.label) && !isDamage
  const type = isDamage ? /([a-z]+)\s+damage/i.exec(r.label)?.[1]?.toLowerCase() : undefined
  return (
    <span className={`tt-rollout${r.crit ? ` ${r.crit}` : ''}`}>
      {r.label && <small className="tt-rolllabel">{r.label}</small>}
      <span className="tt-rollbody">
        <span className="muted tt-expr">{r.expr}</span>
        <span className="tt-dice">
          {r.terms.map((t, i) => {
            if (t.kind === 'op') return <span key={i} className="tt-op">{t.text}</span>
            // a sign is shown only where a sum needs one: not after an operator or an opening bracket
            const prev = r.terms[i - 1]
            const plus = i > 0 && !(prev?.kind === 'op' && prev.text !== ')')
            return t.kind === 'num'
              ? <span key={i}>{t.sign < 0 ? '-' : plus ? '+' : ''}{t.value}</span>
              : <span key={i}>{t.sign < 0 ? '-' : ''}[{t.dice.map((d, j) => <span key={j} className={`${d.dropped ? 'dropped' : ''}${d.extra ? ' extra' : ''}${d.hit ? ' hit' : ''}${d.miss ? ' one' : ''}${!t.successes && t.sides === 20 && d.v === 20 ? ' nat' : ''}${!t.successes && t.sides === 20 && d.v === 1 ? ' one' : ''}`}>{d.v}{j < t.dice.length - 1 ? ', ' : ''}</span>)}]{t.successes ? <small className="muted"> {t.subtotal} {Math.abs(t.subtotal) === 1 ? 'success' : 'successes'}</small> : null}</span>
          })}
        </span>
        <b className="tt-total" aria-label={`Total ${r.total}`}>{r.total}</b>
        {r.degree && <span className={`tt-degree ${r.degree.replace(' ', '-')}`}>{r.degree} vs DC {r.dc}</span>}
        {canApply && (isDamage || isHeal) && selected.length > 0 && (
          <button className="btn ghost sm tt-apply" aria-label={`Apply ${r.total} ${isHeal ? 'healing' : 'damage'} to the selected tokens`} onClick={() => { for (const id of selected) sendTable({ t: 'token.stat', id, damage: isHeal ? -r.total : r.total, ...(type && type !== 'heal' ? { type } : {}) }) }}>{isHeal ? 'Heal' : 'Apply'} {selected.length > 1 ? `to ${selected.length}` : 'to selected'}</button>
        )}
      </span>
    </span>
  )
}

const PAGE_LINK = /\{\{([^{}]{1,80})\}\}/g

/** Text of a message, with {{Page title}} as a link to that page when the reader can open one by that name. */
export function ChatText({ text }: { text: string }) {
  const pages = useStore((s) => s.data.pages)
  const nav = useStore((s) => s.navigate)
  if (!text.includes('{{')) return <span>{text}</span>
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(PAGE_LINK)) {
    const want = m[1].trim().toLowerCase()
    const page = pages.find((p) => p.title.toLowerCase() === want)
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(page ? <a key={m.index} href="#" className="tt-pagelink" onClick={(e) => { e.preventDefault(); nav({ type: 'page', id: page.id }, { newTab: true }) }}>{page.title}</a> : m[1])
    last = m.index + m[0].length
  }
  out.push(text.slice(last))
  return <span>{out}</span>
}

const KIND_LABEL: Record<ChatMsg['kind'], string> = { say: '', roll: '', emote: '', whisper: 'whispers', gmroll: 'rolls privately', blindroll: 'rolls blind', ooc: 'out of character' }

function Message({ m, you, names }: { m: ChatMsg; you: string | undefined; names: Map<string, string> }) {
  const parts = m.parts.map((p, i) => p.t === 'text' ? <ChatText key={i} text={p.text} /> : p.t === 'roll' ? <RollView key={i} r={p.roll} /> : (
    <div key={i} className="tt-card" role="group" aria-label={`Card: ${p.title}`}>
      <div className="tt-card-title">{p.title}</div>
      {p.rows.map((r, j) => (
        <div key={j} className="tt-card-row">
          {r.label && <b>{r.label}</b>}
          <span>{r.parts.map((q, k) => (q.t === 'text' ? <ChatText key={k} text={q.text} /> : <RollView key={k} r={q.roll} />))}</span>
        </div>
      ))}
    </div>
  ))
  const line = m.userId === you ? macroLineOf(m) : null
  const gm = useTable((s) => s.role === 'gm')
  const note = gm ? noteLineOf(m) : null
  const [noted, setNoted] = useState(false)
  const to = m.kind === 'whisper' ? (m.to.includes(you ?? '') ? 'you' : m.to.map((id) => names.get(id) ?? 'someone').join(', ')) : ''
  const mayDelete = gm || m.userId === you
  const actions = (<>
    {mayDelete && <button className="btn ghost sm tt-keep" aria-label="Take this message back" title={gm && m.userId !== you ? 'Remove this message for everyone' : 'Take this message back'} onClick={async () => { if (await confirmDialog('The message is removed for everyone at the table.', { title: 'Take back the message', okLabel: 'Remove', danger: true })) sendTable({ t: 'chat.delete', id: m.id }) }}>Remove</button>}
    {note && <button className="btn ghost sm tt-keep" aria-label="Add this message to the session notes" title="Add this line to the session notes page" onClick={async () => { if (await addToSessionNotes(note)) { setNoted(true); window.setTimeout(() => setNoted(false), 2500) } }}>{noted ? 'Noted' : 'Add to notes'}</button>}
    {line && <button className="btn ghost sm tt-keep" aria-label="Save this message as a macro" title="Keep this line as a macro" onClick={() => void saveMessageAsMacro(line)}>Save as macro</button>}
  </>)
  return (
    <li className={`tt-msg ${m.kind}`}>
      {m.kind === 'emote' ? <><span className="tt-emote"><b>{m.name}</b> {parts}</span> {actions}</> : (
        <>
          <b className="tt-from">{m.name}</b>{KIND_LABEL[m.kind] && <small className="muted"> {KIND_LABEL[m.kind]}{to ? ` ${to}` : ''}</small>}
          <div className="tt-text">{parts}</div>
          {actions}
        </>
      )}
    </li>
  )
}

type ChatTab = 'all' | 'talk' | 'rolls' | 'ooc'
const CHAT_TABS: { id: ChatTab; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'talk', label: 'In character' }, { id: 'rolls', label: 'Rolls' }, { id: 'ooc', label: 'Out of character' }]
const hasRoll = (m: ChatMsg) => m.parts.some((p) => p.t === 'roll' || (p.t === 'card' && p.rows.some((r) => r.parts.some((q) => q.t === 'roll'))))
const inTab = (m: ChatMsg, tab: ChatTab) => tab === 'all' ? true
  : tab === 'ooc' ? m.kind === 'ooc'
  : tab === 'rolls' ? m.kind === 'roll' || m.kind === 'gmroll' || m.kind === 'blindroll' || hasRoll(m)
  : (m.kind === 'say' || m.kind === 'emote' || m.kind === 'whisper') && !hasRoll(m)

export function ChatPanel() {
  const chat = useTable((s) => s.chat)
  const more = useTable((s) => s.chatMore)
  const found = useTable((s) => s.chatFound)
  const you = useTable((s) => s.you)
  const members = useTable((s) => s.members)
  const role = useTable((s) => s.role)
  const [text, setText] = useState('')
  const [tab, setTab] = useState<ChatTab>('all')
  const [q, setQ] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const names = new Map(members.map((u) => [u.id, u.username]))
  const lastId = chat[chat.length - 1]?.id
  // only a new message at the end scrolls down; older ones loaded above leave the view where it is
  useEffect(() => { if (!found) end.current?.scrollIntoView({ block: 'end' }) }, [lastId, found])
  useEffect(() => { useTable.setState({ unread: 0 }) }, [chat.length])
  useEffect(() => () => useTable.setState({ chatFound: null }), [])
  const send = () => {
    if (!text.trim()) return
    sendTable({ t: 'chat', text })
    setText('')
  }
  const search = () => { if (q.trim()) sendTable({ t: 'chat.older', q: q.trim() }); else useTable.setState({ chatFound: null }) }
  const list = (found ? found.msgs : chat).filter((m) => inTab(m, tab))
  const older = found ? found.more : more
  const first = (found ? found.msgs : chat)[0]
  return (
    <div className="tt-chat">
      <div className="tt-chat-tools">
        <div className="seg" role="group" aria-label="Which messages">
          {CHAT_TABS.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>)}
        </div>
        <div className="tt-row">
          <input className="input" value={q} placeholder="Search the chat" aria-label="Search the chat" maxLength={80} onChange={(e) => { setQ(e.target.value); if (!e.target.value) useTable.setState({ chatFound: null }) }} onKeyDown={(e) => e.key === 'Enter' && search()} />
          {found ? <button className="btn sm" onClick={() => { setQ(''); useTable.setState({ chatFound: null }) }}>Back to the chat</button> : <button className="btn sm" onClick={search}>Search</button>}
        </div>
      </div>
      <ul className="tt-messages" aria-label="Chat" aria-live={found ? 'off' : 'polite'}>
        {older && first && <li><button className="btn sm ghost tt-older" onClick={() => sendTable({ t: 'chat.older', before: first.ts, ...(found ? { q: found.q } : {}) })}>{found ? 'Older results' : 'Load older messages'}</button></li>}
        {found && <li className="muted tt-hint">{found.msgs.length ? `Messages with “${found.q}”` : `Nothing in the chat holds “${found.q}”.`}</li>}
        {!found && chat.length === 0 && <li className="muted tt-hint">Nothing said yet. Type a message, or /roll 1d20+5. Use /w name to whisper (/w gm reaches the GMs), /gmroll to roll for the GM only and /blindroll to roll where only the GM sees the result. Write {'{{'}Page title{'}}'} to link a page.</li>}
        {list.map((m) => <Message key={m.id} m={m} you={you?.id} names={names} />)}
        <div ref={end} />
      </ul>
      {role !== 'spectator' && <MacroBar />}
      {role === 'gm' && <button className="btn sm ghost" title="Writes the highlights and the chat of the latest session into its session page" onClick={() => void draftRecap()}>Recap into the session page</button>}
      {role !== 'spectator' && (
        <div className="tt-dicebar" role="group" aria-label="Quick dice">
          {[4, 6, 8, 10, 12, 20, 100].map((d) => <button key={d} className="btn sm" onClick={() => sendTable({ t: 'chat', text: `/roll 1d${d}` })}>d{d}</button>)}
        </div>
      )}
      <div className="tt-compose">
        <input className="input" value={text} placeholder={role === 'spectator' ? 'Say something' : 'Say something or /roll 1d20+5'} aria-label="Chat message" maxLength={600} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
        <button className="btn sm primary" onClick={send}><Swords size={13} /> Send</button>
      </div>
    </div>
  )
}


/** What a token sees and the light it gives off, in the scene's units. Blank sight means as far as the walls allow. */
export function SightLight({ token }: { token: Token }) {
  const unit = useTable((s) => s.scenes.find((x) => x.id === s.sceneId)?.unit ?? 'ft')
  const vision = (token.data.vision ?? {}) as { sight?: number | null; dark?: number }
  const save = (value: Record<string, unknown>) => sendTable({ t: 'token.update', id: token.id, patch: { data: { ...token.data, vision: value } } })
  const field = (label: string, value: number | null | undefined, commit: (n: number | null) => void, blank = false) => (
    <label>{label}
      <input className="input tt-num" type="number" min={0} aria-label={label} defaultValue={value ?? ''} key={`${label}${value}`} placeholder={blank ? 'Walls only' : undefined}
        onBlur={(e) => { const raw = e.target.value.trim(); const n = raw === '' ? null : Number(raw); if (n === null ? blank && value != null : Number.isFinite(n) && n >= 0 && n !== value) commit(n) }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </label>
  )
  return (
    <div className="tt-sightlight">
      <p className="muted tt-hint">Distances in {unit}. Sight matters on scenes with fog of war or lighting.</p>
      <div className="tt-row">
        {field('Sees up to', vision.sight, (n) => save({ ...vision, sight: n }), true)}
        {field('Darkvision', vision.dark ?? 0, (n) => save({ ...vision, dark: n ?? 0 }))}
      </div>
      <div className="tt-row">
        {field('Blindsight', (vision as { blind?: number }).blind ?? 0, (n) => save({ ...vision, blind: n ?? 0 }))}
        {field('Truesight', (vision as { true?: number }).true ?? 0, (n) => save({ ...vision, true: n ?? 0 }))}
      </div>
      <label className="tt-check"><input type="checkbox" checked={token.data.sharedSight === true} onChange={(e) => { const data = { ...token.data }; if (e.target.checked) data.sharedSight = true; else delete data.sharedSight; sendTable({ t: 'token.update', id: token.id, patch: { data } }) }} />The whole party sees through this token</label>
      <b>Light it gives off</b>
      <LightFields token={token} unit={unit} />
    </div>
  )
}

// ---------- combat ----------

/** How long the turn now being played has left, when the table has a turn timer. */
export function TurnTimer({ className = '' }: { className?: string }) {
  const limit = useTable((s) => s.settings.turnTimer ?? 0)
  const combat = useTable((s) => s.combat)
  const [, tick] = useState(0)
  useEffect(() => { if (!limit || !combat.active) return; const id = window.setInterval(() => tick((n) => n + 1), 1000); return () => window.clearInterval(id) }, [limit, combat.active])
  if (!limit || !combat.active || !combat.turnAt) return null
  const left = Math.max(0, Math.ceil(limit - (Date.now() - combat.turnAt) / 1000))
  const who = combat.list.find((x) => x.id === combat.turn)?.name ?? ''
  const text = left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Time is up'
  return (
    <div className={`tt-timer${left ? '' : ' up'}${left && left <= 10 ? ' soon' : ''} ${className}`} role="timer" aria-label={`Time left for ${who}: ${text}`}>
      <span className="tt-timer-bar" style={{ width: `${Math.round((left / limit) * 100)}%` }} />
      <span className="tt-timer-text">{who ? `${who}: ` : ''}{text}</span>
    </div>
  )
}

export function CombatPanel() {
  const combat = useTable((s) => s.combat)
  const role = useTable((s) => s.role)
  const you = useTable((s) => s.you)
  const tokens = useTable((s) => s.tokens)
  const selected = useTable((s) => s.selected)
  const gm = role === 'gm'
  const system = useStore((st) => st.workspaces.find((w) => w.id === st.wsId)?.settings?.system ?? '5e')
  const unit = useTable((st) => st.scenes.find((x) => x.id === st.sceneId)?.unit ?? 'ft')
  const sceneNow = useTable((st) => st.sceneId)
  const tokenOf = (id: string | null) => tokens.find((t) => t.id === id)
  const turnToken = tokenOf(combat.list.find((x) => x.id === combat.turn)?.tokenId ?? null)
  const myTurn = !!turnToken && !!you && turnToken.owners.includes(you.id)
  const control = (action: 'start' | 'next' | 'prev' | 'end' | 'clear') => sendTable({ t: 'combat.control', action })
  // creatures staged from an encounter wait hidden in groups, to be shown a group at a time
  const groups = Object.entries(tokens.filter((t) => t.hidden && typeof t.data.group === 'string' && t.sceneId === sceneNow).reduce<Record<string, string[]>>((acc, t) => { (acc[t.data.group as string] ??= []).push(t.id); return acc }, {}))
  const onList = new Set(combat.list.map((x) => x.tokenId))
  const addable = (gm ? tokens : []).filter((t) => !onList.has(t.id))
  const addSelected = addable.filter((t) => selected.includes(t.id))
  const [dragged, setDragged] = useState<string | null>(null)
  const ready = async (x: Combatant) => {
    const text = await askText(`${x.name} readies an action`, { label: 'What sets it off, and what they do', placeholder: 'When the door opens, I loose an arrow', okLabel: 'Ready' })
    if (text?.trim()) sendTable({ t: 'combat.ready', id: x.id, text: text.trim() })
  }
  return (
    <div className="tt-form">
      <b><Swords size={13} /> {combat.active ? `Round ${combat.round}` : 'Order of play'}</b>
      <TurnTimer />
      {gm && (
        <div className="tt-row">
          {!combat.active
            ? <button className="btn sm primary" disabled={!combat.list.some((x) => x.init !== null)} onClick={() => control('start')}>Start combat</button>
            : <><button className="btn sm" onClick={() => control('prev')}>Previous</button><button className="btn sm primary" onClick={() => control('next')}>Next turn</button><button className="btn sm danger" onClick={() => control('end')}>End combat</button></>}
        </div>
      )}
      {!gm && combat.active && myTurn && <button className="btn sm primary" onClick={() => control('next')}>End my turn</button>}
      {gm && (
        <div className="tt-row">
          <button className="btn sm" disabled={!addSelected.length} onClick={() => sendTable({ t: 'combat.add', tokenIds: addSelected.map((t) => t.id) })}>Add selected ({addSelected.length})</button>
          <button className="btn sm" disabled={!addable.length} onClick={() => sendTable({ t: 'combat.add', tokenIds: addable.map((t) => t.id) })}>Add all ({addable.length})</button>
          <button className="btn sm" disabled={!combat.list.some((x) => x.init === null)} title="Roll for everyone without an initiative, using the Dexterity bonus on their sheet" onClick={() => sendTable({ t: 'combat.roll' })}>Roll initiative</button>
          <button className="btn sm" disabled={!combat.list.some((x) => x.init === null)} title="Tokens of the same creature roll once and act together" onClick={() => sendTable({ t: 'combat.roll', group: true })}>Roll by group</button>
          <button className="btn sm" title="A line in the order that is not a creature: the lair acting at initiative 20" onClick={() => sendTable({ t: 'combat.marker', name: 'Lair actions', init: 20 })}>Lair actions</button>
          <button className="btn sm" onClick={async () => { const name = await askText('A line in the order', { label: 'Name', placeholder: 'Collapsing ceiling', okLabel: 'Next' }); if (!name?.trim()) return; const init = await askText('Initiative', { label: 'When it comes up', initial: '20', okLabel: 'Add' }); const n = Math.round(Number(init)); if (init !== null && Number.isFinite(n)) sendTable({ t: 'combat.marker', name: name.trim(), init: n }) }}>Another line</button>
        </div>
      )}
      {gm && groups.length > 0 && (
        <div className="tt-form" role="group" aria-label="Hidden groups">
          <b>Waiting out of sight</b>
          {groups.map(([g, ids]) => (
            <div key={g} className="tt-row">
              <span className="grow">{g} <small className="muted">{ids.length} hidden</small></span>
              <button className="btn sm" aria-label={`Reveal ${g}`} onClick={() => { for (const id of ids) sendTable({ t: 'token.update', id, patch: { hidden: false } }) }}>Reveal</button>
              <button className="btn sm" aria-label={`Reveal ${g} and add to the fight`} title="Show them and put them in the order of play" onClick={() => { for (const id of ids) sendTable({ t: 'token.update', id, patch: { hidden: false } }); sendTable({ t: 'combat.add', tokenIds: ids }) }}>Reveal and fight</button>
            </div>
          ))}
        </div>
      )}
      {combat.list.length === 0 && <p className="muted tt-hint">{gm ? 'Select tokens on the map and add them, or add everyone on the scene.' : 'No combat has started.'}</p>}
      <p className="sr-only" role="status">{combat.active ? `${combat.list.find((x) => x.id === combat.turn)?.name ?? 'Nobody'} is up, in combat round number ${combat.round}.` : ''}</p>
      <ol className="tt-order" aria-label="Order of play">
        {combat.list.map((x) => {
          const t = tokenOf(x.tokenId)
          const mine = !!t && !!you && t.owners.includes(you.id)
          const hp = t?.data.hp as { value?: number; max?: number } | undefined
          return (
            <li key={x.id} className={`${combat.turn === x.id && combat.active ? 'turn' : ''}${x.done ? ' done' : ''}${dragged && dragged !== x.id ? ' droppable' : ''}`} aria-current={combat.turn === x.id && combat.active ? 'step' : undefined}
              draggable={gm} onDragStart={(e) => { setDragged(x.id); e.dataTransfer.setData('combatant', x.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => setDragged(null)}
              onDragOver={(e) => { if (dragged && dragged !== x.id) e.preventDefault() }} onDrop={(e) => { e.preventDefault(); if (dragged && dragged !== x.id) sendTable({ t: 'combat.move', id: dragged, before: x.id }); setDragged(null) }}>
              {gm || mine
                ? <input className="input tt-init" type="number" aria-label={`Initiative of ${x.name}`} defaultValue={x.init ?? ''} key={`${x.id}${x.init}`}
                    onBlur={(e) => { const raw = e.target.value.trim(); const n = raw === '' ? null : Math.round(Number(raw)); if (n === null ? x.init !== null : Number.isFinite(n) && n !== x.init) sendTable({ t: 'combat.init', id: x.id, value: n }) }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                : <span className="tt-init">{x.init ?? '–'}</span>}
              {mine && !gm && x.init === null && <button className="btn sm" aria-label={`Roll initiative for ${x.name}`} title="Roll initiative with the bonus on the sheet" onClick={() => sendTable({ t: 'combat.roll', ids: [x.id] })}>Roll</button>}
              <span className="grow ellipsis">{x.name}{x.hidden ? ' (hidden)' : ''}{x.surprised ? <small className="tt-tag"> surprised</small> : null}{x.moved ? <small className="muted"> moved {x.moved} {unit}</small> : null}{hp && hp.max ? <small className="muted"> {hp.value}/{hp.max}</small> : null}</span>
              {x.ready && (
                <span className="tt-ready" title={`Readied: ${x.ready}`}>
                  <small className="ellipsis">Ready: {x.ready}</small>
                  {(gm || mine) && <button className="btn ghost sm" aria-label={`${x.name} uses the readied action`} disabled={!!x.reaction} title={x.reaction ? 'Their reaction is spent this round' : 'It goes off now, with their reaction'} onClick={() => sendTable({ t: 'combat.ready', id: x.id, text: null, use: true })}>Use</button>}
                  {(gm || mine) && <button className="btn ghost sm" aria-label={`${x.name} lets the readied action go`} onClick={() => sendTable({ t: 'combat.ready', id: x.id, text: null })}>×</button>}
                </span>
              )}
              {(gm || mine) && combat.active && combat.turn === x.id && !x.ready && <button className="btn ghost sm" title="Ready an action: say what sets it off; it uses the reaction when it goes" aria-label={`${x.name} readies an action`} onClick={() => void ready(x)}>Ready</button>}
              {x.recharge && (gm || !x.hidden) && (
                <span className="tt-actions" role="group" aria-label={`Recharging abilities of ${x.name}`}>
                  {x.recharge.map((r) => <button key={r.name} className={`tt-chip${r.spent ? '' : ' on'}`} disabled={!gm} aria-pressed={!r.spent} aria-label={`${r.name} of ${x.name}, ${r.spent ? 'spent' : 'ready'}`} title={`${r.name}, recharges on ${r.min}${r.min < 6 ? '–6' : ''}. ${r.spent ? 'Rolled for at the start of its turn.' : 'Click when it is used.'}`} onClick={() => sendTable({ t: 'combat.recharge', id: x.id, name: r.name, spent: !r.spent })}>{r.name} {r.min}{r.min < 6 ? '–6' : ''}</button>)}
                </span>
              )}
              {(gm || mine) && combat.active && combat.turn === x.id && <button className="btn ghost sm" title="Wait: act later in the round, after the next one" aria-label={`${x.name} waits`} onClick={() => sendTable({ t: 'combat.delay', id: x.id })}>Wait</button>}
              {x.legendary !== undefined && (
                <span className="tt-actions" role="group" aria-label={`Legendary actions of ${x.name}`}>
                  {Array.from({ length: x.legendaryMax ?? 3 }, (_, i) => i + 1).map((n) => <button key={n} className={`tt-pip${n > (x.legendary ?? 0) ? ' on' : ''}`} disabled={!gm} aria-label={`Legendary action ${n} of ${x.name}, ${n > (x.legendary ?? 0) ? 'ready' : 'used'}`} onClick={() => sendTable({ t: 'combat.legendary', id: x.id, used: n > (x.legendary ?? 0) ? n : n - 1 })} />)}
                </span>
              )}
              {(gm || mine) && combat.active && !x.done && system === 'pf2e' && (
                <span className="tt-actions" role="group" aria-label={`Actions of ${x.name}`}>
                  {[1, 2, 3].map((n) => {
                    const left = x.actions ?? 3
                    return <button key={n} className={`tt-pip${n <= left ? ' on' : ''}`} aria-label={`Action ${n} of ${x.name}, ${n <= left ? 'ready' : 'spent'}`} title="Three actions a turn" onClick={() => sendTable({ t: 'combat.actions', id: x.id, left: n <= left ? n - 1 : n })} />
                  })}
                </span>
              )}
              {(gm || mine) && combat.active && !x.done && (
                <button className={`tt-chip${x.reaction ? '' : ' on'}`} aria-pressed={!x.reaction} aria-label={`Reaction of ${x.name}, ${x.reaction ? 'spent' : 'ready'}`} title={x.reaction ? 'Reaction spent. Click when it is ready again.' : 'Reaction ready. Click when it is spent.'}
                  onClick={() => sendTable({ t: 'combat.reaction', id: x.id, used: !x.reaction })}>R</button>
              )}
              {gm && (
                <span className="tt-row-actions">
                  <button className="btn ghost sm" title={x.done ? 'Back in the fight' : 'Out of the fight'} aria-label={x.done ? 'Back in the fight' : 'Out of the fight'} onClick={() => sendTable({ t: 'combat.flag', id: x.id, done: !x.done })}>{x.done ? '↺' : '✕'}</button>
                  {(!combat.active || combat.round === 1) && <button className={`btn ghost sm${x.surprised ? ' on' : ''}`} aria-pressed={!!x.surprised} title={system === '5e-2024' ? 'Surprised: disadvantage on initiative' : 'Surprised: loses the first turn of the fight'} aria-label={`${x.name} is surprised`} onClick={() => sendTable({ t: 'combat.flag', id: x.id, surprised: !x.surprised })}>S</button>}
                  <button className="btn ghost sm" title={x.hidden ? 'Show to players' : 'Hide from players'} aria-label={x.hidden ? 'Show to players' : 'Hide from players'} onClick={() => sendTable({ t: 'combat.flag', id: x.id, hidden: !x.hidden })}>{x.hidden ? 'Show' : 'Hide'}</button>
                  <button className="btn ghost sm" title={x.legendary === undefined ? 'Track legendary actions' : 'How many legendary actions, or stop tracking them'} aria-label={x.legendary === undefined ? `Track legendary actions of ${x.name}` : `Stop tracking legendary actions of ${x.name}`} onClick={async () => {
                    if (x.legendary === undefined) { sendTable({ t: 'combat.legendary', id: x.id, used: 0 }); return }
                    const raw = await askText(`Legendary actions of ${x.name}`, { label: 'A round (0 stops tracking them)', initial: String(x.legendaryMax ?? 3), okLabel: 'Save' })
                    if (raw === null) return
                    const n = Math.round(Number(raw))
                    if (n === 0) sendTable({ t: 'combat.legendary', id: x.id, used: null })
                    else if (n >= 1 && n <= 9) sendTable({ t: 'combat.legendary', id: x.id, used: Math.min(x.legendary ?? 0, n), max: n })
                  }}>L</button>
                  <button className="btn ghost sm" title={x.note ? `Reminder: ${x.note}` : 'Something to say when their turn begins'} aria-label={`Reminder for ${x.name}`} onClick={async () => { const t = await askText(`Reminder for ${x.name}`, { label: 'Said when their turn begins', initial: x.note ?? '', okLabel: 'Save' }); if (t !== null) sendTable({ t: 'combat.reminder', id: x.id, text: t }) }}>{x.note ? '✎' : '+'}</button>
                  <button className="btn ghost sm" title="Remove from the order" aria-label="Remove from the order" onClick={() => sendTable({ t: 'combat.remove', ids: [x.id] })}>–</button>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {gm && dragged && <div className="tt-order-end" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); sendTable({ t: 'combat.move', id: dragged, before: null }); setDragged(null) }}>Drop here to go last</div>}
      {gm && combat.list.length > 1 && <p className="muted tt-hint">Drag a line to change the order.</p>}
      {gm && combat.list.length > 0 && !combat.active && <button className="btn sm danger" onClick={() => control('clear')}>Clear the list</button>}
    </div>
  )
}
