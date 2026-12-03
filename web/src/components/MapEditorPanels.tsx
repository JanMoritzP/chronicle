import { Eye, EyeOff, Lock, Unlock, Upload } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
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

export function ObjectPalette({ pick, onPick, pictures, packs = [], onUpload }: { pick: ObjectPick; onPick: (p: ObjectPick) => void; pictures: WorldPicture[] | null; packs?: PackSummary[]; onUpload: () => void }) {
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<Category | '' | 'pictures' | 'packs'>('')
  const items = useMemo(() => (cat === 'pictures' || cat === 'packs' ? [] : searchCatalog(q, cat)), [q, cat])
  const pics = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (pictures ?? []).filter((p) => words.every((w) => p.filename.toLowerCase().includes(w) || p.tags.some((t) => t.includes(w))))
  }, [pictures, q])
  return (
    <div className="me-palette">
      <input className="input" type="search" placeholder="Find an object: barrel, altar, tree…" aria-label="Find an object" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="me-chips" role="group" aria-label="Categories">
        <button className={cat === '' ? 'on' : ''} onClick={() => setCat('')}>All</button>
        {CATEGORIES.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}
        <button className={cat === 'pictures' ? 'on' : ''} onClick={() => setCat('pictures')}>Your pictures</button>
        {packs.length > 0 && <button className={cat === 'packs' ? 'on' : ''} onClick={() => setCat('packs')}>Asset packs</button>}
      </div>
      {cat === 'packs' && <PackBrowser packs={packs} q={q} pick={pick} onPick={onPick} />}
      {cat !== 'pictures' && cat !== 'packs' && (
        <div className="me-grid" role="listbox" aria-label="Objects">
          {items.map((c) => (
            <button key={c.id} role="option" aria-selected={pick.kind === c.id} className={pick.kind === c.id ? 'on' : ''} title={`${c.name} (${c.category}): ${c.tags.join(', ')}`} onClick={() => onPick({ kind: c.id })}>
              <img src={catalogThumb(c.id)} alt="" width={44} height={44} />
              <span>{c.name}</span>
            </button>
          ))}
          {!items.length && <p className="muted tt-hint">Nothing by that name. Try a category, or a word like "camp" or "temple".</p>}
        </div>
      )}
      {(cat === 'pictures' || (q && cat !== 'packs' && pics.length > 0)) && (
        <>
          {cat !== 'pictures' && <b className="me-sub">Your pictures</b>}
          <div className="me-grid" role="listbox" aria-label="Your pictures">
            {pics.map((p) => (
              <button key={p.url} role="option" aria-selected={pick.image === p.url} className={pick.image === p.url ? 'on' : ''} title={`${p.filename}${p.tags.length ? `: ${p.tags.join(', ')}` : ''}`} onClick={() => onPick({ kind: 'image', image: p.url })}>
                <img src={p.url} alt="" width={44} height={44} loading="lazy" style={{ objectFit: 'contain' }} />
                <span>{p.filename.replace(/\.[a-z0-9]+$/i, '')}</span>
              </button>
            ))}
          </div>
          {cat === 'pictures' && !pics.length && <p className="muted tt-hint">{pictures === null ? 'Loading…' : 'No pictures yet. Upload one, or tag your uploads in the asset library to find them here.'}</p>}
          <button className="btn sm" onClick={onUpload}><Upload size={13} /> Upload a picture</button>
        </>
      )}
    </div>
  )
}

/** The pictures of an imported asset pack: walk its folders, or find things by words across the whole pack. */
function PackBrowser({ packs, q, pick, onPick }: { packs: PackSummary[]; q: string; pick: ObjectPick; onPick: (p: ObjectPick) => void }) {
  const [id, setId] = useState(packs[0]?.id ?? '')
  const [folder, setFolder] = useState('')
  const [folders, setFolders] = useState<PackFolder[] | null>(null)
  const [res, setRes] = useState<{ total: number; items: PackGroup[] } | null>(null)
  const [limit, setLimit] = useState(60)
  useEffect(() => {
    if (!id) return
    let live = true
    setFolders(null); setFolder('')
    packsApi.folders(id).then((d) => {
      if (!live) return
      setFolders(d.folders)
      // start where the pack starts to branch (packs often wrap everything in one folder)
      let at = ''
      for (;;) {
        const kids = d.folders.filter((f) => f.path.split('/').length === (at ? at.split('/').length + 1 : 1) && (!at || f.path.startsWith(at + '/')) && f.skip < f.things)
        if (kids.length !== 1) break
        at = kids[0].path
      }
      setFolder(at)
    }).catch(() => { if (live) setFolders([]) })
    return () => { live = false }
  }, [id])
  useEffect(() => { setLimit(60) }, [id, folder, q])
  useEffect(() => {
    if (!id || folders === null) return
    let live = true
    const t = setTimeout(() => packsApi.search(id, { q, folder, limit }).then((r) => { if (live) setRes(r) }).catch(() => { if (live) setRes({ total: 0, items: [] }) }), 200)
    return () => { live = false; clearTimeout(t) }
  }, [id, folder, q, limit, folders])

  const depth = folder ? folder.split('/').length : 0
  const subs = (folders ?? []).filter((f) => f.path.split('/').length === depth + 1 && (!folder || f.path.startsWith(folder + '/')) && f.skip < f.things)
  const crumbs = folder ? folder.split('/') : []
  const nice = (s: string) => s.replace(/^!+/, '').replace(/_/g, ' ')
  return (
    <>
      {packs.length > 1 && (
        <Select className="input" value={id} onChange={setId} title="Asset pack">
          {packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      )}
      <nav className="me-crumbs" aria-label="Folder">
        <button onClick={() => setFolder('')}>{packs.find((p) => p.id === id)?.name ?? 'Pack'}</button>
        {crumbs.map((c, i) => <span key={i}>/<button onClick={() => setFolder(crumbs.slice(0, i + 1).join('/'))}>{nice(c)}</button></span>)}
      </nav>
      {!q && subs.length > 0 && (
        <div className="me-folders" role="group" aria-label="Folders in it">
          {subs.map((f) => <button key={f.path} title={`${f.things} things`} onClick={() => setFolder(f.path)}>{nice(f.path.split('/').pop()!)}</button>)}
        </div>
      )}
      <div className="me-grid" role="listbox" aria-label="Pictures of the pack">
        {(res?.items ?? []).map((g) => {
          const url = packUrl(id, g.variants[0])
          const on = !!pick.variants && pick.variants[0] === url
          return (
            <button key={g.key} role="option" aria-selected={on} className={on ? 'on' : ''} title={`${g.name}, ${g.w} × ${g.h} cells${g.variants.length > 1 ? `, ${g.variants.length} variants` : ''}`}
              onClick={() => onPick({ kind: 'image', image: url, w: g.w, h: g.h, layer: layerOf(g.fns), variants: g.variants.map((v) => packUrl(id, v)) })}>
              <img src={thumbUrl(url)} alt="" width={44} height={44} loading="lazy" style={{ objectFit: 'contain' }} />
              <span>{g.name}</span>
            </button>
          )
        })}
      </div>
      {res && !res.items.length && <p className="muted tt-hint">{q ? 'Nothing in this pack by that name.' : 'Open a folder, or find things by name.'}</p>}
      {res && res.total > res.items.length && <button className="btn sm" onClick={() => setLimit((l) => l + 120)}>Show more ({res.total - res.items.length} left)</button>}
      {!res && <p className="muted tt-hint">Loading…</p>}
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
