import { Extension, type Editor } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { PluginKey } from '@tiptap/pm/state'
import {
  AlignLeft, CalendarDays, CheckSquare, Code, FileInput, Heading1, Heading2, Heading3, Image as ImageIcon, ImagePlus, LayoutTemplate, List, ListFilter, ListOrdered, ListTodo,
  BookOpen, CalendarClock, CircleHelp, ChevronsRight, ChevronsUpDown, Columns2, Dices, Flag, Info, Landmark, ListTree, Lock, MapPin, NotebookPen, PanelRight, ScrollText, Store, Swords, TriangleAlert, User, Minus, Quote, Shield, Sparkles, Users, Table as TableIcon,
} from 'lucide-react'
import { createElement } from 'react'
import { fuzzy } from '../lib/fuzzy'
import { currentTemplates } from './useTemplates'
import { CHAIN_TAGS, PRESETS, imagePlaceholder, isChainSource, runChain, trailingToken, type ChainExtras } from './chain'
import { suggestRender, type SuggestItem } from './suggest'
import { parseDice } from './dice'
import { alertDialog, askText } from '../lib/dialog'
import { useStore } from '../store'
import { useWorld } from '../lib/world'
import { worldDateText } from '../components/WorldClock'
import { featureOfSlash } from '../lib/features'
import { featureOn } from '../lib/useFeature'

interface Cmd {
  id: string
  label: string
  sub: string
  keywords?: string
  icon: any
  run: (editor: Editor, range: { from: number; to: number }) => void
}

/** Opens a file picker and uploads the chosen image; wired up by the page component. */
export const imagePicker: { pick: ((editor: Editor, fillAt?: number) => void) | null } = { pick: null }
/** Opens the page picker for /embed; wired up by the page component. */
export const embedPicker: { pick: ((editor: Editor, range: { from: number; to: number }) => void) | null } = { pick: null }

/** /pin and /teven open dialogs owned by the page component. */
export const worldPicker: { pin: ((editor: Editor, range: { from: number; to: number }) => void) | null; event: ((editor: Editor, range: { from: number; to: number }) => void) | null; relation: ((editor: Editor, range: { from: number; to: number }) => void) | null } = { pin: null, event: null, relation: null }

/** Menu commands that insert exactly what the same name inserts in a chain. */
const viaChain = (src: string) => (e: Editor, r: { from: number; to: number }) => {
  const res = runChain(src)
  if (res.ok) e.chain().focus().deleteRange(r).insertContent(res.nodes).run()
}
const PRESET_ICONS: Record<string, any> = { npc: User, place: Landmark, encounter: Swords, shop: Store, quest: ScrollText, session: NotebookPen, faction: Flag }

const COMMANDS: Cmd[] = [
  { id: 'h1', label: 'Heading 1', sub: 'Large section heading', keywords: 'title', icon: Heading1, run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', sub: 'Medium section heading', icon: Heading2, run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', sub: 'Small section heading', icon: Heading3, run: (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 3 }).run() },
  { id: 'text', label: 'Text', sub: 'Plain paragraph', icon: AlignLeft, run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run() },
  { id: 'bullet', label: 'Bullet list', sub: 'Unordered list', keywords: 'ul', icon: List, run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run() },
  { id: 'number', label: 'Numbered list', sub: 'Ordered list', keywords: 'ol', icon: ListOrdered, run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run() },
  { id: 'todo', label: 'Todo', sub: 'Leave a marker with a note; all todos are collected in the Todos tab', keywords: 'task fixme remember later open', icon: ListTodo, run: (e, r) => e.chain().focus().deleteRange(r).insertContent([{ type: 'todo', attrs: { message: '', done: false } }]).run() },
  { id: 'checklist', label: 'Checklist', sub: 'Checkboxes inside the text', keywords: 'task check list', icon: CheckSquare, run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run() },
  { id: 'quote', label: 'Quote', sub: 'Highlighted block', keywords: 'callout', icon: Quote, run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run() },
  { id: 'code', label: 'Code block', sub: 'Monospace', icon: Code, run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run() },
  { id: 'divider', label: 'Divider', sub: 'Horizontal rule', keywords: 'hr line', icon: Minus, run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
  { id: 'table', label: 'Table', sub: '3 × 3 table', icon: TableIcon, run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'image', label: 'Image', sub: 'Upload from your device', keywords: 'picture photo portrait float wrap', icon: ImageIcon, run: (e, r) => { e.chain().focus().deleteRange(r).run(); imagePicker.pick?.(e) } },
  { id: 'embed', label: 'Embed page', sub: 'Show another page or section here', keywords: 'transclude include', icon: FileInput, run: (e, r) => embedPicker.pick?.(e, r) },
  { id: 'pin', label: 'Pin on map', sub: 'Mark where this page is on a map', keywords: 'map marker location place', icon: MapPin, run: (e, r) => { e.chain().focus().deleteRange(r).run(); worldPicker.pin?.(e, r) } },
  { id: 'teven', label: 'Timeline event', sub: 'Give this page a date on the timeline', keywords: 'date calendar time when', icon: CalendarDays, run: (e, r) => { e.chain().focus().deleteRange(r).run(); worldPicker.event?.(e, r) } },
  { id: 'chain', label: 'Chain blocks', sub: 'Combine blocks in one go, e.g. h2{Hooks}+ul>li*3', keywords: 'emmet abbreviation combine nest repeat', icon: Sparkles, run: (e, r) => { e.chain().focus().insertContentAt(r.to, 'h2{Title}+ul>li*3').run() } },
  { id: 'callout', label: 'Note box', sub: 'Highlighted box for a note', keywords: 'callout info highlight', icon: Info, run: viaChain('callout') },
  { id: 'warning', label: 'Warning box', sub: 'Highlighted box for a danger or a rule to remember', keywords: 'callout caution danger', icon: TriangleAlert, run: viaChain('warning') },
  { id: 'aloud', label: 'Read-aloud box', sub: 'Text to read to the players', keywords: 'callout boxed text describe narration', icon: BookOpen, run: viaChain('aloud') },
  { id: 'secret', label: 'Secret', sub: 'For GMs, and the players they name: shared pages keep it closed', keywords: 'callout gm hidden private spoiler', icon: Lock, run: viaChain('secret') },
  { id: 'imgframe', label: 'Image placeholder', sub: 'An empty frame for a picture to add later', keywords: 'picture empty slot frame later', icon: ImagePlus, run: (e, r) => { e.chain().focus().deleteRange(r).insertContent(imagePlaceholder()).run() } },
  { id: 'fold', label: 'Collapsible section', sub: 'A titled section that can be closed', keywords: 'toggle accordion details spoiler', icon: ChevronsUpDown, run: viaChain('fold') },
  { id: 'columns', label: 'Columns', sub: 'Two columns side by side (cols3 for three)', keywords: 'layout side', icon: Columns2, run: viaChain('cols') },
  { id: 'sidebox', label: 'Side box', sub: 'A box beside the text, like an infobox. The text flows around it.', keywords: 'aside infobox float sidebar facts wrap', icon: PanelRight, run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'aside', attrs: { side: 'right', size: 'm' }, content: [{ type: 'paragraph' }] }).run() },
  { id: 'toc', label: 'Table of contents', sub: 'Links to the headings of this page', keywords: 'outline contents headings', icon: ListTree, run: viaChain('toc') },
  { id: 'date', label: 'Date today', sub: 'The real date, e.g. for session notes', keywords: 'day time now', icon: CalendarClock, run: viaChain('date') },
  { id: 'worlddate', label: 'Date in the world', sub: "Today in the world's own calendar, as set on the timeline", keywords: 'day time now calendar world game ingame', icon: CalendarClock, run: (e, r) => {
    const st = useStore.getState()
    const clock = st.workspaces.find((w) => w.id === st.wsId)?.settings?.clock
    e.chain().focus().deleteRange(r).run()
    if (!clock) { alertDialog('Set today in the world first: on the timeline, "Set today in the world".', 'No date in the world yet'); return }
    e.chain().focus().insertContent(worldDateText(useWorld.getState().calendar, clock)).run()
  } },
  { id: 'dice', label: 'Dice roll', sub: 'A chip that rolls when clicked, e.g. 2d6+3 Damage. Or type [[2d6+3]].', keywords: 'dice roll d20 check attack damage', icon: Dices, run: async (e, r) => {
    e.chain().focus().deleteRange(r).run()
    const text = await askText('Dice roll', { label: 'Dice, and a name if you like', placeholder: '1d20+5 Stealth', okLabel: 'Insert' })
    const d = text ? parseDice(text) : null
    if (text && !d) alertDialog('That is not a roll. Write dice and numbers, such as 2d6+3, 1d20+5 adv or 4d6.')
    if (d) e.chain().focus().insertContent({ type: 'diceRoll', attrs: d }).insertContent(' ').run()
  } },
  { id: 'list', label: 'List of pages', sub: 'A table of every page that fits, e.g. type:person #npc, that keeps itself up to date', keywords: 'query table pages filter database index', icon: ListFilter, run: async (e, r) => {
    e.chain().focus().deleteRange(r).run()
    const q = await askText('List of pages', { label: 'Which pages: type:, in: (a folder), #tags and words. Empty lists every page.', placeholder: 'type:person in:Saltmarsh #npc', okLabel: 'Insert' })
    if (q !== null) e.chain().focus().insertContent({ type: 'pageList', attrs: { query: q.trim() } }).run()
  } },
  { id: 'roll', label: 'Roll table', sub: 'A d6 table to fill in (roll20 for a d20)', keywords: 'random dice table', icon: Dices, run: viaChain('roll') },
  ...Object.entries(PRESETS).map<Cmd>(([id, p]) => ({ id, label: p.label, sub: p.sub, keywords: 'preset starter structure', icon: PRESET_ICONS[id], run: viaChain(id) })),
  { id: 'relation', label: 'Relation', sub: 'Link to a parent, spouse, sibling or custom relationship', keywords: 'family tree parent child spouse sibling rival ally', icon: Users, run: (e, r) => { e.chain().focus().deleteRange(r).run(); worldPicker.relation?.(e, r) } },
  { id: 'help', label: 'Manual', sub: 'All commands, chains and shortcuts', keywords: 'help guide commands syntax how', icon: CircleHelp, run: (e, r) => { e.chain().focus().deleteRange(r).run(); useStore.getState().navigate({ type: 'manual' }) } },
]

/** The built-in commands for the manual, in menu order. */
export const COMMAND_LIST = COMMANDS.filter((c) => c.id !== 'help').map((c) => ({ id: c.id, label: c.label, sub: c.sub }))

function statCommands(): Cmd[] {
  return currentTemplates().map<Cmd>((t) => ({
    id: `stat-${t.id}`,
    label: `Stat block: ${t.name}`,
    sub: t.builtin ? 'Structured stats, shown in hover previews' : 'Your own stat block form',
    keywords: 'stats statblock monster character npc custom form',
    icon: Shield,
    run: (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'statblock', attrs: { template: t.id, data: {} } }).run(),
  }))
}

/** The world's own templates, inserted as ordinary content at the cursor. They come first so "/name" wins ties against built-in commands. */
function templateCommands(): Cmd[] {
  return (useStore.getState().data.templates ?? []).map<Cmd>((t) => ({
    id: t.slug,
    label: t.name,
    sub: t.description || 'Template',
    keywords: 'template',
    icon: LayoutTemplate,
    run: (e, r) => e.chain().focus().deleteRange(r).insertContent(structuredClone(t.content?.content ?? [])).run(),
  }))
}

/** Dialog commands (image, embed, pin...) may end a chain; the dialog opens once the rest is inserted. */
const ACTION_IDS = ['image', 'embed', 'pin', 'teven', 'relation']

function chainExtras(): ChainExtras {
  const out: ChainExtras = {}
  for (const t of useStore.getState().data.templates ?? []) out[t.slug] = { label: t.name, nodes: () => structuredClone(t.content?.content ?? []) }
  for (const t of currentTemplates()) out[`stat-${t.id}`] = { label: `Stat block: ${t.name}`, nodes: () => [{ type: 'statblock', attrs: { template: t.id, data: {} } }] }
  for (const id of ACTION_IDS) {
    const c = COMMANDS.find((x) => x.id === id)
    if (c) out[id] = { label: c.label, action: id }
  }
  return out
}

function chainItems(editor: Editor, query: string): SuggestItem[] {
  const extras = chainExtras()
  const res = runChain(query, extras)
  const out: SuggestItem[] = []
  if (res.ok) {
    out.push({
      key: 'chain', label: query, sub: res.summary || 'Nothing to insert', icon: createElement(Sparkles, { size: 16 }),
      run: (range) => {
        editor.chain().focus().deleteRange(range).insertContent(res.nodes).run()
        const act = res.action && COMMANDS.find((c) => c.id === res.action)
        const at = editor.state.selection.from
        if (act) act.run(editor, { from: at, to: at })
      },
    })
  } else {
    out.push({ key: 'chain-error', label: query, sub: res.error, icon: createElement(Sparkles, { size: 16 }), disabled: true, typing: res.partial, run: () => {} })
  }
  // finish the block name being typed: "ul>l" offers li
  const tok = trailingToken(query)
  if (tok) {
    const lower = tok.token.toLowerCase()
    const names = [...new Map([...CHAIN_TAGS, ...Object.entries(extras).map(([name, e]) => ({ name, label: e.label }))].map((t) => [t.name, t])).values()]
    for (const t of names.filter((n) => n.name.startsWith(lower) && n.name !== lower).slice(0, 6)) {
      out.push({
        key: `chain-${t.name}`, label: query.slice(0, tok.start) + t.name, sub: t.label, icon: createElement(ChevronsRight, { size: 16 }),
        run: (range) => { editor.chain().focus().insertContentAt({ from: range.to - tok.token.length, to: range.to }, t.name).run() },
      })
    }
  }
  return out
}

/** Where a command sits in the menu when nothing is typed yet. */
const GROUPS: [string, string[]][] = [
  ['Text', ['text', 'h1', 'h2', 'h3', 'bullet', 'number', 'checklist', 'quote', 'code', 'divider', 'table']],
  ['Boxes and layout', ['callout', 'warning', 'aloud', 'secret', 'fold', 'columns', 'sidebox', 'toc']],
  ['Pictures and pages', ['image', 'imgframe', 'embed', 'list']],
  ['At the table', ['dice', 'roll', 'stat-']],
  ['World', ['pin', 'teven', 'relation', 'todo', 'date', 'worlddate']],
  ['Starters', Object.keys(PRESETS)],
  ['More', ['chain', 'help']],
]
const groupOf = (id: string) => GROUPS.find(([, ids]) => ids.some((x) => (x.endsWith('-') ? id.startsWith(x) : x === id)))?.[0] ?? 'Your templates'
const GROUP_ORDER = ['Your templates', ...GROUPS.map(([g]) => g)]

/** What can be typed instead of the command, shown at its right. */
const HINTS: Record<string, string> = {
  h1: '#', h2: '##', h3: '###', bullet: '-', number: '1.', checklist: '[ ]', quote: '>', code: '```', divider: '---', dice: '[[ ]]',
}

const RECENT_KEY = 'slash-recent'
function recentIds(): string[] {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] }
}
function remember(id: string) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...recentIds().filter((x) => x !== id)].slice(0, 5))) } catch { /* private window */ }
}

function toItem(editor: Editor, cmd: Cmd, indices: number[] = [], group?: string, keyPrefix = ''): SuggestItem {
  return {
    key: keyPrefix + cmd.id,
    label: cmd.label,
    sub: cmd.sub,
    indices,
    group,
    hint: HINTS[cmd.id],
    icon: createElement(cmd.icon, { size: 16 }),
    run: (range) => { remember(cmd.id); cmd.run(editor, range) },
  }
}

/** Commands of the features a GM turned off for the world are left out; blocks already in pages stay. */
const shown = (c: Cmd) => { const f = featureOfSlash(c.id); return !f || featureOn(f.id) }

function items(editor: Editor, query: string): SuggestItem[] {
  if (isChainSource(query)) return featureOn('chains') ? chainItems(editor, query) : []
  if (/\s/.test(query)) return []
  const all = [...(featureOn('templates') ? templateCommands() : []), ...[...COMMANDS, ...statCommands()].filter(shown)]
  // a bare "/": the last used first, then everything by group
  if (!query) {
    const recent = recentIds().map((id) => all.find((c) => c.id === id)).filter((c): c is Cmd => !!c)
    const grouped = GROUP_ORDER.flatMap((g) => all.filter((c) => groupOf(c.id) === g).map((c) => toItem(editor, c, [], g)))
    return [...recent.map((c) => toItem(editor, c, [], 'Recent', 'recent-')), ...grouped]
  }
  const out: { cmd: Cmd; score: number; indices: number[] }[] = []
  for (const [order, cmd] of all.entries()) {
    const hit = fuzzy(query, cmd.label)
    const kw = query && cmd.keywords ? fuzzy(query, cmd.keywords) : null
    const idHit = query ? fuzzy(query, cmd.id) : null
    const best = [hit, idHit, kw].filter(Boolean).sort((a, b) => b!.score - a!.score)[0]
    // a name that starts with what was typed always comes before a loose match in the keywords
    const starts = cmd.label.toLowerCase().startsWith(query.toLowerCase()) || cmd.id.toLowerCase().startsWith(query.toLowerCase())
    // small bonus for list order so ties (e.g. "/stat") keep the declared order instead of favouring short labels
    if (best) out.push({ cmd, score: best.score + (best === idHit ? 20 : 0) + (starts ? 200 : 0) + (all.length - order) * 2, indices: best === hit ? hit!.indices : [] })
  }
  out.sort((a, b) => b.score - a.score)
  return out.slice(0, 12).map(({ cmd, indices }) => toItem(editor, cmd, indices))
}

export const SlashCommands = Extension.create({
  name: 'slashCommands',
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: new PluginKey('slash'),
        char: '/',
        startOfLine: false,
        // a chain may hold spaces inside {text}; items() returns nothing for any other query with a space
        allowSpaces: true,
        allowedPrefixes: [' ', '\n'],
        allow: ({ state }) => !state.selection.$from.parent.type.spec.code,
        items: ({ query }) => items(this.editor, query),
        render: suggestRender as any,
      }),
    ]
  },
})
