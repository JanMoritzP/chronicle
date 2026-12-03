import { ChevronLeft, ChevronRight, Eye, EyeOff, Folder, Image as ImageIcon, Lock, Package, Search, Shapes, Unlock, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, catalogItem, searchCatalog, type Category } from '../tabletop/mapObjects'
import { catalogThumb, type MapLayer } from '../tabletop/mapRender'
import { ROLE_NAMES } from '../tabletop/dungeonFoes'
import { FOE_ROLES, itemOf, OPENINGS, WALL_KINDS, type DocFoe, type DocLabel, type DocLight, type DocObject, type DocOpening, type DocWallLine, type MapDoc, type Ref } from '../tabletop/mapdoc'
import { packsApi, thumbUrl, type PackFolder, type PackSummary } from '../lib/assetPacks'
import { layerOf, packUrl, type PackGroup } from '../tabletop/packs'
import { Select } from './Select'

// The map editor's side panel: the objects to place (searchable, by category), what is selected and its settings, and the layers.

/** A picture of the world's own, as the uploads list gives it. */
export interface WorldPicture { url: string; filename: string; tags: string[] }

/** What the next click places: a drawing of the catalog, or a picture (of a pack: with its own size, layer and variants). */
export type ObjectPick = { kind: string; image?: string; w?: number; h?: number; layer?: 'floor' | 'object' | 'top'; variants?: string[] }

type Source = 'packs' | 'pictures' | 'drawings'
type TileSize = 's' | 'm' | 'l'
/** A thing picked from a pack lately, to pick again from the top of the packs. */
interface Recent { pick: ObjectPick; name: string; thumb: string }

const PREFS = 'chronicle.mapPalette'
const loadPrefs = (): { source?: Source; tile?: TileSize; recent?: Recent[] } => { try { return JSON.parse(localStorage.getItem(PREFS) ?? '{}') } catch { return {} } }
const savePrefs = (p: { source?: Source; tile?: TileSize; recent?: Recent[] }) => { try { localStorage.setItem(PREFS, JSON.stringify({ ...loadPrefs(), ...p })) } catch { /* private window */ } }
const TILES: Record<TileSize, { min: number; img: number; name: string }> = { s: { min: 74, img: 44, name: 'Small' }, m: { min: 98, img: 60, name: 'Medium' }, l: { min: 140, img: 104, name: 'Large' } }

/** A grid of things to place, at the size the GM chose. */
function Tiles({ label, tile, children }: { label: string; tile: TileSize; children: React.ReactNode }) {
  const t = TILES[tile]
  return <div className={`me-grid me-tiles-${tile}`} role="listbox" aria-label={label} style={{ '--tile': `${t.min}px`, '--thumb': `${t.img}px` } as React.CSSProperties}>{children}</div>
}

export function ObjectPalette({ pick, onPick, pictures, packs = [], onUpload }: { pick: ObjectPick; onPick: (p: ObjectPick) => void; pictures: WorldPicture[] | null; packs?: PackSummary[]; onUpload: () => void }) {
  const prefs = useMemo(loadPrefs, [])
  const [q, setQ] = useState('')
  // the GM's own asset packs come first; the built-in drawings are there when there are none
  const [source, setSourceState] = useState<Source>(() => (prefs.source && (prefs.source !== 'packs' || packs.length) ? prefs.source : packs.length ? 'packs' : 'drawings'))
  useEffect(() => { if (packs.length && !prefs.source) setSourceState('packs') }, [packs.length, prefs.source])
  const setSource = (s: Source) => { setSourceState(s); savePrefs({ source: s }) }
  const [tile, setTileState] = useState<TileSize>(prefs.tile ?? 'm')
  const setTile = (t: TileSize) => { setTileState(t); savePrefs({ tile: t }) }
  const [cat, setCat] = useState<Category | ''>('')
  const items = useMemo(() => (source === 'drawings' ? searchCatalog(q, cat) : []), [q, cat, source])
  const pics = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (pictures ?? []).filter((p) => words.every((w) => p.filename.toLowerCase().includes(w) || p.tags.some((t) => t.includes(w))))
  }, [pictures, q])
  // the categories are one row that scrolls sideways; a mouse wheel scrolls it too
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = chips.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return
      const max = el.scrollWidth - el.clientWidth
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return
      e.preventDefault(); el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [source])
  const placeholder = source === 'packs' ? 'Find in your asset packs: throne, barrel, tree…' : source === 'pictures' ? 'Find your pictures by name or tag' : 'Find a drawing: barrel, altar, tree…'
  return (
    <div className="me-palette">
      <div className="me-pal-head">
        <div className="me-search">
          <Search size={17} className="me-search-icon" />
          <input className="input" type="search" placeholder={placeholder} aria-label="Find an object" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && q) { e.stopPropagation(); setQ('') } }} />
          {q && <button className="me-search-clear" aria-label="Clear the search" title="Clear the search" onClick={() => setQ('')}><X size={14} /></button>}
        </div>
        <div className="me-sources" role="group" aria-label="Where from">
          {packs.length > 0 && <button aria-pressed={source === 'packs'} className={source === 'packs' ? 'on' : ''} onClick={() => setSource('packs')}><Package size={14} /> Asset packs</button>}
          <button aria-pressed={source === 'pictures'} className={source === 'pictures' ? 'on' : ''} onClick={() => setSource('pictures')}><ImageIcon size={14} /> Your pictures</button>
          <button aria-pressed={source === 'drawings'} className={source === 'drawings' ? 'on' : ''} onClick={() => setSource('drawings')} title="Simple drawings built into Chronicle"><Shapes size={14} /> Drawings</button>
        </div>
        {source === 'drawings' && (
          <div className="me-chips" role="group" aria-label="Categories" ref={chips}>
            <button className={cat === '' ? 'on' : ''} onClick={() => setCat('')}>All</button>
            {CATEGORIES.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}
          </div>
        )}
      </div>
      {source === 'packs' && <PackBrowser packs={packs} q={q} setQ={setQ} pick={pick} onPick={onPick} tile={tile} setTile={setTile} recent={prefs.recent ?? []} />}
      {source === 'drawings' && (
        <>
          <div className="me-bar">
            <span className="me-count muted grow">{items.length} {items.length === 1 ? 'drawing' : 'drawings'}{cat ? ` in ${cat.toLowerCase()}` : ''}{q ? ` for "${q}"` : ''}</span>
            <TileSwitch tile={tile} setTile={setTile} />
          </div>
          <Tiles label="Objects" tile={tile}>
            {items.map((c) => (
              <button key={c.id} role="option" aria-selected={pick.kind === c.id} className={pick.kind === c.id ? 'on' : ''} title={`${c.name} (${c.category}): ${c.tags.join(', ')}`} onClick={() => onPick({ kind: c.id })}>
                <img src={catalogThumb(c.id)} alt="" />
                <span>{c.name}</span>
              </button>
            ))}
          </Tiles>
          {!items.length && <p className="muted tt-hint">Nothing by that name. Try another category, or a word like "camp" or "temple".</p>}
          {packs.length > 0 && q && <button className="btn sm" onClick={() => setSource('packs')}><Package size={13} /> Look for "{q}" in your asset packs</button>}
        </>
      )}
      {(source === 'pictures' || (q && source === 'drawings' && pics.length > 0)) && (
        <>
          {source !== 'pictures' && <b className="me-sub">Your pictures</b>}
          {source === 'pictures' && (
            <div className="me-bar">
              <span className="me-count muted grow">{pics.length} {pics.length === 1 ? 'picture' : 'pictures'}</span>
              <TileSwitch tile={tile} setTile={setTile} />
            </div>
          )}
          <Tiles label="Your pictures" tile={tile}>
            {pics.map((p) => (
              <button key={p.url} role="option" aria-selected={pick.image === p.url} className={pick.image === p.url ? 'on' : ''} title={`${p.filename}${p.tags.length ? `: ${p.tags.join(', ')}` : ''}`} onClick={() => onPick({ kind: 'image', image: p.url })}>
                <img src={p.url} alt="" loading="lazy" />
                <span>{p.filename.replace(/\.[a-z0-9]+$/i, '')}</span>
              </button>
            ))}
          </Tiles>
          {source === 'pictures' && !pics.length && <p className="muted tt-hint">{pictures === null ? 'Loading…' : q ? 'None of your pictures by that name.' : 'No pictures yet. Upload one, or tag your uploads in the asset library to find them here.'}</p>}
          <button className="btn sm" onClick={onUpload}><Upload size={13} /> Upload a picture</button>
        </>
      )}
    </div>
  )
}

function TileSwitch({ tile, setTile }: { tile: TileSize; setTile: (t: TileSize) => void }) {
  return (
    <div className="me-tilesize" role="group" aria-label="Size of the pictures">
      {(['s', 'm', 'l'] as TileSize[]).map((t) => (
        <button key={t} aria-pressed={tile === t} className={tile === t ? 'on' : ''} title={`${TILES[t].name} pictures`} aria-label={`${TILES[t].name} pictures`} onClick={() => setTile(t)}>
          <span style={{ width: 6 + ['s', 'm', 'l'].indexOf(t) * 3, height: 6 + ['s', 'm', 'l'].indexOf(t) * 3 }} />
        </button>
      ))}
    </div>
  )
}

const nice = (s: string) => s.replace(/^!+/, '').replace(/_/g, ' ')

/** One thing of a pack: its picture, name, size and how many looks it has. */
function PackTile({ id, g, pick, onPick }: { id: string; g: PackGroup; pick: ObjectPick; onPick: (p: ObjectPick, r: Recent) => void }) {
  const url = packUrl(id, g.variants[0])
  const on = !!pick.variants && pick.variants[0] === url
  // the dungeon generator leaves these out (a folder of clutter, something broken, or nothing a room asks for); they are placed by hand
  const handOnly = g.skip || g.worn || !g.fns.length
  return (
    <button role="option" aria-selected={on} className={`${on ? 'on' : ''}${handOnly ? ' handonly' : ''}`} title={`${g.name}, ${g.w} × ${g.h} cells${g.variants.length > 1 ? `, ${g.variants.length} variants` : ''}${handOnly ? '. Not used by the dungeon generator' : ''}`}
      onClick={() => onPick({ kind: 'image', image: url, w: g.w, h: g.h, layer: layerOf(g.fns), variants: g.variants.map((v) => packUrl(id, v)) }, { pick: { kind: 'image', image: url, w: g.w, h: g.h, layer: layerOf(g.fns), variants: g.variants.map((v) => packUrl(id, v)) }, name: g.name, thumb: thumbUrl(url) })}>
      <img src={thumbUrl(url)} alt="" loading="lazy" />
      <span>{g.name}</span>
      <small className="muted">{g.w} × {g.h}{g.variants.length > 1 ? ` · ${g.variants.length} looks` : ''}</small>
    </button>
  )
}

/**
 * The GM's asset packs: all of them at first (with what was picked lately), then a pack's folders. A search from the top looks through every
 * pack at once; inside a pack it looks in the folder that is open, and can be widened to every pack again.
 */
function PackBrowser({ packs, q, setQ, pick, onPick, tile, setTile, recent: recent0 }: {
  packs: PackSummary[]; q: string; setQ: (q: string) => void; pick: ObjectPick; onPick: (p: ObjectPick) => void; tile: TileSize; setTile: (t: TileSize) => void; recent: Recent[]
}) {
  const ready = packs.filter((p) => p.status === 'ready')
  // with one pack there is nothing to choose: it opens at once
  const [id, setId] = useState(ready.length === 1 ? ready[0].id : '')
  const only = ready.length === 1 && packs.length === 1 ? ready[0].id : ''
  useEffect(() => { if (only) setId(only) }, [only])
  const [folder, setFolder] = useState('')
  const [folders, setFolders] = useState<PackFolder[] | null>(null)
  const [res, setRes] = useState<{ total: number; items: PackGroup[] } | null>(null)
  const [everywhere, setEverywhere] = useState<{ id: string; total: number; items: PackGroup[] }[] | null>(null)
  const [limit, setLimit] = useState(60)
  const [recent, setRecent] = useState(recent0)
  const choose = (p: ObjectPick, r: Recent) => {
    onPick(p)
    const next = [r, ...recent.filter((x) => x.pick.image !== r.pick.image)].slice(0, 12)
    setRecent(next); savePrefs({ recent: next })
  }
  useEffect(() => {
    if (!id) { setFolders(null); return }
    let live = true
    setFolders(null); setFolder(''); setRes(null)
    packsApi.folders(id).then((d) => {
      if (!live) return
      setFolders(d.folders)
      // start where the pack starts to branch (packs often wrap everything in one folder)
      let at = ''
      for (;;) {
        const kids = d.folders.filter((f) => f.path.split('/').length === (at ? at.split('/').length + 1 : 1) && (!at || f.path.startsWith(at + '/')))
        if (kids.length !== 1) break
        at = kids[0].path
      }
      setFolder(at)
    }).catch(() => { if (live) setFolders([]) })
    return () => { live = false }
  }, [id])
  useEffect(() => { setLimit(60) }, [id, folder, q])
  // inside a pack: its folder, or the search in it
  useEffect(() => {
    if (!id || folders === null) return
    let live = true
    const t = setTimeout(() => packsApi.search(id, { q, folder, limit, all: true }).then((r) => { if (live) setRes(r) }).catch(() => { if (live) setRes({ total: 0, items: [] }) }), 200)
    return () => { live = false; clearTimeout(t) }
  }, [id, folder, q, limit, folders])
  // at the top: a search through every pack
  useEffect(() => {
    if (id || !q.trim()) { setEverywhere(null); return }
    let live = true
    const t = setTimeout(() => {
      Promise.all(ready.map((p) => packsApi.search(p.id, { q, limit: 40, all: true }).then((r) => ({ id: p.id, ...r })).catch(() => ({ id: p.id, total: 0, items: [] as PackGroup[] }))))
        .then((all) => { if (live) setEverywhere(all) })
    }, 200)
    return () => { live = false; clearTimeout(t) }
  }, [id, q, ready.map((p) => p.id).join()])

  const nameOf = (pid: string) => packs.find((p) => p.id === pid)?.name ?? 'Pack'
  const depth = folder ? folder.split('/').length : 0
  const subs = (folders ?? []).filter((f) => f.path.split('/').length === depth + 1 && (!folder || f.path.startsWith(folder + '/')))
  const crumbs = folder ? folder.split('/') : []
  const up = () => (crumbs.length ? setFolder(crumbs.slice(0, -1).join('/')) : packs.length > 1 ? setId('') : undefined)

  // ---- the top: every pack ----
  if (!id) {
    const found = (everywhere ?? []).filter((r) => r.items.length)
    return (
      <>
        {!q && recent.length > 0 && (
          <>
            <b className="me-sub">Used lately</b>
            <Tiles label="Used lately" tile="s">
              {recent.map((r) => {
                const on = !!pick.variants && pick.variants[0] === r.pick.image
                return <button key={r.pick.image} role="option" aria-selected={on} className={on ? 'on' : ''} title={r.name} onClick={() => choose(r.pick, r)}><img src={r.thumb} alt="" loading="lazy" /><span>{r.name}</span></button>
              })}
            </Tiles>
          </>
        )}
        {!q && (
          <>
            <b className="me-sub">Your packs</b>
            <div className="me-folders me-packs" role="group" aria-label="Packs">
              {packs.map((p) => (
                <button key={p.id} disabled={p.status !== 'ready'} onClick={() => setId(p.id)}>
                  <Package size={20} className="me-folder-icon" />
                  <span className="grow"><b>{p.name}</b><small className="muted">{p.status === 'ready' ? `${p.pictures} pictures` : p.status === 'scanning' ? `Reading… ${p.total ? Math.round((p.done / p.total) * 100) : 0}%` : 'Could not be read'}</small></span>
                  <ChevronRight size={15} className="muted" />
                </button>
              ))}
            </div>
          </>
        )}
        {q && (
          <>
            <div className="me-bar">
              <span className="me-count muted grow">{everywhere === null ? 'Looking…' : `${found.reduce((n, r) => n + r.total, 0)} found in all packs`}</span>
              <TileSwitch tile={tile} setTile={setTile} />
            </div>
            {found.map((r) => (
              <section key={r.id} className="me-found">
                {ready.length > 1 && <b className="me-sub">{nameOf(r.id)} <span className="muted">· {r.total}</span></b>}
                <Tiles label={ready.length > 1 ? `Found in ${nameOf(r.id)}` : 'Pictures of the pack'} tile={tile}>
                  {r.items.map((g) => <PackTile key={g.key} id={r.id} g={g} pick={pick} onPick={choose} />)}
                </Tiles>
                {r.total > r.items.length && <button className="btn sm" onClick={() => setId(r.id)}>All {r.total} in {nameOf(r.id)}</button>}
              </section>
            ))}
            {everywhere !== null && !found.length && <p className="muted tt-hint">Nothing by that name in your packs. Try another word, or the drawings.</p>}
          </>
        )}
      </>
    )
  }

  // ---- inside a pack ----
  const here = crumbs.length ? nice(crumbs[crumbs.length - 1]) : nameOf(id)
  return (
    <>
      <nav className="me-crumbs" aria-label="Folder">
        <button className="me-up" disabled={!crumbs.length && packs.length < 2} aria-label={crumbs.length ? 'Up one folder' : 'All packs'} title={crumbs.length ? 'Up one folder' : 'All packs'} onClick={up}><ChevronLeft size={15} /></button>
        <div className="me-crumb-path">
          {packs.length > 1 && <span><button onClick={() => setId('')}>All packs</button><ChevronRight size={12} className="muted" /></span>}
          <button className={!crumbs.length ? 'here' : ''} onClick={() => setFolder('')}>{nameOf(id)}</button>
          {crumbs.map((c, i) => <span key={i}><ChevronRight size={12} className="muted" /><button className={i === crumbs.length - 1 ? 'here' : ''} onClick={() => setFolder(crumbs.slice(0, i + 1).join('/'))}>{nice(c)}</button></span>)}
        </div>
      </nav>
      {!q && subs.length > 0 && (
        <div className="me-folders" role="group" aria-label="Folders in it">
          {subs.map((f) => (
            <button key={f.path} onClick={() => setFolder(f.path)}>
              {f.sample ? <img src={thumbUrl(packUrl(id, f.sample))} alt="" width={28} height={28} loading="lazy" /> : <Folder size={18} className="me-folder-icon" />}
              <span className="grow">{nice(f.path.split('/').pop()!)}{f.furnishing === 0 && <small className="me-handonly" title="The dungeon generator does not furnish rooms with these; you can place them yourself">by hand only</small>}</span>
              <span className="muted" title="Things in it, with its folders">{f.things}</span>
              <ChevronRight size={14} className="muted" />
            </button>
          ))}
        </div>
      )}
      <div className="me-bar">
        <span className="me-count muted grow">{res ? `${res.total} ${q ? `found in ${here}` : subs.length ? `in ${here} and its folders` : `in ${here}`}` : 'Loading…'}</span>
        <TileSwitch tile={tile} setTile={setTile} />
      </div>
      {q && <button className="btn sm ghost me-widen" onClick={() => setId('')}><Search size={13} /> Look in all packs instead</button>}
      <Tiles label="Pictures of the pack" tile={tile}>
        {(res?.items ?? []).map((g) => <PackTile key={g.key} id={id} g={g} pick={pick} onPick={choose} />)}
      </Tiles>
      {res && !res.items.length && <p className="muted tt-hint">{q ? `Nothing by that name in ${here}.` : 'Nothing in this folder.'}</p>}
      {res && res.total > res.items.length && <button className="btn sm" onClick={() => setLimit((l) => l + 120)}>Show more ({res.total - res.items.length} left)</button>}
      {q && <button className="btn sm ghost" onClick={() => setQ('')}><X size={13} /> Clear the search</button>}
    </>
  )
}

const LAYER_NAMES: [MapLayer, string][] = [['floor', 'Floor'], ['terrain', 'Terrain'], ['walls', 'Walls and doors'], ['objects', 'Objects'], ['lights', 'Lights'], ['labels', 'Labels'], ['creatures', 'Creatures']]

export function LayersPanel({ hidden, locked, onToggle }: { hidden: Set<MapLayer>; locked: Set<MapLayer>; onToggle: (layer: MapLayer, what: 'hidden' | 'locked') => void }) {
  return (
    <ul className="me-layers" aria-label="Layers">
      {LAYER_NAMES.map(([id, name]) => (
        <li key={id}>
          <span className="grow">{name}</span>
          <button className="btn ghost sm" aria-label={hidden.has(id) ? `Show ${name}` : `Hide ${name}`} title={hidden.has(id) ? 'Show' : 'Hide'} onClick={() => onToggle(id, 'hidden')}>{hidden.has(id) ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          {id !== 'floor' && id !== 'terrain' && <button className="btn ghost sm" aria-label={locked.has(id) ? `Unlock ${name}` : `Lock ${name}`} title={locked.has(id) ? 'Unlock: can be selected again' : 'Lock: cannot be selected or moved'} onClick={() => onToggle(id, 'locked')}>{locked.has(id) ? <Lock size={14} /> : <Unlock size={14} />}</button>}
        </li>
      ))}
    </ul>
  )
}

const numIn = (label: string, value: number, set: (n: number) => void, opts: { min: number; max: number; step?: number }) => (
  <label className="sv-mini">{label}
    <input className="input tt-num" type="number" min={opts.min} max={opts.max} step={opts.step ?? 1} value={Number(value.toFixed(2))} aria-label={label}
      onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) set(Math.min(opts.max, Math.max(opts.min, n))) }} />
  </label>
)

/** The settings of what is selected. Changes go straight into the map (each one undoable). */
export function Inspector({ doc, sel, onPatch, onDelete }: { doc: MapDoc; sel: Ref[]; onPatch: (r: Ref, patch: Record<string, unknown>) => void; onDelete: () => void }) {
  const [text, setText] = useState('')
  const one = sel.length === 1 ? sel[0] : null
  const item = one ? itemOf(doc, one) : undefined
  useEffect(() => { if (one?.t === 'label' && item) setText((item as DocLabel).text) }, [one?.id])
  if (!sel.length) return null
  if (!one || !item) return (
    <div className="me-inspector">
      <b>{sel.length} selected</b>
      <p className="muted tt-hint">Drag to move them together. Q and E turn objects, [ and ] change their size.</p>
      <button className="btn sm danger" onClick={onDelete}>Delete</button>
    </div>
  )
  const patch = (p: Record<string, unknown>) => onPatch(one, p)
  return (
    <div className="me-inspector">
      {one.t === 'object' && (() => {
        const o = item as DocObject, c = catalogItem(o.kind)
        return (
          <>
            <b>{c?.name ?? 'Picture'}</b>
            <div className="tt-row">
              {numIn('Wide', o.w, (n) => patch({ w: n }), { min: 0.1, max: 40, step: 0.1 })}
              {numIn('Long', o.h, (n) => patch({ h: n }), { min: 0.1, max: 40, step: 0.1 })}
              {numIn('Turn', o.rot, (n) => patch({ rot: ((n % 360) + 360) % 360 }), { min: -360, max: 360, step: 15 })}
            </div>
            <label className="sv-mini">Layer
              <Select className="input" value={o.layer ?? c?.layer ?? 'object'} onChange={(v) => patch({ layer: v })} title="Which layer it lies on">
                <option value="floor">On the floor (under everything)</option><option value="object">Objects</option><option value="top">Above (canopies, chandeliers)</option>
              </Select>
            </label>
            <label className="tt-check"><input type="checkbox" checked={o.blocks ?? c?.blocks ?? false} onChange={(e) => patch({ blocks: e.target.checked })} />Blocks walking and sight on the table</label>
            {o.kind !== 'image' && <label className="tt-check"><input type="checkbox" checked={o.lit ?? !!c?.glow} onChange={(e) => patch({ lit: e.target.checked })} />Gives light</label>}
            <label className="tt-check"><input type="checkbox" checked={!!o.flip} onChange={(e) => patch({ flip: e.target.checked || undefined })} />Mirrored</label>
          </>
        )
      })()}
      {one.t === 'light' && (() => {
        const l = item as DocLight
        return (
          <>
            <b>Light</b>
            <div className="tt-row">
              {numIn('Bright radius', l.radius, (n) => patch({ radius: n }), { min: 1, max: 30, step: 0.5 })}
              <input className="tt-color" type="color" aria-label="Light colour" value={l.color} onChange={(e) => patch({ color: e.target.value })} />
            </div>
          </>
        )
      })()}
      {one.t === 'label' && (() => {
        const l = item as DocLabel
        return (
          <>
            <b>Label</b>
            <input className="input" aria-label="Label text" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} onBlur={() => text.trim() && text !== l.text && patch({ text: text.trim() })} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
            {numIn('Size', l.size, (n) => patch({ size: n }), { min: 0.2, max: 6, step: 0.1 })}
            <label className="tt-check"><input type="checkbox" checked={l.gm} onChange={(e) => patch({ gm: e.target.checked })} />Only the GM sees it (not in the picture)</label>
          </>
        )
      })()}
      {one.t === 'opening' && (() => {
        const o = item as DocOpening
        return (
          <>
            <b>Opening</b>
            <label className="sv-mini">Kind
              <Select className="input" value={o.kind} onChange={(v) => patch({ kind: v })} title="Kind of opening">{OPENINGS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select>
            </label>
            {numIn('Cells wide', o.len, (n) => patch({ len: Math.round(n) }), { min: 1, max: 30 })}
          </>
        )
      })()}
      {one.t === 'foe' && (() => {
        const f = item as DocFoe
        return (
          <>
            <b>{f.name}</b>
            <p className="muted tt-hint">{f.room ? `For the fight in room ${f.room}. ` : ''}Only the GM sees it here; it becomes a hidden token when the scene is made.</p>
            <label className="sv-mini">What it does
              <Select className="input" value={f.role} onChange={(v) => patch({ role: v })} title="What it does in the fight">{FOE_ROLES.map((r) => <option key={r} value={r}>{ROLE_NAMES[r].name}</option>)}</Select>
            </label>
          </>
        )
      })()}
      {one.t === 'wall' && (() => {
        const w = item as DocWallLine
        return (
          <>
            <b>Wall</b>
            <label className="sv-mini">Kind
              <Select className="input" value={w.kind} onChange={(v) => patch({ kind: v })} title="Kind of wall">{WALL_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select>
            </label>
          </>
        )
      })()}
      <button className="btn sm danger" onClick={onDelete}>Delete</button>
    </div>
  )
}
