// A fight from the replay, made into something to keep: a page with its key moments and a picture of how it ended, or a short video.
import { colorFor } from '../lib/collab'
import { useStore } from '../store'
import { fightsOf, momentsOf, summaryOf, summaryText, type Fight, type FightEvent, type Moment, type ReplayChat } from './battle'
import { describe, standingAt, type Standing } from './replay'
import { uploadImage } from './upload'

export interface ReplayScene { id: string; name: string; bg: string; width: number; height: number }
export interface ReplayData { events: FightEvent[]; chat: ReplayChat[]; scenes: ReplayScene[] }
export { fightsOf }

export const FRAME_W = 880

/** Draws the tokens where they stood over the scene's picture, with hit point bars and, if given, a line of words along the bottom. */
export function drawStanding(ctx: CanvasRenderingContext2D, scene: ReplayScene, bg: HTMLImageElement | null, stand: Standing[], caption = '') {
  const W = ctx.canvas.width, H = ctx.canvas.height
  ctx.fillStyle = '#15131a'; ctx.fillRect(0, 0, W, H)
  if (bg) ctx.drawImage(bg, 0, 0, W, H)
  const k = W / scene.width
  for (const t of stand) {
    const x = t.x * k, y = t.y * k
    ctx.globalAlpha = t.hidden ? 0.45 : 1
    ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fillStyle = colorFor(t.id); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.stroke()
    if (t.hp !== null && t.hpMax) {
      const f = Math.max(0, Math.min(1, t.hp / t.hpMax))
      ctx.fillStyle = '#000'; ctx.fillRect(x - 13, y + 14, 26, 5)
      ctx.fillStyle = f > 0.5 ? '#3fae5a' : f > 0.2 ? '#d6a21e' : '#c0392b'; ctx.fillRect(x - 12, y + 15, 24 * f, 3)
      if (t.hp <= 0) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 7, y - 7); ctx.lineTo(x + 7, y + 7); ctx.moveTo(x + 7, y - 7); ctx.lineTo(x - 7, y + 7); ctx.stroke() }
    }
    ctx.globalAlpha = 1
    ctx.font = '12px sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3
    ctx.strokeText(t.name, x + 14, y + 4); ctx.fillText(t.name, x + 14, y + 4)
  }
  if (caption) {
    ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.fillRect(0, H - 34, W, 34)
    ctx.font = '15px sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(caption, 12, H - 12, W - 24)
  }
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = src })
}

const frameFor = (scene: ReplayScene) => {
  const c = document.createElement('canvas')
  c.width = FRAME_W; c.height = Math.max(200, Math.round((FRAME_W * scene.height) / scene.width))
  return c
}

/** The words shown for each step of a fight: its key moment if it has one, else what happened. */
function captions(data: ReplayData, fight: Fight, moments: Moment[]): string[] {
  let round = 1
  return data.events.slice(fight.from, fight.to).map((e) => {
    if (e.kind === 'turn' && typeof e.round === 'number') round = e.round
    const said = moments.filter((m) => m.ts === e.ts && (e.kind === 'hp' ? m.text.startsWith(e.name || 'Someone') : false)).map((m) => m.text).join(', ')
    const what = e.kind === 'turn' ? `${e.name}'s turn` : e.kind === 'fight' ? (e.state === 'start' ? 'The fight begins' : 'The fight is over') : said || describe(e)
    return `Round ${round} · ${what}`
  })
}

export const canRecord = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function'

/** Plays the fight onto a canvas and records it as a WebM video, about a minute at most. */
export async function recordFight(data: ReplayData, fight: Fight, onProgress?: (done: number) => void): Promise<Blob | null> {
  const scene = data.scenes.find((s) => s.id === fight.scene)
  if (!scene || !canRecord()) return null
  const bg = await loadImage(scene.bg)
  const canvas = frameFor(scene)
  const ctx = canvas.getContext('2d')!
  const moments = momentsOf(data.events, data.chat, fight)
  const words = captions(data, fight, moments)
  const steps = fight.to - fight.from
  const hold = Math.max(90, Math.min(450, 60_000 / Math.max(1, steps)))
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm'
  const rec = new MediaRecorder(canvas.captureStream(24), { mimeType: type, videoBitsPerSecond: 2_500_000 })
  const parts: Blob[] = []
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
  const stopped = new Promise<void>((r) => { rec.onstop = () => r() })
  const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms))
  drawStanding(ctx, scene, bg, standingAt(data.events, fight.from, fight.scene), `${scene.name} · The fight begins`)
  rec.start(500)
  await wait(900)
  for (let i = 0; i < steps; i++) {
    drawStanding(ctx, scene, bg, standingAt(data.events, fight.from + i + 1, fight.scene), words[i])
    onProgress?.((i + 1) / steps)
    await wait(hold)
  }
  await wait(1500)
  rec.stop()
  await stopped
  return new Blob(parts, { type: 'video/webm' })
}

/** Hands a file to the browser to save. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** A page for the wiki: how the fight went in a few sentences, a picture of how it ended, and its key moments round by round. */
export async function writeReport(wsId: string, data: ReplayData, fight: Fight) {
  const scene = data.scenes.find((s) => s.id === fight.scene) ?? null
  const moments = momentsOf(data.events, data.chat, fight)
  const summary = summaryOf(data.events, fight, moments)
  const text = (t: string) => ({ type: 'text', text: t })
  const body: unknown[] = [{ type: 'paragraph', content: [text(summaryText(summary, scene?.name ?? ''))] }]
  if (scene) {
    const canvas = frameFor(scene)
    drawStanding(canvas.getContext('2d')!, scene, await loadImage(scene.bg), standingAt(data.events, fight.to, fight.scene))
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    const url = blob ? await uploadImage(wsId, new File([blob], 'battle.png', { type: 'image/png' })) : null
    if (url) body.push({ type: 'image', attrs: { src: url, alt: `How the fight at ${scene.name} ended` } })
  }
  const rounds = [...new Set(moments.map((m) => m.round))].sort((a, b) => a - b)
  for (const r of rounds) {
    body.push({ type: 'heading', attrs: { level: 3 }, content: [text(`Round ${r}`)] })
    body.push({ type: 'bulletList', content: moments.filter((m) => m.round === r).map((m) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [text(m.text)] }] })) })
  }
  if (!rounds.length) body.push({ type: 'paragraph', content: [text('Nobody was hurt, and no natural 20 or 1 was rolled in the open.')] })
  const day = new Date(fight.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return useStore.getState().createPage({ title: `Battle${scene ? ` at ${scene.name}` : ''}, ${day}`, tags: ['battle'], content: { type: 'doc', content: body } })
}
