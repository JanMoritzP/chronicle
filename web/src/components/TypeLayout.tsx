import { ImagePlus, PanelRight, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { StatBlockBody, StatBlockEditor } from '../editor/StatBlock'
import { findTemplate, TEMPLATES } from '../editor/templates'
import { useTemplates } from '../editor/useTemplates'
import type { Block, BoxZone, Layout } from '../lib/pageTypes'
import { api } from '../api'
import { creatureSheet } from '../lib/creature'
import { alertDialog } from '../lib/dialog'
import { creatureFilter, useLibrary } from '../lib/library'
import { emptySheet, sheetOf, type Sheet } from '../lib/sheet'
import { LibraryInput, type Picked } from './LibraryInput'
import { LibraryField, refsOf } from './LibraryField'
import { Pf2eSheet } from './Pf2eSheet'
import { SheetView, type SheetPatch } from './SheetView'

export type TypeData = Record<string, any>

interface Props {
  layout: Layout
  data: TypeData
  readOnly: boolean
  setValue: (key: string, value: any) => void
  pickImage: () => Promise<string | null>
  body: ReactNode
  /** The page's structured sheet; creature stat blocks draw and edit it instead of the old text form. */
  sheet?: {
    value: Sheet | null; set: (patch: SheetPatch) => void
    /** makes a Pathfinder 2e sheet for a page that has none, in a world that plays Pathfinder 2e */
    createPf2e?: () => void
    /** stores a first creature sheet (from the library or empty) on a page that has none */
    create?: (s: Sheet) => void
    /** the page's title and the world's 5e edition, for an empty sheet */
    name?: string; ruleset?: '5e' | '5e-2024'
  }
  /** zones the page's text already shows as boxes: they are left out here */
  inText?: Set<BoxZone>
  /** puts a zone into the text as a box */
  onMoveToText?: (zone: BoxZone) => void
  /** the page draws the top zone as its cover */
  coverTop?: boolean
}

function ImageBlock({ b, value, readOnly, set, pick }: { b: Extract<Block, { type: 'image' }>; value?: string; readOnly: boolean; set: (v: string | null) => void; pick: () => Promise<string | null> }) {
  if (!value && readOnly) return null
  return (
    <div className={`tl-image ${value ? b.shape : 'empty'}`}>
      {value ? (
        <>
          <img src={value} alt={b.label ?? b.key} draggable={false} />
          {!readOnly && (
            <div className="tl-image-actions">
              <button className="icon-btn" title="Replace image" onClick={async () => { const u = await pick(); if (u) set(u) }}><ImagePlus size={14} /></button>
              <button className="icon-btn" title="Remove image" onClick={() => set(null)}><X size={14} /></button>
            </div>
          )}
        </>
      ) : (
        <button className="tl-image-empty" onClick={async () => { const u = await pick(); if (u) set(u) }}>
          <ImagePlus size={16} /> <span>Add {(b.label ?? (b.key === 'portrait' ? 'portrait' : 'picture')).toLowerCase()}</span>
        </button>
      )}
    </div>
  )
}

function StatBlockSlot({ b, value, readOnly, set, sheet }: { b: Extract<Block, { type: 'statblock' }>; value?: { template?: string; data?: Record<string, string> }; readOnly: boolean; set: (v: any) => void; sheet?: Props['sheet'] }) {
  const all = useTemplates()
  const [textForm, setTextForm] = useState(false)
  const template = findTemplate(all, value?.template ?? b.template) ?? TEMPLATES[0]
  const data = value?.data ?? {}
  if (sheet?.value?.ruleset === 'pf2e' && template.id.startsWith('5e-monster')) {
    return <div className="tl-statblock"><Pf2eSheet sheet={sheet.value} set={readOnly ? undefined : sheet.set} /></div>
  }
  if (sheet?.createPf2e && !sheet.value && !readOnly && template.id.startsWith('5e-monster')) {
    return (
      <div className="tl-statblock">
        <button className="btn sm primary" onClick={sheet.createPf2e}>Use a Pathfinder 2e sheet</button>
        <p className="muted" style={{ fontSize: 13 }}>This world plays Pathfinder 2e. The old 5e text form is below.</p>
        <StatBlockEditor template={template} data={data} onChange={(k, v, extra) => set({ template: template.id, data: { ...data, [k]: v, ...extra } })} onTemplate={(id) => set({ template: id, data })} />
      </div>
    )
  }
  if (sheet?.create && !sheet.value && !sheet.createPf2e && !readOnly && !textForm && template.id.startsWith('5e-monster')) {
    return <div className="tl-statblock"><CreatureStart name={sheet.name ?? ''} ruleset={sheet.ruleset ?? '5e'} create={sheet.create} textForm={() => setTextForm(true)} /></div>
  }
  if (sheet?.value && template.id.startsWith('5e-monster') && !textForm) {
    return (
      <div className="tl-statblock">
        <SheetView sheet={sheet.value} set={readOnly ? undefined : sheet.set} />
        {!readOnly && <div className="sb-toolbar"><button className="btn sm" title="Edit the old text form. The sheet is rebuilt from it." onClick={() => setTextForm(true)}>Edit as text form</button></div>}
      </div>
    )
  }
  return (
    <div className="tl-statblock">
      {readOnly
        ? <StatBlockBody template={template} data={data} />
        : <StatBlockEditor template={template} data={data} onChange={(k, v, extra) => set({ template: template.id, data: { ...data, [k]: v, ...extra } })} onTemplate={(id) => set({ template: id, data })} />}
    </div>
  )
}

/** A Monster page without a stat block yet: a creature of the library (or a monster page of the world) to start from, or an empty one. */
function CreatureStart({ name, ruleset, create, textForm }: { name: string; ruleset: '5e' | '5e-2024'; create: (s: Sheet) => void; textForm: () => void }) {
  const [q, setQ] = useState('')
  const index = useLibrary((s) => s.index)
  const start = async (p: Picked) => {
    if (p.entry) { const s = creatureSheet(p.entry); if (s) create(s); return }
    if (p.pageId) {
      const s = sheetOf((await api.getPage(p.pageId)).props)
      if (s && s.kind !== 'character') create(s)
    }
  }
  return (
    <div className="statblock sb-classic sb-font-serif sv sv-start">
      <div className="sb-name">{name || 'New creature'}</div>
      <div className="sb-sub">No stat block yet</div>
      <hr className="sb-rule" />
      <LibraryInput className="sv-text sv-fill" value={q} onChange={setQ} label="Start from a library creature" placeholder="Start from a creature: goblin, adult red dragon"
        categories={['creature']} filter={creatureFilter(index, ruleset)} onAdd={(p) => { start(p).catch((e) => alertDialog(e.message)) }} />
      <p className="muted">Everything it has can be changed afterwards. Or start from nothing:</p>
      <div className="sb-toolbar" style={{ justifyContent: 'flex-start' }}>
        <button className="btn sm primary" onClick={() => create({ ...emptySheet(ruleset), name })}>Empty stat block</button>
        <button className="btn sm ghost" onClick={textForm}>Use the text form</button>
      </div>
    </div>
  )
}

function FieldsBlock({ b, data, readOnly, set }: { b: Extract<Block, { type: 'fields' }>; data: TypeData; readOnly: boolean; set: (k: string, v: any) => void }) {
  const shown = readOnly ? b.fields.filter((f) => (f.library ? refsOf(data[f.key]).length > 0 : data[f.key])) : b.fields
  if (!shown.length) return null
  return (
    <div className="tl-fields">
      {b.title && <h4>{b.title}</h4>}
      {shown.map((f) => f.library ? (
        <div key={f.key} className="tl-field">
          <span>{f.label}</span>
          <LibraryField def={f} value={data[f.key]} readOnly={readOnly} onChange={(v) => set(f.key, v)} />
        </div>
      ) : (
        <label key={f.key} className="tl-field">
          <span>{f.label}</span>
          {readOnly ? <div>{data[f.key]}</div> : f.multiline
            ? <textarea className="tl-input" rows={2} value={data[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
            : <input className="tl-input" value={data[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />}
        </label>
      ))}
    </div>
  )
}

type BlockProps = Pick<Props, 'data' | 'readOnly' | 'setValue' | 'pickImage' | 'sheet'> & { body?: ReactNode }

/** The blocks of one zone. Also used by the box that shows a zone inside the text. */
export function ZoneBlocks({ blocks, zone, data, readOnly, setValue, pickImage, sheet, body }: BlockProps & { blocks: Block[]; zone: string }) {
  return (
    <>
      {blocks.map((b, i) => {
        const k = `${zone}-${i}`
        switch (b.type) {
          case 'body': return body ? <div key={k} className="editor">{body}</div> : null
          case 'image': return <ImageBlock key={k} b={b} value={data[b.key]} readOnly={readOnly} set={(v) => setValue(b.key, v)} pick={pickImage} />
          case 'statblock': return <StatBlockSlot key={k} b={b} value={data[b.key]} readOnly={readOnly} set={(v) => setValue(b.key, v)} sheet={sheet} />
          case 'fields': return <FieldsBlock key={k} b={b} data={data} readOnly={readOnly} set={setValue} />
        }
      })}
    </>
  )
}

export function TypeLayout({ layout, data, readOnly, setValue, pickImage, body, sheet, inText, onMoveToText, coverTop }: Props) {
  const shown = (z: BoxZone) => !inText?.has(z) && !(z === 'top' && coverTop)
  const render = (blocks: Block[], zone: string) => <ZoneBlocks blocks={blocks} zone={zone} data={data} readOnly={readOnly} setValue={setValue} pickImage={pickImage} sheet={sheet} body={body} />
  const move = (z: BoxZone) => !readOnly && onMoveToText && (
    <button className="btn ghost sm tl-move" title="Show these blocks as a box inside the text, where you can move it, put it left or right and change its width" onClick={() => onMoveToText(z)}>
      <PanelRight size={13} /> Move into the text
    </button>
  )
  const side = shown('side') ? layout.side : []
  const columns = side.length > 0 && layout.columns !== 'single'
  // a zone that sits in the text keeps its body: the text has to stay where the layout put it
  const bodyOnly = (blocks: Block[]) => blocks.filter((b) => b.type === 'body')
  const top = shown('top') ? layout.top : bodyOnly(layout.top)
  const bottom = shown('bottom') ? layout.bottom : bodyOnly(layout.bottom)
  const sideInMain = layout.columns === 'single' || !shown('side') ? (shown('side') ? layout.side : bodyOnly(layout.side)) : []
  return (
    <div className="tl">
      {top.length > 0 && <div className="tl-top">{render(top, 'top')}{top.some((b) => b.type !== 'body') && move('top')}</div>}
      {columns ? (
        <div className={`tl-cols ${layout.columns} ${layout.flow}${layout.flow === 'columns' && layout.sticky ? ' sticky' : ''}`} style={{ ['--side' as any]: `${layout.sideWidth}px` }}>
          <div className="tl-side">{render(side, 'side')}{side.some((b) => b.type !== 'body') && move('side')}</div>
          <div className="tl-main">{render(layout.main, 'main')}</div>
        </div>
      ) : (
        <div className="tl-main">{render([...sideInMain, ...layout.main], 'main')}</div>
      )}
      {bottom.length > 0 && <div className="tl-bottom">{render(bottom, 'bottom')}{bottom.some((b) => b.type !== 'body') && move('bottom')}</div>}
    </div>
  )
}
