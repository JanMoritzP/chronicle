import type { CustomLook } from './types'

/** Surface texture of the app (body, sidebar, cards). */
export type Material = 'plain' | 'paper' | 'cloth' | 'leather' | 'moss' | 'stone' | 'wash' | 'vellum' | 'scan'
/** Book-like details on pages: heading flourishes, drop caps, card corners. */
export type Ornament = 'none' | 'flourish'
/** The animated layer behind the app. */
export type Ambience = 'none' | 'embers' | 'stars' | 'dust' | 'leaves' | 'petals' | 'fog' | 'ink' | 'fireflies' | 'rain' | 'snow'
/** How much of a theme's atmosphere a person wants: all of it, everything but movement, or flat colours only. */
export type AtmosphereLevel = 'full' | 'still' | 'off'
export const ATMOSPHERES: [AtmosphereLevel, string][] = [['full', 'Full'], ['still', 'Still'], ['off', 'Off']]

/** A live shader behind the app (Backdrop.tsx), for dark themes only. Optional: a look without one, such as every look saved before it existed, has none. */
export type Backdrop = 'none' | 'nebula' | 'caustic' | 'fire' | 'ink' | 'aurora' | 'mist'

export interface Look { material: Material; ornament: Ornament; ambience: Ambience; backdrop?: Backdrop }
export interface Theme { id: string; name: string; dark: boolean; swatch: [string, string, string]; look?: Look; /** a short line for the picker */ about?: string }

// The actual colour values live in styles.css as [data-theme="<id>"] blocks. To add a theme: add a block there and an entry here.
// A theme's `look` adds the matching [data-material], [data-ornament] and [data-ambience] rules; the colours of an
// ambience come from the theme's --amb-1 and --amb-2.
export const THEMES: Theme[] = [
  { id: 'parchment', name: 'Parchment', dark: false, swatch: ['#efe6d8', '#8b6b4a', '#3b2f25'], look: { material: 'paper', ornament: 'flourish', ambience: 'dust' } },
  { id: 'linen', name: 'Linen', dark: false, swatch: ['#f4f1ec', '#886847', '#2f2a25'], look: { material: 'cloth', ornament: 'flourish', ambience: 'dust' } },
  { id: 'sage', name: 'Sage', dark: false, swatch: ['#e9eee4', '#5e7551', '#27311f'], look: { material: 'paper', ornament: 'flourish', ambience: 'leaves' } },
  { id: 'tide', name: 'Tide', dark: false, swatch: ['#e6edf0', '#477285', '#1f2f38'], look: { material: 'paper', ornament: 'flourish', ambience: 'fog' } },
  { id: 'rosewood', name: 'Rosewood', dark: false, swatch: ['#f1e6e4', '#a35d62', '#35201f'], look: { material: 'paper', ornament: 'flourish', ambience: 'petals' } },
  { id: 'fey', name: 'Feywild', dark: false, swatch: ['#f3eff9', '#7a4cc2', '#2a2140'], look: { material: 'paper', ornament: 'flourish', ambience: 'fireflies' }, about: 'Pale violet with drifting motes' },
  { id: 'sepia', name: 'Sepia', dark: false, swatch: ['#f4ecd8', '#7a5a2e', '#2b2216'], look: { material: 'plain', ornament: 'none', ambience: 'none' }, about: 'Flat and still, like an e-reader' },
  { id: 'clear', name: 'Clear', dark: false, swatch: ['#f6f7f9', '#0a5fa8', '#16191d'], look: { material: 'plain', ornament: 'none', ambience: 'none' }, about: 'Blue and orange in place of red and green' },
  { id: 'tavern', name: 'Tavern', dark: true, swatch: ['#2a211b', '#c58f55', '#eadcc8'], look: { material: 'leather', ornament: 'flourish', ambience: 'embers', backdrop: 'fire' } },
  { id: 'ink', name: 'Ink', dark: true, swatch: ['#1c1d21', '#9a8cff', '#e4e4ea'], look: { material: 'wash', ornament: 'flourish', ambience: 'ink', backdrop: 'ink' } },
  { id: 'forest', name: 'Forest', dark: true, swatch: ['#1b2420', '#7fb089', '#dbe8dd'], look: { material: 'moss', ornament: 'flourish', ambience: 'fireflies', backdrop: 'mist' } },
  { id: 'dusk', name: 'Dusk', dark: true, swatch: ['#241f2d', '#c08ad8', '#e8e0f0'], look: { material: 'vellum', ornament: 'flourish', ambience: 'stars', backdrop: 'aurora' } },
  { id: 'slate', name: 'Slate', dark: true, swatch: ['#1f252b', '#6aa6c9', '#dde6ec'], look: { material: 'stone', ornament: 'flourish', ambience: 'rain', backdrop: 'mist' } },
  { id: 'crypt', name: 'Crypt', dark: true, swatch: ['#15100f', '#d8505c', '#ece2d0'], look: { material: 'stone', ornament: 'flourish', ambience: 'embers', backdrop: 'fire' }, about: 'Bone and blood by candlelight' },
  { id: 'underdark', name: 'Underdark', dark: true, swatch: ['#111316', '#5fd3b2', '#dde3e6'], look: { material: 'stone', ornament: 'flourish', ambience: 'fireflies', backdrop: 'caustic' }, about: 'Glowing fungus in deep caves' },
  { id: 'void', name: 'Void', dark: true, swatch: ['#0a0f1a', '#3fd0ff', '#d8e6f7'], look: { material: 'scan', ornament: 'none', ambience: 'stars', backdrop: 'nebula' }, about: 'A starship screen' },
  { id: 'contrast', name: 'High contrast', dark: true, swatch: ['#000000', '#ffd60a', '#ffffff'], look: { material: 'plain', ornament: 'none', ambience: 'none' }, about: 'White on black, the strongest contrast' },
]

/** The weather a GM can lay over everyone's app in a world, whatever theme each person sees. Its colours are in styles.css ([data-mood]). */
export type Mood = 'storm' | 'night' | 'fire' | 'mist' | 'snow'
export const MOODS: { id: Mood; name: string; ambience: Ambience }[] = [
  { id: 'storm', name: 'Storm', ambience: 'rain' },
  { id: 'night', name: 'Night', ambience: 'stars' },
  { id: 'fire', name: 'Fire', ambience: 'embers' },
  { id: 'mist', name: 'Mist', ambience: 'fog' },
  { id: 'snow', name: 'Snow', ambience: 'snow' },
]

const PLAIN: Look = { material: 'plain', ornament: 'none', ambience: 'none' }

function store(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* private window: the look still applies for this visit */ }
}
function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

export function atmosphereLevel(): AtmosphereLevel {
  const v = read('atmosphere')
  return v === 'still' || v === 'off' ? v : 'full'
}

// ----- custom themes: colours made in the theme editor, the rest of the look from a built-in theme -----

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
/** The contrast ratio of two #rrggbb colours (1 to 21); text wants 4.5 or more. */
export function contrast(a: string, b: string) {
  const x = lum(a), y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
export const isDark = (bg: string) => lum(bg) < 0.2

/** A person's own custom themes, with the ids they are stored under. */
export interface OwnCustom extends CustomLook { id: string }
export const WORLD_CUSTOM = 'world-custom'

export function customThemes(): OwnCustom[] {
  try {
    const v = JSON.parse(read('custom-themes') ?? '[]')
    return Array.isArray(v) ? v.filter((c) => c && typeof c.id === 'string' && /^#[0-9a-f]{6}$/i.test(c.bg ?? '')) : []
  } catch { return [] }
}

function asTheme(id: string, c: CustomLook): Theme {
  const base = THEMES.find((t) => t.id === c.base) ?? THEMES[0]
  return { id, name: c.name || 'My theme', dark: isDark(c.bg), swatch: [c.bg, c.accent, c.text], look: base.look }
}

/** Every theme a person can pick: the built-in ones, then their own. */
export const allThemes = (): Theme[] => [...THEMES, ...customThemes().map((c) => asTheme(c.id, c))]

/** The theme variables of custom colours: the other shades are mixed from the three chosen ones. */
export function customCss(id: string, c: CustomLook): string {
  const dark = isDark(c.bg)
  const mix = (a: string, p: number, b: string) => `color-mix(in srgb, ${a} ${p}%, ${b})`
  const v: Record<string, string> = {
    'bg': c.bg, 'text': c.text, 'accent': c.accent,
    'bg-side': dark ? mix(c.bg, 82, '#000') : mix(c.bg, 94, c.text),
    'bg-hover': mix(c.bg, 86, c.text),
    'panel': dark ? mix(c.bg, 93, c.text) : mix(c.bg, 55, '#fff'),
    'border': mix(c.bg, 78, c.text),
    'muted': mix(c.text, 72, c.bg),
    'accent-fg': lum(c.accent) > 0.35 ? '#14110d' : '#ffffff',
    'accent-soft': mix(c.accent, 22, c.bg),
    'link': mix(c.accent, 80, c.text),
    'danger': dark ? '#ef7c6a' : '#a8402f',
    'code': mix(c.bg, 90, c.text),
    'shadow': dark ? '0 8px 28px rgba(0, 0, 0, .5)' : '0 8px 28px rgba(0, 0, 0, .15)',
    'amb-1': c.accent, 'amb-2': mix(c.accent, 50, '#fff'),
    'hp-good': dark ? '#5cb85c' : '#3f8f46', 'hp-mid': dark ? '#e0b72f' : '#c99a12', 'hp-low': dark ? '#e0604f' : '#c0392b',
  }
  return `[data-theme="${id}"] { color-scheme: ${dark ? 'dark' : 'light'}; ${Object.entries(v).map(([k, x]) => `--${k}: ${x};`).join(' ')} }`
}

/** Writes the custom themes' variables into the page, and keeps them so index.html can put them back before the first paint. */
function renderCustomCss() {
  const css = [...customThemes().map((c) => customCss(c.id, c)), ...(world.custom ? [customCss(WORLD_CUSTOM, world.custom)] : [])].join('\n')
  let el = document.getElementById('custom-themes') as HTMLStyleElement | null
  if (!el) { el = document.createElement('style'); el.id = 'custom-themes' }
  // last in <head>, after the app's stylesheet, whose :root colours would win otherwise (index.html adds it before)
  if (el !== document.head.lastElementChild) document.head.appendChild(el)
  if (el.textContent !== css) el.textContent = css
  store('custom-css', css)
}

export function saveCustomTheme(c: OwnCustom) {
  const list = customThemes()
  const i = list.findIndex((x) => x.id === c.id)
  if (i >= 0) list[i] = c; else list.push(c)
  store('custom-themes', JSON.stringify(list))
  renderLook()
}

export function deleteCustomTheme(id: string) {
  store('custom-themes', JSON.stringify(customThemes().filter((x) => x.id !== id)))
  if (read('theme') === id) store('theme', 'parchment')
  renderLook()
}

// ----- which theme is shown -----

// The open world's look, mood and own colours, and the mood of the open page. What is shown is the person's own theme,
// unless the world has a look and they follow it there.
let world: { id: string | null; look: string | null; mood: Mood | null; custom: CustomLook | null } = { id: null, look: null, mood: null, custom: null }
let pageMood: Mood | null = null

/** Light and dark theme for "Auto", which follows the device's light or dark setting. */
export function autoPair(): { light: string; dark: string } {
  try {
    const v = JSON.parse(read('theme-auto') ?? '{}')
    return { light: typeof v.light === 'string' ? v.light : 'parchment', dark: typeof v.dark === 'string' ? v.dark : 'tavern' }
  } catch { return { light: 'parchment', dark: 'tavern' } }
}
const systemDark = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches

/** What a person picked: a theme id, or "auto". */
export const themeChoice = () => read('theme') || 'parchment'
/** The theme a person picked for themselves, with "auto" worked out for now. */
export function ownTheme() {
  const c = themeChoice()
  if (c !== 'auto') return c
  const p = autoPair()
  return systemDark() ? p.dark : p.light
}
/** Whether this person sees the world's look in that world (the default) or keeps their own theme there. */
export const followsWorld = (wsId: string) => read(`world-look:${wsId}`) !== 'mine'

const worldTheme = (): Theme | undefined => {
  if (!world.id || !world.look) return undefined
  if (world.look === 'custom') return world.custom ? asTheme(WORLD_CUSTOM, world.custom) : undefined
  return THEMES.find((t) => t.id === world.look)
}
/** The open world's look, when it has one: the theme and whether this person follows it. */
export function worldLook(): { theme: Theme; follows: boolean } | null {
  const theme = worldTheme()
  return theme && world.id ? { theme, follows: followsWorld(world.id) } : null
}

/** Puts the shown theme, its atmosphere and the mood on <html>, and remembers them so index.html can set them before the first paint. */
export function renderLook() {
  renderCustomCss()
  const wl = worldLook()
  const id = wl?.follows ? wl.theme.id : ownTheme()
  const t = wl?.follows ? wl.theme : allThemes().find((x) => x.id === id)
  const level = atmosphereLevel()
  const look = level === 'off' ? PLAIN : t?.look ?? PLAIN
  const ambience = level === 'still' && look.ambience !== 'none' ? `${look.ambience} still` : look.ambience
  const moodId = pageMood ?? world.mood
  const mood = level === 'off' ? null : MOODS.find((m) => m.id === moodId) ?? null
  const root = document.documentElement.dataset
  root.theme = t ? id : 'parchment'
  root.material = look.material
  root.atmosphere = level
  // only on a dark theme: the shader adds light to the background, which a light one cannot take
  root.backdrop = level === 'off' || !t?.dark ? 'none' : look.backdrop ?? 'none'
  root.ornament = look.ornament
  root.ambience = ambience
  root.mood = mood?.id ?? 'none'
  root.moodAmbience = mood ? (level === 'still' ? `${mood.ambience} still` : mood.ambience) : 'none'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t?.swatch[0] ?? '#e9dfd0')
  store('shown-theme', root.theme)
  // with Auto and no world look, index.html picks light or dark itself, so a device that switched overnight starts right
  store('shown-auto', !wl?.follows && themeChoice() === 'auto' ? JSON.stringify(autoPair()) : '')
  store('look', JSON.stringify({ material: look.material, ornament: look.ornament, ambience, backdrop: root.backdrop }))
  window.dispatchEvent(new Event('chronicle-look'))
}

if (typeof window !== 'undefined') window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (themeChoice() === 'auto') renderLook() })

/** A person picks a theme (or "auto"). In a world with a look of its own that also means they keep their own theme there. */
export function applyTheme(id: string) {
  store('theme', id)
  if (world.id && world.look) store(`world-look:${world.id}`, 'mine')
  renderLook()
}

/** The light and the dark theme "Auto" switches between. */
export function applyAutoPair(pair: { light: string; dark: string }) {
  store('theme-auto', JSON.stringify(pair))
  renderLook()
}

export function applyAtmosphere(level: AtmosphereLevel) {
  store('atmosphere', level)
  renderLook()
}

/** The world that is open, with its look, mood and own colours (null when there is none). */
export function setWorldLook(id: string | null, look: string | null, mood: Mood | null, custom: CustomLook | null = null) {
  if (world.id === id && world.look === look && world.mood === mood && JSON.stringify(world.custom) === JSON.stringify(custom)) return
  world = { id, look, mood, custom }
  renderLook()
}

/** The open page's own mood, which shows instead of the world's while the page is open (null for none). */
export function setPageMood(mood: Mood | null) {
  if (pageMood === mood) return
  pageMood = mood
  renderLook()
}

/** See the world's look in this world, or keep one's own theme there. */
export function followWorldLook(wsId: string, follow: boolean) {
  store(`world-look:${wsId}`, follow ? 'world' : 'mine')
  renderLook()
}
