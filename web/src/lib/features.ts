/**
 * What a GM can turn off in a world, for everyone in it. Every feature is on until the GM turns it off; the world's settings keep
 * only the ones that are off (`settings.features`, id → false), so an old world and a new feature are both on.
 *
 * This list is the one place that says what each switch covers: the views it routes to, its slash commands, its palette commands
 * and, on the server (server/src/features.ts imports this file), the routes it refuses while it is off. Content already made with a
 * feature stays: a block in a page still shows, only the ways to make more are gone.
 */
export type FeatureGroup = 'Pages and editor' | 'Play' | 'World' | 'Toolkit' | 'Tabletop' | 'Sharing'
export const FEATURE_GROUPS: FeatureGroup[] = ['Pages and editor', 'Play', 'World', 'Toolkit', 'Tabletop', 'Sharing']

export interface Feature {
  id: string
  group: FeatureGroup
  label: string
  /** a line on what it covers, for the settings */
  hint: string
  /** views (store.ts View types) that show a note instead while it is off */
  views?: string[]
  /** slash command ids it hides; one ending in "-" hides every id that starts with it */
  slash?: string[]
  /** command palette ids it hides */
  palette?: string[]
  /** server: the write routes of these permissions (permissions.ts) are refused while it is off */
  permissions?: string[]
  /** server: more routes it refuses while it is off, method and path; '*' is any write */
  routes?: [string, RegExp][]
}

const W = '[^/]+'
const route = (method: string, re: string): [string, RegExp] => [method, new RegExp(`^${re}$`)]

export const FEATURES: Feature[] = [
  // Pages and editor
  { id: 'dice', group: 'Pages and editor', label: 'Dice chips', hint: 'Rolls in the text that roll when clicked: /dice, or type [[2d6+3]].', slash: ['dice'] },
  { id: 'pagelist', group: 'Pages and editor', label: 'Lists of pages', hint: 'The /list block: a table of every page that fits a filter, kept up to date.', slash: ['list'] },
  { id: 'statblocks', group: 'Pages and editor', label: 'Stat blocks in pages', hint: 'The /stat blocks for monsters and characters inside the text.', slash: ['stat-'] },
  { id: 'rolltables', group: 'Pages and editor', label: 'Roll tables', hint: 'The /roll block: a table to roll on.', slash: ['roll'] },
  { id: 'secrets', group: 'Pages and editor', label: 'Secrets', hint: 'The /secret box, for GMs and the players they name.', slash: ['secret'] },
  { id: 'boxes', group: 'Pages and editor', label: 'Note, warning and read-aloud boxes', hint: 'The /callout, /warning and /aloud boxes.', slash: ['callout', 'warning', 'aloud'] },
  { id: 'layout', group: 'Pages and editor', label: 'Columns, side boxes and folds', hint: 'Columns, side boxes, collapsible sections and tables of contents.', slash: ['columns', 'sidebox', 'fold', 'toc'] },
  { id: 'embeds', group: 'Pages and editor', label: 'Embedded pages', hint: 'The /embed block: another page or section shown inside this one.', slash: ['embed'] },
  { id: 'starters', group: 'Pages and editor', label: 'Starters', hint: 'Ready structures for an NPC, a place, an encounter, a shop, a quest, a session and a faction.', slash: ['npc', 'place', 'encounter', 'shop', 'quest', 'session', 'faction'] },
  { id: 'chains', group: 'Pages and editor', label: 'Chain blocks', hint: 'Several blocks in one go, such as /h2{Hooks}+ul>li*3.', slash: ['chain'] },
  { id: 'tags', group: 'Pages and editor', label: 'Tags', hint: 'The tags in the sidebar and the page of each tag. Tags on pages stay.', views: ['tag'] },
  { id: 'favourites', group: 'Pages and editor', label: 'Favourites', hint: 'Pages kept at the top of the sidebar and the search.' },
  { id: 'searchfilters', group: 'Pages and editor', label: 'Search filters', hint: 'type:, in: and #tag in the search to narrow the pages.' },
  { id: 'zettels', group: 'Pages and editor', label: 'Zettelkasten and quick capture', hint: 'Quick notes to sort out later (Alt+C).', views: ['zettels'], palette: ['zettel', 'capture'], permissions: ['quicknotes'] },
  { id: 'comments', group: 'Pages and editor', label: 'Comments', hint: 'Comments on the text of pages, and the list of comments.', views: ['comments'], palette: ['comments'], routes: [route('*', `/api/pages/${W}/comments(?:/${W})?`)] },
  { id: 'lightbox', group: 'Pages and editor', label: 'Picture lightbox', hint: 'Clicking a picture shows it big.' },
  { id: 'offline', group: 'Pages and editor', label: 'Writing offline', hint: 'Pages opened before open and can be written in without a connection.' },

  // Play
  { id: 'sessions', group: 'Play', label: 'Sessions', hint: 'The session log, statistics and the session note (Alt+S).', views: ['sessions'], palette: ['sessions', 'session-note'], permissions: ['sessions'] },
  { id: 'todos', group: 'Play', label: 'Todos', hint: 'Todo markers in pages and the list of them. Todos already in pages stay.', views: ['todos'], slash: ['todo'], palette: ['todos'] },
  { id: 'quests', group: 'Play', label: 'Quest log', hint: 'The quests of the world by status.', views: ['quests'], palette: ['quests'] },
  { id: 'party', group: 'Play', label: 'Party overview', hint: 'The GM\'s view of the characters\' hit points and conditions.', views: ['party'], palette: ['party'] },
  { id: 'characters', group: 'Play', label: 'Character sheets', hint: 'Adding, building and importing character sheets. Sheets already made stay.' },
  { id: 'nextsession', group: 'Play', label: 'Next session', hint: 'When the group meets next, and asking the players about dates.' },
  { id: 'previouslyon', group: 'Play', label: 'Previously on', hint: 'What happened last time, on Home.' },
  { id: 'whatsnew', group: 'Play', label: 'What is new', hint: 'Pages changed since one\'s last visit, on Home and as dots in the sidebar.' },
  { id: 'worldclock', group: 'Play', label: 'World clock', hint: 'Today in the world on Home, and /worlddate.', slash: ['worlddate'] },

  // World
  { id: 'graph', group: 'World', label: 'Graph', hint: 'The map of how pages link to each other.', views: ['graph'], palette: ['graph'] },
  { id: 'maps', group: 'World', label: 'Maps', hint: 'World maps with markers, paths and areas, and /pin.', views: ['maps', 'map'], slash: ['pin'], palette: ['maps'], permissions: ['maps', 'markers'] },
  { id: 'travel', group: 'World', label: 'Travel on maps', hint: 'How long a way takes when measuring, and the party travelling with the date moving on and encounters on the road.', routes: [route('POST', `/api/maps/${W}/travel`)] },
  { id: 'timeline', group: 'World', label: 'Timeline and calendar', hint: 'Events on the timeline, the world\'s calendar and /teven.', views: ['timeline'], slash: ['teven'], palette: ['timeline'], permissions: ['events', 'calendar'] },
  { id: 'relations', group: 'World', label: 'Relations', hint: 'Family trees, allies and rivals, and /relation.', views: ['relations'], slash: ['relation'], permissions: ['relations'] },
  { id: 'boards', group: 'World', label: 'Boards', hint: 'Boards of notes and pages joined by strings.', views: ['boards', 'board'], palette: ['boards'], permissions: ['boards'] },

  // Toolkit
  { id: 'library', group: 'Toolkit', label: 'Library', hint: 'The reference of creatures, spells and items, and adding from it.', views: ['library'], palette: ['library', 'libraryview'] },
  { id: 'templates', group: 'Toolkit', label: 'Templates', hint: 'Page templates and their /name commands.', views: ['templates', 'template'], palette: ['templates'], permissions: ['templates'] },
  { id: 'generators', group: 'Toolkit', label: 'Generators', hint: 'Names, people, inns, shops, hooks and loot made up on the spot.', views: ['generators'], palette: ['generators'] },
  { id: 'pagetypes', group: 'Toolkit', label: 'Special page designer', hint: 'Designing kinds of pages. Pages of those kinds stay.', views: ['pagetypes', 'pagetype'], permissions: ['pagetypes'] },
  { id: 'statforms', group: 'Toolkit', label: 'Stat block forms', hint: 'Designing forms for stat blocks of other game systems.', views: ['stattemplates', 'stattemplate'], permissions: ['statforms'] },

  // Tabletop
  { id: 'tabletop', group: 'Tabletop', label: 'Tabletop', hint: 'The virtual table with scenes, tokens, chat and dice.', views: ['tabletop'], palette: ['tabletop'], permissions: ['macros'], routes: [route('*', `/api/workspaces/${W}/tables`), route('*', `/api/tables/${W}`)] },
  { id: 'combat', group: 'Tabletop', label: 'Combat tracker', hint: 'Initiative and rounds at the table.' },
  { id: 'encounters', group: 'Tabletop', label: 'Encounters', hint: 'Planning and building encounters at the table.' },
  { id: 'handouts', group: 'Tabletop', label: 'Handouts', hint: 'Letters, pictures and maps shown to the players.' },
  { id: 'decks', group: 'Tabletop', label: 'Roll tables, decks and sound', hint: 'Shared roll tables, card decks and the jukebox at the table.' },
  { id: 'cues', group: 'Tabletop', label: 'Cue sheet', hint: 'Scenes, sound, handouts and words lined up for the session and played with one key.' },
  { id: 'downtime', group: 'Tabletop', label: 'Between sessions', hint: 'Players write what their characters do until the next game, and the GM answers.' },

  // Sharing
  { id: 'share', group: 'Sharing', label: 'Public links', hint: 'Read-only links to a page that anyone can open.', permissions: ['share'] },
  { id: 'export', group: 'Sharing', label: 'Page export', hint: 'Downloading a page as Markdown.', routes: [route('GET', `/api/pages/${W}/markdown`)] },
  { id: 'worldexport', group: 'Sharing', label: 'World export', hint: 'Downloading the whole world as a .zip.', routes: [route('GET', `/api/workspaces/${W}/export`)] },
  { id: 'copy', group: 'Sharing', label: 'Copy to another world', hint: 'Copying pages and folders into another world.', palette: ['copyworld'] },
  { id: 'import', group: 'Sharing', label: 'Import pages', hint: 'Bringing pages in from Obsidian, Notion, World Anvil and others.' },
]

const byId = new Map(FEATURES.map((f) => [f.id, f]))
export const featureById = (id: string) => byId.get(id)
export const isFeature = (id: string) => byId.has(id)

/** Is the feature on, given the world's stored switches? Missing means on. */
export const featureOnIn = (switches: Record<string, boolean> | null | undefined, id: string) => switches?.[id] !== false

/** The feature a view belongs to, if any. */
export const featureOfView = (view: string) => FEATURES.find((f) => f.views?.includes(view))
/** The feature a slash command belongs to, if any. */
export const featureOfSlash = (cmd: string) => FEATURES.find((f) => f.slash?.some((s) => (s.endsWith('-') ? cmd.startsWith(s) : s === cmd)))
/** The feature a palette command belongs to, if any. */
export const featureOfCommand = (cmd: string) => FEATURES.find((f) => f.palette?.includes(cmd))
