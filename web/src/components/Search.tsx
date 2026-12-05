import { BookOpen, CalendarDays, FileText, Hash, Inbox, LayoutTemplate, MapPin, ScrollText, Star, Terminal } from 'lucide-react'
import { api, type FoundThings } from '../api'
import { fold, filterPages, hasFilters, parseQuery, wordsAt } from '../lib/searchQuery'
import { resolveTypes } from '../lib/pageTypes'
import { usePrefs } from '../lib/prefs'
import { useWorld } from '../lib/world'
import { formatDate } from '../lib/calendar'
import type { PageMeta } from '../types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { worldRoleNow } from '../lib/access'
import { featureOfCommand } from '../lib/features'
import { featureOn } from '../lib/useFeature'
import { alertDialog } from '../lib/dialog'
import { highlight } from '../lib/fuzzy'
import { fuzzy } from '../lib/fuzzy'
import { searchPages } from '../lib/linkSearch'
import { ACTION_LABELS, prettyCombo } from '../lib/keys'
import { ATMOSPHERES, MOODS, allThemes, applyAtmosphere, applyTheme, type Mood } from '../themes'
import { useStore } from '../store'
import { PageIcon } from './TypeIcon'

interface Row { key: string; label: string; sub?: string; indices?: number[]; icon: React.ReactNode; group: string; run: () => void }

export function SearchDialog() {
  const { searchOpen, searchInitial, data, bindings } = useStore()
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const wsId = useStore((s) => s.wsId)
  // markers, handouts and sessions come from the server, a moment after typing stops
  const [things, setThings] = useState<({ q: string } & FoundThings) | null>(null)
  useEffect(() => {
    if (!searchOpen || !wsId || q.trim().length < 2 || q.startsWith('/') || hasFilters(parseQuery(q))) return
    let alive = true
    const t = setTimeout(() => { api.find(wsId, parseQuery(q).text || q).then((r) => alive && setThings({ q, ...r })).catch(() => {}) }, 220)
    return () => { alive = false; clearTimeout(t) }
  }, [q, searchOpen, wsId])
  const close = () => useStore.getState().setUi({ searchOpen: false })

  useEffect(() => { if (searchOpen) { setQ(searchInitial); setIdx(0); setTimeout(() => input.current?.focus(), 0) } }, [searchOpen, searchInitial])
  // Escape closes the dialog wherever the focus is: right after Ctrl+K the field may not have it yet
  useEffect(() => {
    if (!searchOpen) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [searchOpen])

  const rows = useMemo<Row[]>(() => {
    if (!searchOpen) return []
    const st = useStore.getState()
    const nav = (v: any, o?: any) => () => { close(); st.navigate(v, o) }

    if (q.startsWith('/')) {
      const cq = q.slice(1)
      const commands: { id: string; label: string; run: () => void; hint?: string }[] = [
        { id: 'new', label: 'New page', hint: bindings.newPage[0], run: () => st.createPage() },
        { id: 'capture', label: 'Quick capture', hint: bindings.capture[0], run: () => st.setUi({ captureOpen: true }) },
        { id: 'session-note', label: 'Note to the session page', hint: bindings.sessionNote[0], run: () => st.setUi({ sessionNoteOpen: true }) },
        { id: 'zen', label: 'Toggle zen mode', hint: bindings.zen[0], run: () => st.setUi({ zen: !st.zen }) },
        { id: 'graph', label: 'Open graph', hint: bindings.graph[0], run: () => st.navigate({ type: 'graph' }) },
        { id: 'zettel', label: 'Open zettelkasten', hint: bindings.zettels[0], run: () => st.navigate({ type: 'zettels' }) },
        { id: 'maps', label: 'Open maps', run: () => st.navigate({ type: 'maps' }) },
        { id: 'tabletop', label: 'Open the tabletop', run: () => st.navigate({ type: 'tabletop' }) },
        { id: 'timeline', label: 'Open timeline', run: () => st.navigate({ type: 'timeline' }) },
        { id: 'sessions', label: 'Open sessions and statistics', run: () => st.navigate({ type: 'sessions' }) },
        ...(st.workspaces.find((w) => w.id === st.wsId)?.role === 'gm' ? [{ id: 'party', label: 'Open the party overview', run: () => st.navigate({ type: 'party' }) }] : []),
        { id: 'templates', label: 'Open templates', run: () => st.navigate({ type: 'templates' }) },
        ...(st.user?.role === 'viewer' ? [] : [{ id: 'library', label: 'Add from the library', hint: bindings.library[0], run: () => st.setUi({ libraryOpen: true }) }]),
        { id: 'libraryview', label: 'Open library', run: () => st.navigate({ type: 'library' }) },
        { id: 'quests', label: 'Open the quest log', run: () => st.navigate({ type: 'quests' }) },
        { id: 'boards', label: 'Open boards', run: () => st.navigate({ type: 'boards' }) },
        { id: 'generators', label: 'Generators: names, people, inns, loot', run: () => st.navigate({ type: 'generators' }) },
        { id: 'todos', label: 'Open todos', hint: bindings.todos[0], run: () => st.navigate({ type: 'todos' }) },
        { id: 'comments', label: 'Open comments', run: () => st.navigate({ type: 'comments' }) },
        ...(() => {
          const tab = st.tabs.find((t) => t.id === st.activeTab) ?? st.tabs[0]
          const v = tab.history[tab.index]
          return v?.type === 'page' && st.workspaces.length > 1 && st.user?.role !== 'viewer'
            ? [{ id: 'copyworld', label: 'Copy this page to another world', run: () => st.setUi({ copyPages: [v.id] }) }] : []
        })(),
        { id: 'trash', label: 'Open trash', run: () => st.navigate({ type: 'trash' }) },
        { id: 'settings', label: 'Open settings', run: () => st.navigate({ type: 'settings' }) },
        { id: 'manual', label: 'Open manual', run: () => st.navigate({ type: 'manual' }) },
        { id: 'sidebar', label: 'Toggle sidebar', hint: bindings.toggleSidebar[0], run: () => st.setUi({ sidebarOpen: !st.sidebarOpen }) },
        { id: 'split', label: 'Close split view', run: () => st.setSplit(null) },
        { id: 'logout', label: 'Log out', run: () => st.logout() },
        { id: 'theme-auto', label: 'Theme: Auto (follows the device)', run: () => applyTheme('auto') },
        ...allThemes().map((t) => ({ id: `theme-${t.id}`, label: `Theme: ${t.name}`, run: () => applyTheme(t.id) })),
        ...ATMOSPHERES.map(([l, name]) => ({ id: `atmosphere-${l}`, label: `Atmosphere: ${name}`, run: () => applyAtmosphere(l) })),
        ...(st.wsId && worldRoleNow() === 'gm'
          ? [{ id: 'mood-none', label: 'Mood: none' }, ...MOODS.map((m) => ({ id: `mood-${m.id}`, label: `Mood: ${m.name}` }))].map((c) => ({
              ...c, run: () => { st.setWorldSettings(st.wsId!, { mood: c.id === 'mood-none' ? null : c.id.slice(5) as Mood }).catch((e) => alertDialog(e.message)) },
            }))
          : []),
        ...st.workspaces.map((w) => ({ id: `ws-${w.id}`, label: `Switch world: ${w.name}`, run: () => st.selectWorkspace(w.id) })),
      ]
      return commands
        // commands of a feature a GM turned off for the world are gone
        .filter((c) => { const f = featureOfCommand(c.id); return !f || featureOn(f.id) })
        .map((c) => ({ c, h: fuzzy(cq, c.label) }))
        .filter((x) => x.h)
        .sort((a, b) => b.h!.score - a.h!.score)
        .map(({ c, h }) => ({ key: c.id, label: c.label, sub: c.hint ? prettyCombo(c.hint) : undefined, indices: h!.indices, icon: <Terminal size={15} />, group: 'Commands', run: () => { close(); c.run() } }))
    }

    const out: Row[] = []
    const parsed = parseQuery(q)
    const filtered = featureOn('searchfilters') && hasFilters(parsed)
    // filters (type:, in:, #tags) narrow the pages; the words are then looked for in titles and text
    if (filtered) {
      const types = resolveTypes(data.pageTypes)
      const list = filterPages(data.pages, data.folders, parsed, (id) => types.find((t) => t.id === id)?.name ?? 'page')
      const scored = list.map((p) => {
        const title = parsed.text ? fuzzy(parsed.text, p.title || 'Untitled') : null
        const at = wordsAt(`${p.title}\n${p.aliases.join('\n')}\n${p.text}`, parsed.words)
        return { p, title, at }
      }).filter((x) => !parsed.words.length || x.title || x.at >= 0)
        .sort((a, b) => (b.title?.score ?? 0) - (a.title?.score ?? 0) || b.p.updatedAt - a.p.updatedAt)
      for (const { p, title, at } of scored.slice(0, 30)) {
        const snippet = parsed.words.length && at >= 0 && !title ? `…${p.text.slice(Math.max(0, at - 30), at + 70).replace(/\s+/g, ' ')}…` : p.tags.map((t) => `#${t}`).join(' ')
        out.push({ key: `p:${p.id}`, group: `Pages (${scored.length})`, label: p.title || 'Untitled', sub: snippet, indices: title?.indices ?? [], icon: <PageIcon page={p} size={15} />, run: nav({ type: 'page', id: p.id }) })
      }
      return out
    }
    const query = q.startsWith('#') ? '' : q
    for (const h of searchPages(query, q ? 10 : 8)) {
      out.push({ key: `p:${h.page.id}`, group: q ? 'Pages' : 'Recent', label: h.page.title || 'Untitled', sub: h.via === 'alias' ? 'alias' : h.page.tags.map((t) => `#${t}`).join(' '),
        indices: h.via === 'title' ? h.hit.indices : [], icon: <PageIcon page={h.page} size={15} />, run: nav({ type: 'page', id: h.page.id }) })
    }
    if (!q) {
      // favourites first when nothing is typed
      const favs = featureOn('favourites') ? usePrefs.getState().prefs?.favourites ?? [] : []
      const fav = favs.map((id) => data.pages.find((p) => p.id === id)).filter((p): p is PageMeta => !!p)
      return [...fav.map((p) => ({ key: `f:${p.id}`, group: 'Favourites', label: p.title || 'Untitled', icon: <Star size={15} />, run: nav({ type: 'page', id: p.id }) })), ...out]
    }

    if (q.startsWith('#') && !q.includes(' ')) {
      const tags = new Set(data.pages.flatMap((p) => p.tags))
      return [...tags].map((t) => ({ t, h: fuzzy(q.slice(1), t) })).filter((x) => x.h).sort((a, b) => b.h!.score - a.h!.score).slice(0, 20)
        .map(({ t }) => ({ key: `t:${t}`, group: 'Tags', label: `#${t}`, icon: <Hash size={15} />, run: nav({ type: 'tag', tag: t }) }))
    }

    const lower = q.toLowerCase()
    const words = parsed.words
    const seen = new Set(out.map((o) => o.key))
    for (const p of data.pages) {
      for (const h of p.outline) {
        const hit = fuzzy(q, h.text)
        if (hit && hit.score > 40) out.push({ key: `h:${p.id}:${h.id}`, group: 'Sections', label: h.text, sub: p.title, indices: hit.indices, icon: <Hash size={15} />, run: nav({ type: 'page', id: p.id, anchor: h.id }) })
      }
    }
    if (q.length >= 2) {
      // every word, in any order, without minding accents; the exact phrase first
      const hits = data.pages.filter((p) => !seen.has(`p:${p.id}`)).map((p) => ({ p, at: wordsAt(p.text, words), exact: fold(p.text).includes(fold(q)) }))
        .filter((x) => x.at >= 0).sort((a, b) => Number(b.exact) - Number(a.exact) || b.p.updatedAt - a.p.updatedAt)
      for (const { p, at } of hits.slice(0, 15)) {
        const s = Math.max(0, at - 30)
        out.push({ key: `x:${p.id}`, group: hits.length > 15 ? `Full text (15 of ${hits.length}, narrow it with type:, in: or #tag)` : 'Full text', label: p.title || 'Untitled', sub: `…${p.text.slice(s, at + 70).replace(/\s+/g, ' ')}…`, icon: <FileText size={15} />, run: nav({ type: 'page', id: p.id }) })
      }
      // things that are not pages: timeline events, templates, and from the server markers, handouts and sessions
      for (const e of !featureOn('timeline') ? [] : useWorld.getState().events.filter((e) => wordsAt(e.title, words) >= 0).slice(0, 6)) {
        out.push({ key: `e:${e.id}`, group: 'Timeline', label: e.title, sub: formatDate(useWorld.getState().calendar, e.tStart), icon: <CalendarDays size={15} />, run: nav(e.pageId ? { type: 'page', id: e.pageId } : { type: 'timeline' }) })
      }
      for (const t of !featureOn('templates') ? [] : (data.templates ?? []).filter((t) => wordsAt(`${t.name} ${t.description ?? ''}`, words) >= 0).slice(0, 5)) {
        out.push({ key: `t:${t.id}`, group: 'Templates', label: t.name, sub: `/${t.slug}`, icon: <LayoutTemplate size={15} />, run: nav({ type: 'template', id: t.id }) })
      }
      for (const m of things?.q === q && featureOn('maps') ? things.markers : []) {
        out.push({ key: `m:${m.id}`, group: 'Map markers', label: m.title || 'Marker', sub: `on ${m.mapName}`, icon: <MapPin size={15} />, run: nav({ type: 'map', id: m.mapId, item: m.id }) })
      }
      for (const h of things?.q === q && featureOn('tabletop') && featureOn('handouts') ? things.handouts : []) {
        out.push({ key: `h:${h.id}`, group: 'Handouts', label: h.title, sub: h.text, icon: <ScrollText size={15} />, run: nav({ type: 'tabletop' }) })
      }
      for (const s of things?.q === q && featureOn('sessions') ? things.sessions : []) {
        out.push({ key: `s:${s.id}`, group: 'Sessions', label: `Session ${s.number}${s.title ? `: ${s.title}` : ''}`, sub: s.playedOn, icon: <BookOpen size={15} />, run: nav(s.pageId ? { type: 'page', id: s.pageId } : { type: 'sessions' }) })
      }
      for (const z of featureOn('zettels') ? data.zettels : []) {
        if (z.body.toLowerCase().includes(lower) || z.tags.some((t) => t.includes(lower))) {
          out.push({ key: `z:${z.id}`, group: 'Zettels', label: z.body.slice(0, 90), sub: z.pageId ? 'Processed' : z.tags.map((t) => `#${t}`).join(' '), icon: <Inbox size={15} />, run: nav({ type: 'zettels' }) })
        }
      }
    }
    return out.slice(0, 40)
  }, [q, searchOpen, data, bindings, things])

  if (!searchOpen) return null
  const pick = (r?: Row) => r?.run()
  let last = ''
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={input} autoFocus className="big" aria-label="Search pages, text, tags, or commands" aria-autocomplete="list" aria-controls="search-results" role="combobox" placeholder="Search pages, text, #tags… or type / for commands" value={q}
          onChange={(e) => { setQ(e.target.value); setIdx(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(rows.length - 1, i + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
            else if (e.key === 'Enter') {
              if (e.ctrlKey && rows[idx]?.key.startsWith('p:')) { close(); useStore.getState().navigate({ type: 'page', id: rows[idx].key.slice(2) }, { newTab: true }) }
              else if (!rows.length && q.trim() && !q.startsWith('/') && useStore.getState().user?.role !== 'viewer') { close(); useStore.getState().createPage({ title: q.trim() }) }
              else pick(rows[idx])
            }
          }} />
        <div className="results" id="search-results" aria-live="polite" role="listbox">
          {rows.map((r, i) => {
            const head = r.group !== last ? r.group : null
            last = r.group
            return (
              <div key={r.key}>
                {head && <div className="side-label" style={{ padding: '8px 10px 2px' }}>{head}</div>}
                <div className={`result ${i === idx ? 'sel' : ''}`} role="option" aria-selected={i === idx} data-active={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => pick(r)}>
                  <span className="muted row">{r.icon}</span>
                  <div className="grow">
                    <div className="ellipsis">{r.indices?.length ? highlight(r.label, r.indices).map((p, k) => typeof p === 'string' ? p : <mark key={k}>{p.m}</mark>) : r.label}</div>
                    {r.sub && <div className="sub ellipsis">{r.sub}</div>}
                  </div>
                </div>
              </div>
            )
          })}
          {!rows.length && <div className="muted" style={{ padding: 14 }}>{q.startsWith('/') ? 'No matching command.' : <>No results. Press <kbd>Enter</kbd> to create “{q}”.</>}</div>}
        </div>
        <div className="muted" style={{ padding: '6px 14px', fontSize: 12, borderTop: '1px solid var(--border)' }}>
          {Object.entries(ACTION_LABELS).length && '↑↓ navigate · Enter open · Ctrl+Enter new tab · #tag type:person in:folder · / commands'}
        </div>
      </div>
    </div>
  )
}
