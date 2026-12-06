// What a person does at the table while the connection is down: their chat and the moves of their tokens wait here and go
// out once the table is back. A token that was moved several times is only sent to where it went last. What waited too long
// (two minutes) is dropped rather than sent late, so a stale move does not jump a token in the middle of another scene.

/** The messages that wait for the connection; everything else needs the table to answer at once and is not kept. */
export const WAITS = new Set(['chat', 'token.move'])
export const KEEP_MS = 120_000
export const MAX_WAITING = 50

type Move = { id: string; x: number; y: number; [k: string]: unknown }
export interface Waiting { m: Record<string, unknown>; at: number }

export class Outbox {
  list: Waiting[] = []

  /** Keeps a message for later; false when it is not one that waits. */
  add(m: Record<string, unknown>, at = Date.now()): boolean {
    if (!WAITS.has(String(m.t))) return false
    if (m.t === 'token.move' && Array.isArray(m.moves)) {
      // an earlier move of the same token is replaced by this one
      const ids = new Set((m.moves as Move[]).map((x) => x.id))
      this.list = this.list
        .map((w) => (w.m.t === 'token.move' ? { ...w, m: { ...w.m, moves: (w.m.moves as Move[]).filter((x) => !ids.has(x.id)) } } : w))
        .filter((w) => w.m.t !== 'token.move' || (w.m.moves as Move[]).length > 0)
    }
    this.list.push({ m, at })
    if (this.list.length > MAX_WAITING) this.list = this.list.slice(-MAX_WAITING)
    return true
  }

  /** Everything still fresh enough to send, in the order it was done; the box is empty afterwards. */
  take(now = Date.now()): Record<string, unknown>[] {
    const out = this.list.filter((w) => now - w.at < KEEP_MS).map((w) => w.m)
    this.list = []
    return out
  }

  get size() { return this.list.length }
  clear() { this.list = [] }
}
