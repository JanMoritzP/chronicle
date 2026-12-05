// Tells a player that their turn has come: a soft two-note chime, and the tab's title while the table is in the background.

let ctx: AudioContext | null = null

/** A short, quiet chime made in the browser (no sound file). Browsers allow it once the person has clicked on the page. */
export function chime() {
  try {
    ctx ??= new AudioContext()
    const now = ctx.currentTime
    for (const [i, f] of [659.25, 987.77].entries()) {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'sine'
      o.frequency.value = f
      const t = now + i * 0.16
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.12, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + 0.55)
    }
  } catch { /* no sound on this machine */ }
}

/** While the tab is hidden its title says whose turn it is, until the person comes back. */
export function titleNotice(text: string) {
  if (!document.hidden) return
  const before = document.title
  document.title = text
  const back = () => { if (!document.hidden) { document.title = before; document.removeEventListener('visibilitychange', back) } }
  document.addEventListener('visibilitychange', back)
}

/** The combatant whose turn has just begun is one of mine: the turn moved, to someone else than before. */
export function turnIsMine(prevTurn: string | null, turn: string | null, active: boolean, tokenOf: (combatantId: string) => { owners: string[] } | undefined, me: string | undefined): boolean {
  if (!active || !turn || turn === prevTurn || !me) return false
  return !!tokenOf(turn)?.owners.includes(me)
}
