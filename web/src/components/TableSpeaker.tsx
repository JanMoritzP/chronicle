import { BookOpen, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { useTable } from '../tabletop/state'

// When the GM speaks as someone (/as Mayor, or speaking as a token): the others see that person's portrait large on the map for a
// while; the GM sees what the person's page says about playing them, beside the map, until it is closed.

const SHOWN_MS = 8000

export function SpeakerCard() {
  const speaker = useTable((s) => s.speaker)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!speaker) return
    const t = window.setTimeout(() => tick((n) => n + 1), SHOWN_MS + 50)
    return () => clearTimeout(t)
  }, [speaker])
  if (!speaker || Date.now() - speaker.at > SHOWN_MS) return null
  return (
    <figure className="tt-speaker" key={speaker.at} aria-live="polite">
      <img src={speaker.portrait} alt="" />
      <figcaption>{speaker.name}</figcaption>
    </figure>
  )
}

export function SpeakingNotes() {
  const speaking = useTable((s) => s.speaking)
  if (!speaking) return null
  return (
    <aside className="tt-speaking" aria-label={`Speaking as ${speaking.name}`}>
      <div className="tt-row">
        {speaking.portrait && <img src={speaking.portrait} alt="" />}
        <b className="grow ellipsis">Speaking as {speaking.name}</b>
        <button className="btn ghost sm square" aria-label="Open the page" title={`Open ${speaking.title}`} onClick={() => useStore.getState().navigate({ type: 'page', id: speaking.pageId })}><BookOpen size={13} /></button>
        <button className="btn ghost sm square" aria-label="Close" onClick={() => useTable.setState({ speaking: null })}><X size={13} /></button>
      </div>
      {speaking.notes.length
        ? speaking.notes.map((n, i) => <div key={i} className="tt-speaking-note"><small className="muted">{n.heading}</small><p>{n.text}</p></div>)
        : <p className="muted tt-hint">The page of {speaking.title} says nothing yet about how they talk, what they know or hide. Headings like “Voice” or “What they know” and secret boxes show here.</p>}
    </aside>
  )
}
