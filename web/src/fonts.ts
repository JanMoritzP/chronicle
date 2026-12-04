export interface FontChoice { id: string; name: string; stack: string; group: string }

const SERIF = 'Georgia, "Times New Roman", serif'
const SANS = '"Segoe UI", system-ui, sans-serif'
const f = (id: string, name: string, family: string, fallback: string, group: string): FontChoice => ({ id, name, stack: `"${family}", ${fallback}`, group })

// The first group comes with the device; the others ship with the app (fontfaces.ts), so they work offline and look
// the same for everyone at the table.
export const FONTS: FontChoice[] = [
  { id: 'system', name: 'System sans', stack: '-apple-system, "Segoe UI", Inter, system-ui, sans-serif', group: 'On this device' },
  { id: 'serif', name: 'Serif (Georgia)', stack: 'Georgia, "Iowan Old Style", "Palatino Linotype", Palatino, "Times New Roman", serif', group: 'On this device' },
  { id: 'book', name: 'Book (Palatino)', stack: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif', group: 'On this device' },
  { id: 'humanist', name: 'Humanist (Candara)', stack: 'Candara, Optima, Calibri, "Segoe UI", sans-serif', group: 'On this device' },
  { id: 'rounded', name: 'Rounded', stack: '"Trebuchet MS", "Segoe UI", Verdana, sans-serif', group: 'On this device' },
  { id: 'mono', name: 'Monospace', stack: 'ui-monospace, "Cascadia Code", Consolas, Menlo, monospace', group: 'On this device' },
  { id: 'dyslexic', name: 'Readable (Verdana)', stack: 'Verdana, Tahoma, sans-serif', group: 'On this device' },

  f('eb-garamond', 'EB Garamond', 'EB Garamond', SERIF, 'Book'),
  f('lora', 'Lora', 'Lora', SERIF, 'Book'),
  f('merriweather', 'Merriweather', 'Merriweather', SERIF, 'Book'),
  f('crimson-pro', 'Crimson Pro', 'Crimson Pro', SERIF, 'Book'),
  f('alegreya', 'Alegreya', 'Alegreya', SERIF, 'Book'),
  f('libre-baskerville', 'Libre Baskerville', 'Libre Baskerville', SERIF, 'Book'),
  f('cormorant', 'Cormorant Garamond', 'Cormorant Garamond', SERIF, 'Book'),
  f('spectral', 'Spectral', 'Spectral', SERIF, 'Book'),

  f('cinzel', 'Cinzel', 'Cinzel', SERIF, 'Fantasy'),
  f('cinzel-decorative', 'Cinzel Decorative', 'Cinzel Decorative', SERIF, 'Fantasy'),
  f('im-fell', 'IM Fell English', 'IM Fell English', SERIF, 'Fantasy'),
  f('uncial', 'Uncial Antiqua', 'Uncial Antiqua', SERIF, 'Fantasy'),
  f('medieval-sharp', 'MedievalSharp', 'MedievalSharp', SERIF, 'Fantasy'),
  f('almendra', 'Almendra', 'Almendra', SERIF, 'Fantasy'),
  f('fondamento', 'Fondamento', 'Fondamento', SERIF, 'Fantasy'),
  f('macondo', 'Macondo', 'Macondo', SERIF, 'Fantasy'),
  f('metamorphous', 'Metamorphous', 'Metamorphous', SERIF, 'Fantasy'),
  f('eagle-lake', 'Eagle Lake', 'Eagle Lake', SERIF, 'Fantasy'),
  f('pirata', 'Pirata One', 'Pirata One', SERIF, 'Fantasy'),
  f('grenze', 'Grenze Gotisch', 'Grenze Gotisch', SERIF, 'Fantasy'),
  f('new-rocker', 'New Rocker', 'New Rocker', SERIF, 'Fantasy'),

  f('caveat', 'Caveat', 'Caveat', 'cursive', 'Handwriting'),
  f('kalam', 'Kalam', 'Kalam', 'cursive', 'Handwriting'),
  f('dancing-script', 'Dancing Script', 'Dancing Script', 'cursive', 'Handwriting'),

  f('inter', 'Inter', 'Inter', SANS, 'Clean'),
  f('source-sans', 'Source Sans 3', 'Source Sans 3', SANS, 'Clean'),
  f('nunito', 'Nunito', 'Nunito', SANS, 'Clean'),
  f('alegreya-sans', 'Alegreya Sans', 'Alegreya Sans', SANS, 'Clean'),
  f('atkinson', 'Atkinson Hyperlegible', 'Atkinson Hyperlegible', SANS, 'Clean'),
  f('lexend', 'Lexend', 'Lexend', SANS, 'Clean'),

  f('special-elite', 'Special Elite (typewriter)', 'Special Elite', 'monospace', 'Typewriter and code'),
  f('courier-prime', 'Courier Prime', 'Courier Prime', 'monospace', 'Typewriter and code'),
  f('jetbrains-mono', 'JetBrains Mono', 'JetBrains Mono', 'monospace', 'Typewriter and code'),

  f('orbitron', 'Orbitron', 'Orbitron', SANS, 'Sci-fi and horror'),
  f('exo', 'Exo 2', 'Exo 2', SANS, 'Sci-fi and horror'),
  f('creepster', 'Creepster', 'Creepster', 'cursive', 'Sci-fi and horror'),
]

export const FONT_GROUPS = [...new Set(FONTS.map((x) => x.group))]
export const fontOf = (id: string | null | undefined) => (id ? FONTS.find((x) => x.id === id) : undefined)

export interface FontPrefs { ui: string; body: string; size: number }

const KEY = 'fonts'
export const DEFAULT_FONTS: FontPrefs = { ui: 'system', body: 'system', size: 100 }

export function loadFonts(): FontPrefs {
  try { return { ...DEFAULT_FONTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULT_FONTS }
}

/** A choice id from FONTS, or any custom CSS font-family string the user typed. */
const stackOf = (v: string) => fontOf(v)?.stack ?? (v.trim() || FONTS[0].stack)

/** The fonts a GM chose for the open world: its page text and its titles. A person's own page text font wins over them. */
export interface WorldFonts { body?: string | null; display?: string | null }
let world: WorldFonts = {}

export function applyFonts(p: FontPrefs = loadFonts()) {
  const root = document.documentElement.style
  const own = p.body !== 'system'
  const body = own ? (p.body === 'same' ? stackOf(p.ui) : stackOf(p.body)) : fontOf(world.body)?.stack ?? stackOf('system')
  root.setProperty('--font-ui', stackOf(p.ui))
  root.setProperty('--font-body', body)
  // Titles follow the world's title font, then the reading font when one was picked. With neither, styles.css decides:
  // a book serif, or the theme's own title font.
  const display = !own && fontOf(world.display) ? fontOf(world.display)!.stack : own || fontOf(world.body) ? body : null
  if (display) root.setProperty('--font-display', display)
  else root.removeProperty('--font-display')
  root.setProperty('--font-scale', String(Math.min(1.6, Math.max(0.7, p.size / 100))))
}

export function setWorldFonts(next: WorldFonts | null | undefined) {
  const w = { body: next?.body ?? null, display: next?.display ?? null }
  if (w.body === (world.body ?? null) && w.display === (world.display ?? null)) return
  world = w
  applyFonts()
}

export function saveFonts(p: FontPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p))
  applyFonts(p)
}
