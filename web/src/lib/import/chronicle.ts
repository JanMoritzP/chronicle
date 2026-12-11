import type { StatTemplate } from '../../editor/templates'
import type { Block, ResolvedType } from '../pageTypes'
import { blocks, esc, inline, type InlineHooks } from './markdown'

/**
 * Chronicle's own page file, `chronicle-pages`: pages with their special page type, field values, stat blocks and
 * Markdown text, plus prepared fights for the table. Meant to be written by hand or by an AI tool from the template
 * Chronicle hands out (`pagesTemplate`), then dropped into "Import pages…".
 */

export const PAGES_FORMAT = 'chronicle-pages'

export interface ChronicleStat { template: string; data: Record<string, string> }

export interface ChroniclePage {
  title: string
  folder: string[]
  tags: string[]
  aliases: string[]
  /** the world's page type, or null for a plain page (also when the file names a type the world does not have) */
  type: ResolvedType | null
  /** the type the file asked for and the world does not have */
  unknownType: string | null
  /** field values for the type's fields (`props.data`) */
  data: Record<string, unknown>
  /** a stat block that goes into the text, because the type has no place for one */
  statNode: ChronicleStat | null
  /** field values the type has no field for; shown as a small table at the top of the text */
  extra: [string, string][]
  text: string
}

export interface ChronicleEncounter { name: string; party: number[]; notes: string; monsters: { page: string; count: number }[] }

export const isPagesFile = (data: unknown): boolean => !!data && typeof data === 'object' && (data as any).format === PAGES_FORMAT

const str = (v: unknown, n = 20000) => (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '').trim().slice(0, n)
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x, 200)).filter(Boolean) : typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : [])
const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha']

/** Every key a stat block form fills, in the order the form shows them. */
export function statKeys(t: StatTemplate): string[] {
  const out: string[] = []
  for (const s of t.sections) {
    if (s.kind === 'title' || s.kind === 'subtitle' || s.kind === 'long' || s.kind === 'list') out.push(s.key)
    else if (s.kind === 'rows' || s.kind === 'group') out.push(...s.fields.map((f) => f.key))
    else if (s.kind === 'abilities') out.push(...ABILITY_KEYS, ...(s.saves ? ABILITY_KEYS.map((a) => `${a}_save`) : []))
  }
  return out
}

/**
 * One entry of a traits or actions list as the stat block's text form writes it: `***Name.*** text` on one line, with
 * "- " lines (a spell list) kept under it.
 */
function entryLine(e: unknown): string {
  if (typeof e === 'string') return e.trim()
  if (!e || typeof e !== 'object') return ''
  const name = str((e as any).name, 200).replace(/\.$/, '')
  const lines = str((e as any).text ?? (e as any).desc ?? (e as any).description).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const body = [lines.filter((l) => !l.startsWith('- ')).join(' '), ...lines.filter((l) => l.startsWith('- '))].join('\n')
  return name ? `***${name}.*** ${body}`.trim() : body
}

/** A stat block as the file writes it (numbers, lists of entries) to the string fields a form stores. */
export function statData(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  const src: Record<string, unknown> = { ...raw }
  // abilities may come as one object, { "str": 16, ... }
  const ab = src.abilities
  if (ab && typeof ab === 'object' && !Array.isArray(ab)) for (const a of ABILITY_KEYS) if ((ab as any)[a] != null) src[a] = (ab as any)[a]
  delete src.abilities
  delete src.template
  for (const [k, v] of Object.entries(src)) {
    if (!/^[\w:-]{1,60}$/.test(k) || v == null) continue
    const s = Array.isArray(v) ? v.map(entryLine).filter(Boolean).join('\n') : typeof v === 'object' ? '' : str(v)
    if (s) out[k] = s
  }
  return out
}

function statBlockIn(t: ResolvedType): Extract<Block, { type: 'statblock' }> | null {
  for (const z of ['top', 'side', 'main', 'bottom'] as const) for (const b of t.layout[z]) if (b.type === 'statblock') return b
  return null
}

const fieldsOf = (t: ResolvedType) => (['top', 'side', 'main', 'bottom'] as const).flatMap((z) => t.layout[z]).flatMap((b) => (b.type === 'fields' ? b.fields : []))

/** A type by its id or name, case aside ("monster", "Monster", "NPC" for a custom type named so). */
export function findType(types: ResolvedType[], want: string): ResolvedType | null {
  const w = want.trim().toLowerCase()
  if (!w) return null
  return types.find((t) => t.id.toLowerCase() === w) ?? types.find((t) => t.name.toLowerCase() === w) ?? null
}

/** Reads a `chronicle-pages` file into pages and fights. Throws a readable error when the file is not one Chronicle can read. */
export function readPagesFile(data: any, types: ResolvedType[], templates: StatTemplate[]): { pages: ChroniclePage[]; encounters: ChronicleEncounter[] } {
  if (Number(data.version) !== 1) throw new Error('This page file is from a newer Chronicle. Update Chronicle, then import it again.')
  if (!Array.isArray(data.pages)) throw new Error('The page file has no "pages" list.')
  const top = list(typeof data.folder === 'string' ? data.folder.split('/') : data.folder)
  const pages: ChroniclePage[] = []
  for (const raw of data.pages.slice(0, 2000)) {
    if (!raw || typeof raw !== 'object') continue
    const title = str(raw.title ?? raw.name, 300)
    if (!title) continue
    const wanted = str(raw.type, 100)
    const type = wanted ? findType(types, wanted) : null
    const folder = [...top, ...(typeof raw.folder === 'string' ? raw.folder.split('/').map((s: string) => s.trim()).filter(Boolean) : list(raw.folder))]
    const page: ChroniclePage = {
      title, folder, tags: list(raw.tags).map((t) => t.replace(/^#/, '')).slice(0, 50), aliases: list(raw.aliases).slice(0, 50),
      type, unknownType: wanted && !type ? wanted : null, data: {}, statNode: null, extra: [], text: str(raw.text ?? raw.body ?? raw.markdown, 200000),
    }

    const fields = type ? fieldsOf(type) : []
    if (raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields)) {
      for (const [k, v] of Object.entries(raw.fields as Record<string, unknown>)) {
        const value = Array.isArray(v) ? v.map((x) => str(x, 200)).filter(Boolean).join(', ') : str(v, 4000)
        if (!value) continue
        const loose = k.trim().toLowerCase()
        // by key, then by label or a key written in words ("Creature type" for creature_type)
        const f = fields.find((x) => x.key === k) ?? fields.find((x) => x.label.toLowerCase() === loose || x.key.toLowerCase() === loose.replace(/\s+/g, '_'))
        if (f) page.data[f.key] = value
        else page.extra.push([k.replace(/_/g, ' '), value])
      }
    }

    if (raw.statblock && typeof raw.statblock === 'object' && !Array.isArray(raw.statblock)) {
      const slot = type ? statBlockIn(type) : null
      const asked = str(raw.statblock.template, 100)
      const known = asked ? templates.find((t) => t.id === asked) ?? templates.find((t) => t.name.toLowerCase() === asked.toLowerCase()) : undefined
      const template = known?.id ?? slot?.template ?? '5e-monster'
      const stat = { template, data: statData(raw.statblock) }
      if (!stat.data.name) stat.data.name = title
      if (slot) page.data[slot.key] = stat
      else page.statNode = stat
    }
    pages.push(page)
  }

  const encounters: ChronicleEncounter[] = []
  for (const raw of Array.isArray(data.encounters) ? data.encounters.slice(0, 100) : []) {
    if (!raw || typeof raw !== 'object') continue
    const name = str(raw.name ?? raw.title, 120)
    if (!name) continue
    const monsters = (Array.isArray(raw.monsters) ? raw.monsters : [])
      .map((m: any) => ({ page: str(typeof m === 'string' ? m : m?.page ?? m?.name ?? m?.title, 300), count: Math.min(50, Math.max(1, Math.round(Number(m?.count) || 1))) }))
      .filter((m: { page: string }) => m.page)
      .slice(0, 40)
    const party = (Array.isArray(raw.party) ? raw.party : []).map((n: unknown) => Math.round(Number(n))).filter((n: number) => n >= 1 && n <= 20).slice(0, 12)
    encounters.push({ name, party, notes: str(raw.notes, 4000), monsters })
  }
  return { pages, encounters }
}

/** The page's text as HTML: the fields the type has no place for as a small table, then the Markdown. */
export function chronicleHtml(p: ChroniclePage, hooks: InlineHooks): string {
  const table = p.extra.length ? `<table><tbody>${p.extra.map(([k, v]) => `<tr><th><p>${esc(k)}</p></th><td><p>${inline(v, hooks)}</p></td></tr>`).join('')}</tbody></table>` : ''
  return table + blocks(p.text, hooks)
}

// ---------- the template handed to people and AI tools ----------

const EXAMPLE = {
  pages: [
    {
      title: 'Corwin Hale',
      type: 'monster',
      folder: 'Town hall fight',
      tags: ['boss'],
      aliases: ['The Marshal'],
      fields: { size: 'Medium', creature_type: 'Humanoid', alignment: 'Lawful evil' },
      statblock: {
        template: '5e-monster',
        type: 'Medium humanoid (human), lawful evil',
        ac: '16 (chain mail)', hp: '52 (8d8 + 16)', speed: '30 ft.',
        str: 16, dex: 12, con: 14, int: 10, wis: 12, cha: 14,
        saves: 'Str +5, Con +4', skills: 'Athletics +5, Intimidation +4, Perception +3',
        senses: 'passive Perception 13', languages: 'Common', cr: '2 (450 XP)', prof: '+2',
        traits: [{ name: 'Second Wind (1/Day)', text: 'As a bonus action, Hale regains 8 (1d10 + 3) hit points.' }],
        actions: [
          { name: 'Multiattack', text: 'Hale makes two longsword attacks. He can replace one of them with a Shove.' },
          { name: 'Longsword', text: '*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 8 (1d10 + 3) slashing damage.' },
        ],
        bonus: [{ name: 'Commanding Shout (Recharge 5–6)', text: 'One henchman that can hear Hale uses its reaction to move up to half its speed and make one weapon attack.' }],
        reactions: [{ name: 'Parry', text: 'Hale adds 2 to his AC against one melee attack that would hit him. He must see the attacker.' }],
      },
      text: 'A disgraced militia captain who seized the [[Town hall]].\n\n## Tactics\n- Holds the dais with his bodyguard at his side.\n- Shoves heroes off the dais or under the chandelier.\n\n> [!secret]\n> He keeps the mayor locked in the cellar.',
    },
    {
      title: 'Town hall',
      type: 'location',
      folder: 'Town hall fight',
      fields: { kind: 'Building', danger: 'Hard fight' },
      text: '> [!aloud]\n> Benches lie overturned. Above the long council table an iron chandelier sways on its rope.\n\n## Terrain\n| Feature | Effect |\n|---|---|\n| Council table | Half cover; tipped over (DC 12 Athletics) three-quarters cover |\n| Chandelier | Rope AC 11, 3 HP; falls on a 10-foot square, DC 12 Dexterity save or 2d6 bludgeoning and restrained |',
    },
  ],
  encounters: [
    { name: 'Town hall fight', party: [3, 3, 3], notes: 'The henchmen surrender when Hale falls.', monsters: [{ page: 'Corwin Hale', count: 1 }] },
  ],
}

/**
 * The file people (or an AI tool) fill in: what each part means, the page types and stat block forms this world has,
 * and an example. Keys starting with "_" are notes; the importer reads past them.
 */
export function pagesTemplate(types: ResolvedType[], templates: StatTemplate[]): Record<string, unknown> {
  const typeNotes = types.filter((t) => t.id !== 'pc').map((t) => {
    const fields = fieldsOf(t).map((f) => `${f.key} (${f.label})`)
    const slot = statBlockIn(t)
    return `${t.id}: ${t.name}.${fields.length ? ` Fields: ${fields.join(', ')}.` : ''}${slot ? ` Has a stat block (${slot.template}).` : ''}`
  })
  const formNotes = templates.map((t) => `${t.id}: ${t.name}. Keys: ${statKeys(t).join(', ')}.`)
  return {
    format: PAGES_FORMAT,
    version: 1,
    _instructions: [
      'This is a Chronicle page file. Fill in "pages" (and "encounters" for prepared fights), keep "format" and "version" as they are, and give back the whole file as valid JSON. Everything whose key starts with "_" may be left out.',
      'Each page: "title" (required), "type" (one of the page types below, or leave it out for a plain page), "folder" (a folder path like "Act 1/Town hall"), "tags", "aliases" (other names links may use), "fields" (values for the fields of its type), "statblock" and "text".',
      '"text" is Markdown: # headings, - lists, | tables, **bold**, *italic*. Link to another page with [[Its title]] (pages in this file and pages the world already has). A block quote starting with > [!secret] is hidden from players, > [!aloud] is a read-aloud box, > [!warning] and > [!info] are note boxes. Do not put dice in [[ ]].',
      '"statblock" holds the keys of a stat block form (below). Ability scores are numbers. traits, actions, bonus (bonus actions), reactions and legendary are lists of { "name", "text" }. Put limits in the name: "Breath Weapon (Recharge 5–6)", "Second Wind (1/Day)". Write attacks like "*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 8 (1d10 + 3) slashing damage." and saves like "DC 13 Dexterity saving throw", so the table can roll them.',
      'A page whose type has a stat block (monster) shows it beside the text and can be put on the table. A stat block on another page (a person, a plain page) goes at the top of its text. Use "monster" for any creature or NPC that fights.',
      '"encounters" are prepared fights for the table (only the GM sees them): "name", "party" (the level of each character), "notes" and "monsters" (the title of a monster page and how many).',
      'Field values the type has no field for are kept as a small table at the top of the page.',
    ],
    _pageTypes: typeNotes,
    _statBlockForms: formNotes,
    _example: EXAMPLE,
    folder: '',
    pages: [],
    encounters: [],
  }
}

/** The text to hand an AI tool: what to make, then the template to fill. */
export function aiPrompt(template: Record<string, unknown>): string {
  return [
    'I use Chronicle, a notebook for tabletop campaigns. Answer with one Chronicle page file: the JSON below, with "pages" (and "encounters" if there is a fight) filled in for what I ask for. Follow its "_instructions", use only the page types and stat block keys it lists, and answer with the JSON alone so I can save it as a .json file and import it.',
    '',
    JSON.stringify(template, null, 2),
    '',
    'What I want: ',
  ].join('\n')
}

/** The JSON in an AI tool's answer, which often comes inside a code fence or with a sentence around it. */
export function jsonInAnswer(text: string): string | null {
  const start = text.indexOf('{'), end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  const json = text.slice(start, end + 1)
  try { JSON.parse(json); return json } catch { return null }
}
