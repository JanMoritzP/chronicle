import { useEffect, useState } from 'react'
import { searchLibrary, useLibrary } from '../lib/library'

// Creatures from the Library, found by name and dragged onto the map (or placed in the middle of the view). The first one of a kind
// becomes a page of the world; the next ones use that page.

export const placeFromLibrary = (key: string) => window.dispatchEvent(new CustomEvent('tt-library-place', { detail: key }))

export function LibraryCreatures() {
  const { index, loaded, load } = useLibrary()
  const [q, setQ] = useState('')
  useEffect(() => { if (!loaded) void load() }, [loaded, load])
  if (loaded && !index) return null
  const hits = q.trim().length >= 2 ? searchLibrary(index, q, 'creature', 12) : []
  return (
    <div className="tt-libsearch">
      <input className="input" value={q} placeholder="Find a creature in the Library" aria-label="Find a creature in the Library" onChange={(e) => setQ(e.target.value)} />
      {hits.length > 0 && (
        <ul className="tt-tokens" aria-label="Creatures from the Library">
          {hits.map(({ row: [key, , name, , sub] }) => (
            <li key={key} data-key={key} draggable title="Drag onto the map, or click to place it in the middle of the view" onDragStart={(e) => { e.dataTransfer.setData('library', key); e.dataTransfer.effectAllowed = 'copy' }}>
              <button className="btn ghost sm" onClick={() => placeFromLibrary(key)}>{name}{sub ? <small className="muted"> {sub}</small> : null}</button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && !hits.length && loaded && <p className="muted tt-hint">No creature in the Library is called that.</p>}
    </div>
  )
}
