/** Surface texture of the app (body, sidebar, cards). */
export type Material = 'plain' | 'paper' | 'cloth' | 'leather' | 'moss' | 'stone' | 'wash' | 'vellum'
/** Book-like details on pages: heading flourishes, drop caps, card corners. */
export type Ornament = 'none' | 'flourish'
/** The animated layer behind the app. */
export type Ambience = 'none' | 'embers' | 'stars' | 'dust' | 'leaves' | 'petals' | 'fog' | 'ink' | 'fireflies' | 'rain'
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
  { id: 'linen', name: 'Linen', dark: false, swatch: ['#f4f1ec', '#a07a54', '#2f2a25'], look: { material: 'cloth', ornament: 'flourish', ambience: 'dust' } },
  { id: 'sage', name: 'Sage', dark: false, swatch: ['#e9eee4', '#6f8a5f', '#27311f'], look: { material: 'paper', ornament: 'flourish', ambience: 'leaves' } },
  { id: 'tide', name: 'Tide', dark: false, swatch: ['#e6edf0', '#4f7f94', '#1f2f38'], look: { material: 'paper', ornament: 'flourish', ambience: 'fog' } },
  { id: 'rosewood', name: 'Rosewood', dark: false, swatch: ['#f1e6e4', '#a35d62', '#35201f'], look: { material: 'paper', ornament: 'flourish', ambience: 'petals' } },
  { id: 'tavern', name: 'Tavern', dark: true, swatch: ['#2a211b', '#c58f55', '#eadcc8'], look: { material: 'leather', ornament: 'flourish', ambience: 'embers' } },
  { id: 'ink', name: 'Ink', dark: true, swatch: ['#1c1d21', '#9a8cff', '#e4e4ea'], look: { material: 'wash', ornament: 'flourish', ambience: 'ink' } },
  { id: 'forest', name: 'Forest', dark: true, swatch: ['#1b2420', '#7fb089', '#dbe8dd'], look: { material: 'moss', ornament: 'flourish', ambience: 'fireflies' } },
  { id: 'dusk', name: 'Dusk', dark: true, swatch: ['#241f2d', '#c08ad8', '#e8e0f0'], look: { material: 'vellum', ornament: 'flourish', ambience: 'stars' } },
  { id: 'slate', name: 'Slate', dark: true, swatch: ['#1f252b', '#6aa6c9', '#dde6ec'], look: { material: 'stone', ornament: 'flourish', ambience: 'rain' } },
]

const PLAIN: Look = { material: 'plain', ornament: 'none', ambience: 'none' }

function store(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* private window: the look still applies for this visit */ }
}

export function atmosphereLevel(): AtmosphereLevel {
  try {
    const v = localStorage.getItem('atmosphere')
    if (v === 'still' || v === 'off') return v
  } catch { /* fall through to the default */ }
  return 'full'
}

/** Sets the data attributes the look's CSS hangs on, and remembers them so index.html can set them before the first paint. */
function applyLook(themeId: string, level: AtmosphereLevel) {
  const t = THEMES.find((x) => x.id === themeId)
  const look = level === 'off' ? PLAIN : t?.look ?? PLAIN
  const ambience = level === 'still' && look.ambience !== 'none' ? `${look.ambience} still` : look.ambience
  const root = document.documentElement.dataset
  root.material = look.material
  root.ornament = look.ornament
  root.ambience = ambience
  store('look', JSON.stringify({ material: look.material, ornament: look.ornament, ambience }))
  window.dispatchEvent(new Event('chronicle-look'))
}

export function applyTheme(id: string) {
  document.documentElement.dataset.theme = id
  store('theme', id)
  const t = THEMES.find((x) => x.id === id)
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t?.swatch[0] ?? '#e9dfd0')
  applyLook(id, atmosphereLevel())
}

export function applyAtmosphere(level: AtmosphereLevel) {
  store('atmosphere', level)
  applyLook(document.documentElement.dataset.theme ?? 'parchment', level)
}
