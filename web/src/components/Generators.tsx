import { Copy, Dices, FilePlus2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { runChain } from '../editor/chain'
import { useCan } from '../lib/access'
import { alertDialog } from '../lib/dialog'
import { FIELD_LABELS, GENERATORS, makeName, NAME_STYLES, type GeneratorId, type NameStyle } from '../lib/generators'
import { useStore } from '../store'
import { Select } from './Select'

interface Result { id: number; kind: GeneratorId; fields: Record<string, string> }
let next = 1

const asText = (r: Result) => Object.entries(r.fields).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${v}`).join('\n')
// the chain language keeps text in braces; braces and plus signs in a result would end it early
const safe = (s: string) => s.replace(/[{}+]/g, ' ')

/** A page made from a result: a person with their facts and a secret, an inn or shop with its owner, a hook as a quest. */
async function makePage(r: Result) {
  const f = r.fields
  const st = useStore.getState()
  const chain = (c: string) => { const out = runChain(c); return out.ok ? { type: 'doc', content: out.nodes } : undefined }
  if (r.kind === 'npc') {
    await st.createPage({ imported: true,
      title: f.name, type: 'person', props: { data: { race: f.species, class: cap(f.job) } },
      content: chain(`p{${safe(`${f.name} is a ${f.job} with ${f.look}.`)}}+h2{Personality}+p{${safe(`${cap(f.manner)}. Wants ${f.wants}.`)}}+secret{${safe(`${cap(f.secret)}.`)}}`),
    })
  } else if (r.kind === 'tavern' || r.kind === 'shop') {
    await st.createPage({ imported: true,
      title: f.name, type: 'location', props: { data: { kind: r.kind === 'tavern' ? 'Inn' : `Shop (${f.sells.toLowerCase()})` } },
      content: chain(`p{${safe(`Owner: ${f.owner}.`)}}+p{${safe(cap(f.detail))}}+h2{Rumours}+(ul>li*2)`),
    })
  } else if (r.kind === 'hook') {
    await st.createPage({ imported: true, title: f.hook.split(',')[0].slice(0, 80), type: 'quest', props: { data: { status: 'Rumoured' } }, content: chain(`p{${safe(f.hook)}}`) })
  } else {
    await st.createPage({ imported: true, title: f.name ?? GENERATORS[r.kind].label, content: chain(Object.entries(f).map(([k, v]) => `p{${safe(`${FIELD_LABELS[k] ?? k}: ${v}`)}}`).join('+')) })
  }
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Names, people, inns, shops, hooks and loot made up on the spot, to copy or keep as a page. */
export function GeneratorsView() {
  const canPages = useCan('pages')
  const [results, setResults] = useState<Result[]>([])
  const [style, setStyle] = useState<NameStyle>('common')
  const add = (kind: GeneratorId) => {
    const fields = kind === 'name' ? { name: makeName(style) } : ({ ...GENERATORS[kind].make() } as Record<string, string>)
    setResults((r) => [{ id: next++, kind, fields }, ...r].slice(0, 20))
  }
  const copy = async (r: Result) => {
    try { await navigator.clipboard.writeText(asText(r)) } catch { alertDialog('The browser did not allow copying.') }
  }
  return (
    <div className="view generators">
      <h1 style={{ marginTop: 0 }}><Dices size={26} style={{ verticalAlign: -3 }} /> Generators</h1>
      <p className="muted">Made up on the spot, for when the players ask the name of the barkeep. Copy a result, or keep it as a page.</p>
      <div className="row gen-buttons" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
        <span className="row" style={{ gap: 4 }}>
          <button className="btn" onClick={() => add('name')}>Name</button>
          <Select value={style} onChange={(v) => setStyle(v as NameStyle)} title="Style of name">
            {Object.entries(NAME_STYLES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
          </Select>
        </span>
        {(Object.keys(GENERATORS) as GeneratorId[]).filter((k) => k !== 'name').map((k) => (
          <button key={k} className="btn" onClick={() => add(k)}>{GENERATORS[k].label}</button>
        ))}
        {results.length > 0 && <button className="btn sm" onClick={() => setResults([])}><Trash2 size={14} /> Clear</button>}
      </div>
      {!results.length && <div className="muted">Pick what to make.</div>}
      <div className="gen-results">
        {results.map((r) => (
          <div key={r.id} className="gen-card" aria-label={GENERATORS[r.kind].label}>
            <div className="gen-kind muted">{GENERATORS[r.kind].label}</div>
            <dl>
              {Object.entries(r.fields).map(([k, v]) => <div key={k}><dt>{FIELD_LABELS[k] ?? k}</dt><dd>{v}</dd></div>)}
            </dl>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => copy(r)}><Copy size={13} /> Copy</button>
              {canPages && <button className="btn sm" onClick={() => makePage(r).catch((e) => alertDialog(e.message))}><FilePlus2 size={13} /> Make a page</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
