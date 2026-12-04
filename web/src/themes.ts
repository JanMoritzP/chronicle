/** Surface texture of the app (body, sidebar, cards). */
export type Material = 'plain' | 'paper' | 'cloth' | 'leather' | 'moss' | 'stone' | 'wash' | 'vellum'
/** Book-like details on pages: heading flourishes, drop caps, card corners. */
export type Ornament = 'none' | 'flourish'
/** The animated layer behind the app. */
export type Ambience = 'none' | 'embers' | 'stars' | 'dust' | 'leaves' | 'petals' | 'fog' | 'ink' | 'fireflies' | 'rain' | 'snow'
/** How much of a theme's atmosphere a person wants: all of it, everything but movement, or flat colours only. */
export type AtmosphereLevel = 'full' | 'still' | 'off'
export const ATMOSPHERES: [AtmosphereLevel, string][] = [['full', 'Full'], ['still', 'Still'], ['off', 'Off']]

export interface Look { material: Material; ornament: Ornament; ambience: Ambience }
export interface Theme { id: string; name: string; dark: boolean; swatch: [string, string, string]; look?: Look }

// The actual colour values live in styles.css as [data-theme="<id>"] blocks. To add a theme: add a block there and an entry here.
// A theme's `look` adds the matching [data-material], [data-ornament] and [data-ambience] rules; the colours of an
// ambience come from the theme's --amb-1 and --amb-2.
export const THEMES: Theme[] = [
  { id: 'parchment', name: 'Parchment', dark: false, swatch: ['#efe6d8', '#8b6b4a', '#3b2f25'], look: { material: 'paper', ornament: 'flourish', ambience: 'dust' } },
  { id: 'linen', name: 'Linen', dark: false, swatch: ['#f4f1ec', '#886847', '#2f2a25'], look: { material: 'cloth', ornament: 'flourish', ambience: 'dust' } },
  { id: 'sage', name: 'Sage', dark: false, swatch: ['#e9eee4', '#5e7551', '#27311f'], look: { material: 'paper', ornament: 'flourish', ambience: 'leaves' } },
  { id: 'tide', name: 'Tide', dark: false, swatch: ['#e6edf0', '#477285', '#1f2f38'], look: { material: 'paper', ornament: 'flourish', ambience: 'fog' } },
  { id: 'rosewood', name: 'Rosewood', dark: false, swatch: ['#f1e6e4', '#a35d62', '#35201f'], look: { material: 'paper', ornament: 'flourish', ambience: 'petals' } },
  { id: 'tavern', name: 'Tavern', dark: true, swatch: ['#2a211b', '#c58f55', '#eadcc8'], look: { material: 'leather', ornament: 'flourish', ambience: 'embers' } },
  { id: 'ink', name: 'Ink', dark: true, swatch: ['#1c1d21', '#9a8cff', '#e4e4ea'], look: { material: 'wash', ornament: 'flourish', ambience: 'ink' } },
  { id: 'forest', name: 'Forest', dark: true, swatch: ['#1b2420', '#7fb089', '#dbe8dd'], look: { material: 'moss', ornament: 'flourish', ambience: 'fireflies' } },
  { id: 'dusk', name: 'Dusk', dark: true, swatch: ['#241f2d', '#c08ad8', '#e8e0f0'], look: { material: 'vellum', ornament: 'flourish', ambience: 'stars' } },
  { id: 'slate', name: 'Slate', dark: true, swatch: ['#1f252b', '#6aa6c9', '#dde6ec'], look: { material: 'stone', ornament: 'flourish', ambience: 'rain' } },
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

// The open world's look and mood. What is shown is the person's own theme, unless the world has a look and they follow it there.
let world: { id: string | null; look: string | null; mood: Mood | null } = { id: null, look: null, mood: null }

/** The theme a person picked for themselves. */
export const ownTheme = () => read('theme') || 'parchment'
/** Whether this person sees the world's look in that world (the default) or keeps their own theme there. */
export const followsWorld = (wsId: string) => read(`world-look:${wsId}`) !== 'mine'
/** The open world's look, when it has one: the theme id and whether this person follows it. */
export function worldLook(): { theme: Theme; follows: boolean } | null {
  const theme = world.id && world.look ? THEMES.find((t) => t.id === world.look) : undefined
  return theme && world.id ? { theme, follows: followsWorld(world.id) } : null
}

/** Puts the shown theme, its atmosphere and the world's mood on <html>, and remembers them so index.html can set them before the first paint. */
export function renderLook() {
  const wl = worldLook()
  const id = wl?.follows ? wl.theme.id : ownTheme()
  const t = THEMES.find((x) => x.id === id)
  const level = atmosphereLevel()
  const look = level === 'off' ? PLAIN : t?.look ?? PLAIN
  const ambience = level === 'still' && look.ambience !== 'none' ? `${look.ambience} still` : look.ambience
  const mood = level === 'off' ? null : MOODS.find((m) => m.id === world.mood) ?? null
  const root = document.documentElement.dataset
  root.theme = id
  root.material = look.material
  root.ornament = look.ornament
  root.ambience = ambience
  root.mood = mood?.id ?? 'none'
  root.moodAmbience = mood ? (level === 'still' ? `${mood.ambience} still` : mood.ambience) : 'none'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t?.swatch[0] ?? '#e9dfd0')
  store('shown-theme', id)
  store('look', JSON.stringify({ material: look.material, ornament: look.ornament, ambience }))
  window.dispatchEvent(new Event('chronicle-look'))
}

/** A person picks a theme. In a world with a look of its own that also means they keep their own theme there. */
export function applyTheme(id: string) {
  store('theme', id)
  if (world.id && world.look) store(`world-look:${world.id}`, 'mine')
  renderLook()
}

export function applyAtmosphere(level: AtmosphereLevel) {
  store('atmosphere', level)
  renderLook()
}

/** The world that is open, with its look and mood (null when there is none). */
export function setWorldLook(id: string | null, look: string | null, mood: Mood | null) {
  if (world.id === id && world.look === look && world.mood === mood) return
  world = { id, look, mood }
  renderLook()
}

/** See the world's look in this world, or keep one's own theme there. */
export function followWorldLook(wsId: string, follow: boolean) {
  store(`world-look:${wsId}`, follow ? 'world' : 'mine')
  renderLook()
}
