import type { Mood } from './themes'

/** One entry of a page's history: who saved the page, when, and whether it came from a restore. */
export interface PageVersion {
  id: string; title: string; wordCount: number; createdAt: number
  authorName: string | null; reason: 'restore' | null; restoredFrom: number | null
}

export interface PageMeta {
  id: string
  /** library entry this page was imported from */
  library?: string | null
  folderId: string | null
  title: string
  icon: string | null
  aliases: string[]
  tags: string[]
  outline: { id: string; level: number; text: string }[]
  text: string
  hasStats: boolean
  portrait: string | null
  /** id of a page type (built-in key or custom page type id) */
  type?: string | null
  wordCount: number
  createdAt: number
  updatedAt: number
  /** its place among the pages of its folder when someone put it there by hand; null or missing: A to Z */
  position?: number | null
  /** open (not done) todo markers on the page */
  todos?: number
  /** GMs only: the page's own access rule, null when it follows its folder */
  access?: AccessRule | null
  /** everyone else: how far they reach on this page */
  level?: AccessLevel
  /** a player made this page themselves: it is theirs to share and delete */
  mine?: boolean
}
export type AccessLevel = 'none' | 'view' | 'edit'
/** Who sees a page or a folder: a level for everyone in the world and levels for single people (user ids). */
export interface AccessRule { everyone?: AccessLevel; people?: Record<string, AccessLevel> }
export type WorldRole = 'gm' | 'editor' | 'viewer'
/** A player character as the party overview shows it. */
export interface PartyMember {
  id: string; title: string; portrait: string | null; players: string[]
  sheet: import('./lib/sheet').Sheet | null
  conditions: string[]; effects: string[]
  at: { scene: string; table: string | null } | null
}
/** A table of a world: the world's own (id null) or one a GM added. */
export interface TableInfo { id: string | null; name: string; scenes: number; online: string[]; seats: number; open: boolean }
export interface Member { id: string; username: string; role: 'owner' | WorldRole; readOnlyAccount: boolean }
export interface TodoItem {
  pageId: string; id: string; message: string; done: boolean; context: string
  createdAt: number; doneAt: number | null; pageTitle: string; pageIcon: string | null
  /** by when, a real date (YYYY-MM-DD), and who should do it (a username) */
  due: string | null; who: string | null
}
export interface CommentItem {
  pageId: string; id: string; from: string; to: string; message: string; done: boolean; context: string
  createdAt: number; doneAt: number | null; pageTitle: string; pageIcon: string | null
}
export interface Person { id: string; username: string; /** what they may do in this world */ role: 'owner' | WorldRole }
export interface Folder { id: string; parentId: string | null; name: string; sort: number; /** GMs only: the folder's own rule */ access?: AccessRule | null; /** everyone else: how far they reach in it */ level?: AccessLevel }
export interface LinkRow { sourceId: string; targetId: string | null; targetName: string; anchor: string | null; embed: number; /** set when the link points into the Open5e library */ libKey?: string | null }
export interface Zettel { id: string; body: string; tags: string[]; createdAt: number; pageId: string | null; processedAt: number | null }
export type RuleSystem = '5e' | '5e-2024' | 'pf2e'
/** Colours a person or a GM made in the theme editor; the rest of the look (texture, ornament, ambience) comes from `base`. */
export interface CustomLook { name: string; base: string; bg: string; text: string; accent: string }
export interface WorldSettings {
  newPageTodo: string; system?: RuleSystem; invites?: boolean; /** id of the installed system pack the world plays by */ pack?: string
  /** the theme everyone in the world sees, or null for each person's own */
  look?: string | null
  /** the weather the GM laid over everyone's app */
  mood?: Mood | null
  /** the world's own colours from the theme editor, shown when look is "custom" */
  customLook?: CustomLook | null
  /** the fonts of the world's page text and titles (ids from fonts.ts) */
  font?: { body?: string | null; display?: string | null } | null
  /** players see only what is shared with them, what they play and what they made */
  sharedOnly?: boolean
  /** pages found at the table: ask the GM, show them to the players by themselves, or neither */
  discover?: 'off' | 'ask' | 'auto'
  /** today in the world: a day of the calendar (as the timeline counts) and the hour */
  clock?: WorldClock | null
  /** the next game: when, a line about it, and dates proposed to the players */
  nextSession?: NextSession | null
  /** features the GM turned off for everyone (lib/features.ts): only those that are off, id → false */
  features?: Record<string, boolean>
}
export interface WorldClock { t: number; hour: number }
export interface NextSession { at: number | null; note: string; options: number[] }
export type Answer = 'yes' | 'maybe' | 'no'
/** what one person keeps for themselves in a world */
export interface MyPrefs { favourites: string[]; seenAt: number | null; prevSeenAt: number | null; answers: Record<string, Answer> }
export interface WhatsNew { since: number | null; pages: { pageId: string; at: number; who: string[] }[] }
export interface Invite { id: string; label: string; role: 'editor' | 'viewer'; createdAt: number; expiresAt: number | null; maxUses: number | null; uses: number; lastUsedAt: number | null; status: 'open' | 'revoked' | 'expired' | 'used up' }
export interface Workspace { id: string; name: string; settings?: WorldSettings; /** what this account may do in the world; viewers get a read-only app */ role?: WorldRole }
export interface User { id: string; username: string; role: 'owner' | 'editor' | 'viewer' }
export interface FullPage extends PageMeta {
  content: any; props: Record<string, any>
  /** the text holds secrets kept from this person: it came without them and is read-only for them */
  secretsHidden?: boolean
  /** found by the players at the table: when, and in which session */
  found?: { at: number; session: number | null }
  /** GMs only: the page's rule and the one it would follow from its folder */
  accessInfo?: { rule: AccessRule | null; inherited: AccessRule | null; inheritedFrom: string | null }
}
export type Pt = [number, number]
export type Geometry = Pt | Pt[]
export interface Keyframe { t: number; geometry?: Geometry; hidden?: boolean }
export interface Waypoint { arrive: number | null; depart: number | null }
export interface Journey { mode: string; waypoints: Waypoint[] }
export interface MapMeta {
  id: string; workspaceId: string; parentMapId: string | null; name: string; width: number | null; height: number | null
  maxZoom: number | null; status: 'processing' | 'ready' | 'error'; error: string | null; scale: number | null; createdAt: number
}
export interface MapLayer { id: string; name: string; sort: number; visible: boolean }
export interface MapItem {
  id: string; mapId: string; layerId: string | null; kind: 'point' | 'line' | 'polygon'; title: string; geometry: Geometry
  pageId: string | null; targetMapId: string | null; style: { color?: string; glide?: boolean; [k: string]: any }
  timeMode: 'static' | 'timed' | 'journey'; keyframes: Keyframe[]; journey: Journey | null
  /** who it is kept from, besides those who do not see its page (sent by newer servers) */
  access?: AccessRule | null
}
export interface MapFull extends MapMeta { layers: MapLayer[]; items: MapItem[] }
export interface CopyPreview { pages: { id: string; title: string; exists: boolean }[]; linked: { id: string; title: string; mentions: number; exists: boolean }[]; alreadyUnresolved: number }
export interface CopyResult { workspaceId: string; pages: { from: string; to: string; title: string; renamed: boolean }[]; ghostLinks: number; unresolvedNames: number; images: number
  /** sent by newer servers */
  pageTypes?: number; events?: number; pins?: number; pinsLeft?: number; versions?: number
}
export interface SessionStats { pagesCreated: number; wordsWritten: number; pagesTouched: number }
export interface GameSession {
  id: string; number: number; title: string; playedOn: string; tStart: number | null; tEnd: number | null
  pageId: string | null; pageTitle: string | null; stats: SessionStats
}
export interface StatsResult {
  totals: SessionStats
  daily: { day: string; words: number; pages: number }[]
  top: { pageId: string; title: string; words: number }[]
  world: { pages: number; words: number }
}
export interface Relation { id: string; sourceId: string; targetId: string; kind: 'parent' | 'spouse' | 'sibling' | 'other'; label: string }
export interface EventRow { id: string; pageId: string | null; title: string; tStart: number; tEnd: number | null; access?: AccessRule | null }
export interface Template { id: string; name: string; slug: string; description: string; content: any; updatedAt: number }
export interface PageType { id: string; name: string; icon: string; tag: string; source: string; definition: Record<string, any>; updatedAt: number }
export interface EncounterBody { name: string; party: number[]; notes: string; monsters: { pageId: string; count: number }[] }
export interface Macro { id: string; name: string; text: string; shared: boolean; mine: boolean; updatedAt: number }
export interface Encounter extends EncounterBody { id: string; updatedAt: number }
export interface StatTemplateRow { id: string; name: string; sections: any[]; look?: Record<string, any>; updatedAt: number }
export interface Bootstrap { /** what this person is in the world (older caches lack it) */ role?: WorldRole; /** what they may make here, by permission id (older caches lack it) */ permissions?: Record<string, boolean>; pages: PageMeta[]; folders: Folder[]; links: LinkRow[]; zettels: Zettel[]; templates?: Template[]; pageTypes?: PageType[]; statTemplates?: StatTemplateRow[] }

export interface PluginField { key: string; label: string; type: 'text' | 'number' | 'boolean'; help?: string; placeholder?: string; value: string | number | boolean }
export interface PluginInfo {
  id: string; name: string; version: string; description: string; bundled: boolean; enabled: boolean; active: boolean; error: string; status: string
  config: PluginField[]; actions: { label: string; route: string; help?: string }[]
}
export interface BackupInfo { name: string; size: number; createdAt: number; kind: 'daily' | 'pre-restore' | 'other' }

export type LibraryCategory = 'creature' | 'magicitem' | 'item' | 'spell' | 'class' | 'species' | 'background' | 'feat' | 'condition'
  | 'weaponproperty' | 'damagetype' | 'skill' | 'ability' | 'school' | 'language' | 'creaturetype' | 'alignment' | 'size' | 'rule'
  /** homebrew only: any other page (a place, a god, a piece of lore) */
  | 'page'
/** The blank character sheet PDF the server owner uploaded for Export as PDF. */
export interface SheetPdfStatus { uploaded: boolean; size?: number; at?: number }
export interface LibraryStatus { count: number; /** entries from Open5e, the rest is homebrew */ open5e: number; version: number; byCategory: Record<string, number>; updatedAt: number | null; running: boolean; phase: string; error: string | null }
/** One row per entry: key, category, name, source key, short description. */
export type LibraryRow = [string, LibraryCategory, string, string, string]
export interface LibraryIndex { version: number; sources: Record<string, string>; rows: LibraryRow[] }
/** A spell of a class, as the library lists it for the class spell picker. */
export interface ClassSpell { key: string; name: string; level: number; school: string; ritual: boolean; concentration: boolean; system: string }
export interface LibraryEntry { key: string; category: LibraryCategory; name: string; source: string; sourceName: string; license: string; permalink: string; /** the homebrew library it is in */ homebrew?: string; data: any }
/** A homebrew library: entries people made or pushed from their pages. */
export interface LibraryCollection { id: string; name: string; description: string; author: string; license: string; createdBy: string; createdAt: number; updatedAt: number; count: number }
export interface LibraryCollectionEntry { key: string; category: LibraryCategory; name: string; sub: string; updatedAt: number }
/** A homebrew entry as stored and as written in a library file (docs/LIBRARY.md). */
export interface HomebrewEntry {
  id?: string; category: LibraryCategory; name: string; sub?: string; type?: string
  fields?: Record<string, any>; sheet?: Record<string, any>; rules?: Record<string, any>; content?: any; text?: string; portrait?: string; tags?: string[]
}
/** A class, species or background for the character builder: homebrew (with rules, or fields to work them out from) or Open5e. */
export interface BuilderEntry { key: string; category: 'class' | 'species' | 'background'; name: string; library: string; rules?: Record<string, any> | null; fields?: Record<string, any> | null; open5e?: Record<string, any> }
