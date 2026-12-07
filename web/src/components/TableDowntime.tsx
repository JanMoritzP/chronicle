import { useState } from 'react'
import { askText, confirmDialog } from '../lib/dialog'
import { sendTable, useTable } from '../tabletop/state'

// Between sessions: a player writes what their character does until the next game (craft, train, look into a rumour),
// and the GM answers when they can. A player sees their own, a GM everyone's. At a table played by post, whoever is away is told.

const when = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

export function Downtime() {
  const list = useTable((s) => s.downtime)
  const gm = useTable((s) => s.role === 'gm')
  const you = useTable((s) => s.you?.id)
  const [text, setText] = useState('')
  const post = () => { const t = text.trim(); if (!t) return; sendTable({ t: 'downtime.post', text: t }); setText('') }
  const open = list.filter((d) => !d.done)
  const done = list.filter((d) => d.done)
  const row = (d: (typeof list)[number]) => (
    <li key={d.id} className="tt-downtime">
      <small className="muted">{gm || d.user !== you ? `${d.name} · ` : ''}{when(d.at)}</small>
      <span>{d.text}</span>
      {d.done && <span className="tt-downtime-answer">{d.outcome || 'Done.'}</span>}
      <span className="row">
        {gm && <button className="btn sm" onClick={async () => { const o = await askText(d.done ? 'Change the answer' : 'Answer', { label: `What comes of it`, initial: d.outcome, okLabel: 'Answer' }); if (o !== null) sendTable({ t: 'downtime.resolve', id: d.id, outcome: o }) }}>{d.done ? 'Change the answer' : 'Answer'}</button>}
        {(gm || (d.user === you && !d.done)) && <button className="btn ghost sm" onClick={async () => { if (await confirmDialog('It is taken off the list.', { title: 'Remove this?', okLabel: 'Remove' })) sendTable({ t: 'downtime.delete', id: d.id }) }}>Remove</button>}
      </span>
    </li>
  )
  return (
    <div className="tt-form" role="group" aria-label="Between sessions">
      <small className="muted">{gm ? 'What the characters do until the next game. Answer when you can; the player is told.' : 'What your character does until the next game. The GM answers when they can.'}</small>
      {!gm && (
        <>
          <textarea className="input" rows={2} value={text} maxLength={2000} placeholder="Craft a potion of healing, ask around the docks about the ship…" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) post() }} aria-label="What your character does between sessions" />
          <button className="btn sm primary" disabled={!text.trim()} onClick={post}>Post</button>
        </>
      )}
      {gm && !list.length && <small className="muted">Nothing yet.</small>}
      {open.length > 0 && <><b>Waiting for an answer</b><ul className="tt-downtime-list">{open.map(row)}</ul></>}
      {done.length > 0 && <><b>Answered</b><ul className="tt-downtime-list">{done.map(row)}</ul></>}
    </div>
  )
}
