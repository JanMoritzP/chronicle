// What waits for this person from tables played by post: their turn has come, the GM answered their downtime.
// Loaded when the app opens, added to as notices come in over the live stream, and seen once the person sits down at that table.
import { create } from 'zustand'

export interface Notice { id: string; ws: string; table: string | null; kind: string; text: string; at: number }

export const useNotices = create<{ list: Notice[] }>(() => ({ list: [] }))

export async function loadNotices() {
  try {
    const r = await fetch('/api/notices')
    if (r.ok) useNotices.setState({ list: await r.json() })
  } catch { /* offline: they come with the next load */ }
}

/** A new notice: kept, and shown by the system when the person allowed it and is not looking at the app. */
export function addNotice(n: Notice) {
  useNotices.setState((s) => ({ list: [n, ...s.list.filter((x) => x.id !== n.id && !(n.kind === 'turn' && x.kind === 'turn' && x.ws === n.ws && x.table === n.table))] }))
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) new Notification('Chronicle', { body: n.text, tag: `${n.ws}:${n.table ?? ''}:${n.kind}` })
  } catch { /* no system notices here */ }
}

/** The notices of a table were seen (the person sat down at it, here or in another tab). */
export function seenTable(ws: string, table: string | null) {
  useNotices.setState((s) => ({ list: s.list.filter((x) => !(x.ws === ws && x.table === table)) }))
}

export async function dismiss(ids: string[]) {
  useNotices.setState((s) => ({ list: s.list.filter((x) => !ids.includes(x.id)) }))
  await fetch('/api/notices/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => {})
}

/** Asks the browser to show notices while the app is in the background. */
export async function askForSystemNotices(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  return Notification.requestPermission()
}
