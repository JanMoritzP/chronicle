import type { Folder, PageMeta } from '../types'

/** A search split into what narrows it (a type, a folder, tags) and the words to find. */
export interface ParsedQuery { words: string[]; text: string; type: string | null; folder: string | null; tags: string[] }

/** Lower case and without accents, so "Château" finds "chateau". */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * "type:npc in:Saltmarsh #quest harbour master" → type npc, folder Saltmarsh, tag quest, words harbour and master.
 * A value with spaces goes in quotes: in:"The Sunken Temple".
 */
export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { words: [], text: '', type: null, folder: null, tags: [] }
  const rest: string[] = []
  for (const m of q.matchAll(/(type|in):(?:"([^"]*)"|(\S+))|#(\S+)|"([^"]+)"|(\S+)/gi)) {
    const [, key, quoted, bare, tag, phrase, word] = m
    if (key) { const v = (quoted ?? bare ?? '').trim(); if (key.toLowerCase() === 'type') out.type = v || null; else out.folder = v || null }
    else if (tag) out.tags.push(tag.toLowerCase())
    else if (phrase) { out.words.push(fold(phrase)); rest.push(phrase) }
    else if (word) { out.words.push(fold(word)); rest.push(word) }
  }
  out.text = rest.join(' ')
  return out
}

export const hasFilters = (p: ParsedQuery) => !!(p.type || p.folder || p.tags.length)

/** Folders whose name fits, with every folder inside them. */
function folderIds(folders: Folder[], name: string): Set<string> {
  const n = fold(name)
  const hit = new Set(folders.filter((f) => fold(f.name) === n).map((f) => f.id))
  if (!hit.size) for (const f of folders) if (fold(f.name).includes(n)) hit.add(f.id)
  let grew = true
  while (grew) {
    grew = false
    for (const f of folders) if (f.parentId && hit.has(f.parentId) && !hit.has(f.id)) { hit.add(f.id); grew = true }
  }
  return hit
}

/** The pages a query's filters leave: of the type (its id or its name), in the folder (or below), with every tag (or one below it). */
export function filterPages(pages: PageMeta[], folders: Folder[], p: ParsedQuery, typeName: (id: string | null | undefined) => string): PageMeta[] {
  const inFolders = p.folder ? folderIds(folders, p.folder) : null
  const t = p.type ? fold(p.type) : null
  return pages.filter((pg) =>
    (!t || fold(pg.type ?? 'page') === t || fold(typeName(pg.type)).startsWith(t)) &&
    (!inFolders || (!!pg.folderId && inFolders.has(pg.folderId))) &&
    p.tags.every((tag) => pg.tags.some((x) => x === tag || x.startsWith(`${tag}/`))))
}

/** Where every word is found in the text, in any order; -1 when one is missing. Returns the place of the first word, for a snippet. */
export function wordsAt(text: string, words: string[]): number {
  if (!words.length) return 0
  const t = fold(text)
  let first = -1
  for (const w of words) {
    const i = t.indexOf(w)
    if (i < 0) return -1
    if (first < 0 || i < first) first = i
  }
  return first
}
