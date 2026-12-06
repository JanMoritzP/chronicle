import { X } from 'lucide-react'
import { useState } from 'react'
import { sendTable, useTable, type Token } from '../tabletop/state'
import type { PageMeta } from '../types'
import { PagePicker } from './PagePicker'

// Summons and familiars: a player calls one beside their own token without needing the right to add tokens of any kind.
// It is played by the same people, acts right after its caller in a fight, and is dismissed by them when it goes.

export function SummonFields({ token }: { token: Token }) {
  const tokens = useTable((s) => s.tokens)
  const [name, setName] = useState('')
  const [page, setPage] = useState<PageMeta | null>(null)
  const [picking, setPicking] = useState(false)
  const summons = tokens.filter((t) => t.data.summonedBy === token.id)
  const call = () => {
    if (!name.trim()) return
    sendTable({ t: 'token.summon', from: token.id, name: name.trim(), ...(page ? { pageId: page.id } : {}) })
    setName('')
    setPage(null)
  }
  return (
    <div className="tt-form" role="group" aria-label="Summons and familiars">
      {summons.length > 0 && (
        <ul className="tt-tokens" aria-label="Called by this token">
          {summons.map((t) => (
            <li key={t.id} className="tt-row">
              <button className="btn ghost sm" onClick={() => useTable.setState({ selected: [t.id] })}><span className="tt-dot" style={{ background: t.color || '#6b7280' }} />{t.name}</button>
              <button className="btn ghost sm" aria-label={`Dismiss ${t.name}`} onClick={() => sendTable({ t: 'token.dismiss', id: t.id })}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
      <div className="tt-row">
        <input className="input" value={name} placeholder="Owl familiar" aria-label="Name of the summon" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && call()} />
        <button className="btn sm" disabled={!name.trim()} onClick={call}>Call it</button>
      </div>
      {page
        ? <div className="tt-row"><span className="muted">With the sheet of {page.title}</span><button className="btn ghost sm square" aria-label="Without a sheet" onClick={() => setPage(null)}><X size={13} /></button></div>
        : picking
          ? <PagePicker autoFocus placeholder="Find its creature page…" onPick={(p) => { setPage(p); setPicking(false); if (!name.trim()) setName(p.title) }} />
          : <button className="btn ghost sm" onClick={() => setPicking(true)}>Give it a creature sheet</button>}
      <p className="muted tt-hint">It appears beside {token.name || 'this token'} and is moved by the same people. In a fight it acts right after them.</p>
    </div>
  )
}
