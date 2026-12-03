import { ChevronDown, ChevronRight, FolderOpen, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { packsApi, thumbUrl, type PackFolder, type PackLooks, type PackSummary } from '../lib/assetPacks'
import { FUNCTIONS, type DressFn } from '../tabletop/assets'
import { DUNGEON_KINDS, ROOM_NEEDS, type DungeonKind } from '../tabletop/dungeon'
import { MATERIALS, type MaterialId } from '../tabletop/mapdoc'
import { lookFor, type LookChoice } from '../tabletop/packLooks'
import { packUrl, type FolderFix } from '../tabletop/packs'
import { Select } from './Select'

// Asset packs the GM already has on this computer (Forgotten Adventures, Tom Cartos, Kenney…): add a folder, see it read, and check what Chronicle
// made of it. Each folder shows what its pictures were read as, and a whole folder can be corrected at once: what its things are for, that it is
// left out, and which side of its pictures is the back. Part of the asset library; the owner account only.

const n = (x: number) => x.toLocaleString('en')
const FN_LIST = (Object.keys(FUNCTIONS) as DressFn[]).sort((a, b) => FUNCTIONS[a].name.localeCompare(FUNCTIONS[b].name))
const SIDES: [string, string][] = [['', 'As read'], ['0', 'Top'], ['90', 'Right'], ['180', 'Bottom'], ['270', 'Left']]

export function AssetPacks() {
  const [packs, setPacks] = useState<PackSummary[] | null>(null)
  const [root, setRoot] = useState('')
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [looksOpen, setLooksOpen] = useState(false)
  const load = () => packsApi.list().then(setPacks).catch(() => setPacks([]))
  useEffect(() => { void load() }, [])
  // while a pack is being read, its count goes up
  const scanning = packs?.some((p) => p.status === 'scanning')
  useEffect(() => {
    if (!scanning) return
    const t = setInterval(() => void load(), 1200)
    return () => clearInterval(t)
  }, [scanning])

  const add = async () => {
    if (!root.trim()) return
    setAdding(true)
    try { await packsApi.add(root.trim()); setRoot(''); await load() } catch (e) { await alertDialog((e as Error).message, 'The pack could not be added') }
    setAdding(false)
  }
  const rename = async (p: PackSummary) => {
    const name = await askText('Name of the pack', { initial: p.name, okLabel: 'Rename' })
    if (!name?.trim()) return
    await packsApi.patch(p.id, { name: name.trim() }); void load()
  }
  const remove = async (p: PackSummary) => {
    if (!(await confirmDialog(`Chronicle forgets “${p.name}”: its index and your corrections. The folder and its pictures stay as they are. Maps that use its pictures show them again once the pack is added back.`, { title: 'Remove the pack', okLabel: 'Remove', danger: true }))) return
    await packsApi.remove(p.id); if (open === p.id) setOpen(null); void load()
  }
  const setPpc = async (p: PackSummary, v: number) => { if (v >= 10 && v <= 1000 && v !== p.ppc) { await packsApi.patch(p.id, { ppc: v }); void load() } }

  const shown = packs?.find((p) => p.id === open)
  return (
    <div className="ap">
      <div className="ap-add">
        <label className="sv-mini grow">Folder of a pack on this computer
          <input className="input" aria-label="Folder of the pack" placeholder="C:\Users\you\Downloads\Core_Mapmaking_Pack_Part1 or /home/you/packs/pack" value={root}
            onChange={(e) => setRoot(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void add() }} />
        </label>
        <button className="btn primary" disabled={adding || !root.trim()} onClick={add}><FolderOpen size={14} /> {adding ? 'Adding…' : 'Add the pack'}</button>
      </div>
      <p className="muted tt-hint">
        The folder is read where it is, never copied or changed, and its pictures are only shown to people signed in to this Chronicle. Unpack zips first.
        With Docker, mount the folder into the container and give the path inside it.
      </p>
      {packs && !packs.length && <p className="muted">No asset packs yet.</p>}
      <ul className="ap-list" aria-label="Asset packs">
        {(packs ?? []).map((p) => (
          <li key={p.id} className={open === p.id ? 'on' : ''}>
            <div className="tt-row">
              <b className="grow">{p.name}</b>
              {p.status === 'ready' && <button className="btn sm" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close' : 'Review'}</button>}
              <button className="btn ghost sm" onClick={() => rename(p)}>Rename</button>
              <button className="btn ghost sm" aria-label={`Read ${p.name} again`} title="Read the folder again (after adding or removing pictures)" disabled={p.status === 'scanning'} onClick={async () => { await packsApi.rescan(p.id); void load() }}><RefreshCw size={12} /></button>
              <button className="btn ghost sm" aria-label={`Remove ${p.name}`} onClick={() => remove(p)}><Trash2 size={12} /></button>
            </div>
            <small className="muted ellipsis" title={p.root}>{p.root}</small>
            {p.status === 'scanning' && <small aria-live="polite">Reading… {n(p.done)} pictures so far</small>}
            {p.status === 'failed' && <small className="me-warn">It could not be read: {p.error}</small>}
            {p.status === 'ready' && (
              <div className="tt-row">
                <small className="grow">{n(p.pictures)} pictures, {n(p.things)} things, {n(p.furnishing)} for furnishing dungeons</small>
                <label className="sv-mini tt-row" title="How many pixels of the pack's pictures make one grid cell; read from the pictures">Pixels per cell
                  <input className="input tt-num" type="number" min={10} max={1000} aria-label={`Pixels per cell of ${p.name}`} defaultValue={p.ppc} key={p.ppc} onBlur={(e) => void setPpc(p, Number(e.target.value))} />
                </label>
              </div>
            )}
          </li>
        ))}
      </ul>
      {packs?.some((p) => p.status === 'ready') && (
        <div className="tt-row">
          <span className="grow muted tt-hint">Floors and walls for maps and dungeons are taken from the packs too, chosen for each kind of dungeon.</span>
          <button className="btn sm" aria-expanded={looksOpen} onClick={() => setLooksOpen(!looksOpen)}>{looksOpen ? 'Close' : 'Floors and walls'}</button>
        </div>
      )}
      {looksOpen && <LooksReview key={(packs ?? []).map((p) => `${p.id}${p.ppc}`).join()} />}
      {shown && <PackReview key={shown.id} pack={shown} onChanged={load} />}
    </div>
  )
}

interface Node { f: PackFolder; depth: number; name: string; kids: string[] }

function PackReview({ pack, onChanged }: { pack: PackSummary; onChanged: () => void }) {
  const [data, setData] = useState<{ fixes: Record<string, FolderFix>; folders: PackFolder[] } | null>(null)
  const [q, setQ] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const load = () => packsApi.folders(pack.id).then((d) => {
    setData(d)
    // open the pack down to where it starts to branch
    setExpanded((e) => {
      if (e.size) return e
      const next = new Set<string>()
      let at = ''
      for (;;) {
        const kids = d.folders.filter((f) => f.path.split('/').length === (at ? at.split('/').length + 1 : 1) && (!at || f.path.startsWith(at + '/')))
        if (at) next.add(at)
        if (kids.length !== 1) { kids.forEach((k) => next.add(k.path)); break }
        at = kids[0].path
      }
      return next
    })
  }).catch(() => setData({ fixes: {}, folders: [] }))
  useEffect(() => { void load() }, [pack.id])

  const nodes = useMemo(() => {
    const m = new Map<string, Node>()
    for (const f of data?.folders ?? []) {
      const parts = f.path.split('/')
      m.set(f.path, { f, depth: parts.length - 1, name: parts[parts.length - 1].replace(/^!+/, '').replace(/_/g, ' '), kids: [] })
    }
    for (const [k, v] of m) { const up = k.split('/').slice(0, -1).join('/'); if (up) m.get(up)?.kids.push(k); void v }
    return m
  }, [data])

  // the rows to show: the open part of the tree, or every folder whose name matches
  const rows = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length) return [...nodes.values()].filter((nd) => words.every((w) => nd.f.path.toLowerCase().includes(w))).slice(0, 300)
    const out: Node[] = []
    const walk = (k: string) => { const nd = nodes.get(k)!; out.push(nd); if (expanded.has(k)) nd.kids.forEach(walk) }
    ;[...nodes.values()].filter((nd) => nd.depth === 0).forEach((nd) => walk(nd.f.path))
    return out
  }, [nodes, expanded, q])

  // how well the pack covers the kinds of room the generator makes
  const cover = useMemo(() => {
    const have = new Set<string>()
    for (const f of data?.folders ?? []) if (f.path.split('/').length === 1) Object.keys(f.fns).forEach((k) => have.add(k))
    const missing = (Object.keys(FUNCTIONS) as DressFn[]).filter((f) => !have.has(f))
    const rooms = ROOM_NEEDS.filter((r) => r.must.every((f) => have.has(f)))
    return { missing, rooms, total: ROOM_NEEDS.length }
  }, [data])

  const setFix = async (path: string, fix: FolderFix | null) => {
    await packsApi.patch(pack.id, { folders: { [path]: fix } })
    await load(); onChanged()
  }
  const toggle = (k: string) => setExpanded((e) => { const s = new Set(e); if (s.has(k)) s.delete(k); else s.add(k); return s })

  if (!data) return <p className="muted">Reading the folders…</p>
  return (
    <section className="ap-review" aria-label={`Folders of ${pack.name}`}>
      <div className="ap-cover">
        <b>What it covers</b>
        <p className="tt-hint">It can furnish {cover.rooms.length} of {cover.total} kinds of room on its own{cover.rooms.length < cover.total ? '; Chronicle’s drawings fill in the rest when both are chosen' : ''}.</p>
        {cover.missing.length > 0 && <p className="muted tt-hint">Nothing in it was read as: {cover.missing.map((f) => FUNCTIONS[f].name).join(', ')}. If a folder holds such things, say so below.</p>}
      </div>
      <input className="input" type="search" aria-label="Find a folder" placeholder="Find a folder: torches, tables, graves…" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="ap-folders" aria-label="Folders">
        {rows.map((nd) => {
          const f = nd.f, fix = data.fixes[f.path], top = Object.entries(f.fns).sort((a, b) => b[1] - a[1]).slice(0, 3)
          const what = fix?.skip ? 'skip' : fix?.fns ? (fix.fns.length ? fix.fns[0] : 'none') : ''
          return (
            <li key={f.path} style={{ paddingLeft: q ? 4 : 4 + nd.depth * 14 }} className={fix ? 'fixed' : ''}>
              {!q && nd.kids.length > 0
                ? <button className="btn ghost sm ap-twist" aria-label={`${expanded.has(f.path) ? 'Close' : 'Open'} ${nd.name}`} onClick={() => toggle(f.path)}>{expanded.has(f.path) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button>
                : <span className="ap-twist" />}
              {f.sample ? <img src={thumbUrl(packUrl(pack.id, f.sample))} alt="" width={32} height={32} loading="lazy" /> : <span className="ap-noimg" />}
              <span className="grow ap-name">
                <span title={f.path}>{q ? f.path.replace(/_/g, ' ') : nd.name}</span>
                <small className="muted">
                  {n(f.things)} {f.things === 1 ? 'thing' : 'things'}{f.skip === f.things ? ', left out' : f.furnishing ? `, ${n(f.furnishing)} for furnishing: ${top.map(([k, c]) => `${FUNCTIONS[k as DressFn].name} ${c}`).join(', ')}` : ', none for furnishing'}
                </small>
              </span>
              <Select className="input ap-sel" style={{ width: 170, flex: "none" }} value={what} title={`What the things in ${nd.name} are`} onChange={(v) => void setFix(f.path, v === '' ? (fix?.facing !== undefined ? { facing: fix.facing } : null) : { ...(fix?.facing !== undefined ? { facing: fix.facing } : {}), ...(v === 'skip' ? { skip: true } : v === 'none' ? { fns: [] } : { fns: [v as DressFn], skip: false }) })}>
                <option value="">As read</option>
                <option value="none">Not for furnishing</option>
                <option value="skip">Leave out</option>
                {FN_LIST.map((k) => <option key={k} value={k}>{FUNCTIONS[k].name}</option>)}
              </Select>
              <Select className="input ap-side" style={{ width: 190, flex: "none" }} value={fix?.facing === undefined ? '' : String(fix.facing)} title={`Which side of the pictures in ${nd.name} is the back (against a wall)`} onChange={(v) => {
                const rest: FolderFix = { ...(fix ?? {}) }
                delete rest.facing
                void setFix(f.path, v === '' ? (Object.keys(rest).length ? rest : null) : { ...rest, facing: Number(v) as FolderFix['facing'] })
              }}>
                {SIDES.map(([v, l]) => <option key={v} value={v}>{v ? `Back: ${l.toLowerCase()}` : `Back: as read (${SIDES.find((s) => s[0] === String(f.facing))?.[1].toLowerCase() ?? 'top'})`}</option>)}
              </Select>
            </li>
          )
        })}
      </ul>
      {!rows.length && <p className="muted">No folder by that name.</p>}
      <p className="muted tt-hint">A correction applies to the folder and everything in it, unless a folder further in says otherwise. "Leave out" hides the folder from the map editor too.</p>
    </section>
  )
}

/** Which floors and wall each kind of dungeon gets from the packs: proposed by the rules, any of it chosen otherwise here. */
function LooksReview() {
  const [l, setL] = useState<PackLooks | null>(null)
  const [kind, setKind] = useState<DungeonKind>('classic')
  const load = () => packsApi.looks().then(setL).catch(() => setL({ floors: [], walls: [], chosen: {} }))
  useEffect(() => { void load() }, [])
  if (!l) return <p className="muted">Reading the floors and walls…</p>
  if (!l.floors.length && !l.walls.length) return <p className="muted">The packs have no floor textures or wall strips that Chronicle can read.</p>
  const chosen = l.chosen[kind] ?? {}
  const look = lookFor(kind, l.floors, l.walls, chosen)
  const save = async (c: LookChoice) => { await packsApi.chooseLook(kind, c); await load() }
  const wall = l.walls.find((w) => w.key === look.wall)
  const materials = MATERIALS.filter((m) => l.floors.some((f) => f.material === m.id))
  const pic = (pack: string, path: string) => thumbUrl(packUrl(pack, path))
  return (
    <section className="ap-review ap-looks" aria-label="Floors and walls from the packs">
      <div className="tt-row">
        <label className="sv-mini grow">Kind of dungeon
          <Select className="input" value={kind} onChange={(v) => setKind(v as DungeonKind)} title="Kind of dungeon whose floors and walls are shown">
            {Object.entries(DUNGEON_KINDS).map(([k, d]) => <option key={k} value={k}>{d.name}{l.chosen[k] ? ' (chosen)' : ''}</option>)}
          </Select>
        </label>
        <button className="btn ghost sm" disabled={!l.chosen[kind]} title="Forget what was chosen here; the rules propose again" onClick={() => void save({})}>Back to the proposal</button>
      </div>
      <ul className="ap-folders" aria-label="Wall and floors">
        <li className={chosen.wall !== undefined ? 'fixed' : ''}>
          {wall ? <img className="ap-strip" src={pic(wall.pack, wall.path)} alt="" loading="lazy" /> : <span className="ap-noimg" />}
          <span className="grow ap-name"><span>Walls</span><small className="muted">{wall ? [wall.name, wall.setting].filter(Boolean).join(', ') : 'drawn by Chronicle'}</small></span>
          <Select className="input ap-sel" style={{ width: 260, flex: 'none' }} value={look.wall ?? ''} title="Walls" onChange={(v) => void save({ ...chosen, wall: v })}>
            <option value="">Drawn by Chronicle</option>
            {l.walls.map((w) => <option key={w.key} value={w.key}>{w.name}{w.setting ? ` (${w.setting})` : ''}{w.rough ? ', rough' : ''}</option>)}
          </Select>
        </li>
        {materials.map((m) => {
          const key = look.floors?.[m.id as MaterialId], f = l.floors.find((x) => x.key === key)
          return (
            <li key={m.id} className={chosen.floors?.[m.id as MaterialId] ? 'fixed' : ''}>
              {f ? <img src={pic(f.pack, f.path)} alt="" width={32} height={32} loading="lazy" /> : <span className="ap-noimg" />}
              <span className="grow ap-name"><span>{m.name}</span><small className="muted">{f ? [f.name, f.setting].filter(Boolean).join(', ') : 'drawn by Chronicle'}</small></span>
              <Select className="input ap-sel" style={{ width: 260, flex: 'none' }} value={key ?? ''} title={`Floor: ${m.name}`} onChange={(v) => void save({ ...chosen, floors: { ...chosen.floors, [m.id]: v } })}>
                {l.floors.filter((x) => x.material === m.id).map((x) => <option key={x.key} value={x.key}>{x.name}{x.setting ? ` (${x.setting})` : ''}</option>)}
              </Select>
            </li>
          )
        })}
      </ul>
      <p className="muted tt-hint">Rooms are floored by what they are (a library with planks, a shrine with marble); each material is drawn with the texture chosen here. A map's floors and walls can also be changed on the Map tab of the map editor.</p>
    </section>
  )
}
