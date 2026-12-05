import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { del, get, set } from 'idb-keyval'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { featureOn } from './useFeature'

const MSG_SYNC = 0
const MSG_AWARENESS = 1
const CLOSE_RELOAD = 4001
const CLOSE_DENIED = 4003
/** how long to wait for the server before the page opens from the copy in the browser */
const OFFLINE_AFTER = 2500
const cacheKey = (pageId: string) => `ydoc:${pageId}`

export type CollabStatus = 'connecting' | 'connected' | 'offline'

/**
 * Connection to the shared document of one page. The Yjs document merges everyone's edits; this class only carries
 * updates to and from the server and keeps trying to reconnect, so typing during a dropped connection is not lost.
 *
 * Offline writing: the document is also kept in the browser (IndexedDB). A page opened without a connection opens from that
 * copy and can be written in; the next connection merges what was written, as any edit. When the server's document was replaced
 * in the meantime (a version was restored), merging would double the text, so instead `onConflict` gets the offline text.
 */
export class CollabProvider {
  readonly doc = new Y.Doc()
  readonly awareness = new awarenessProtocol.Awareness(this.doc)
  status: CollabStatus = 'connecting'
  synced = false
  private socket: WebSocket | null = null
  private attempt = 0
  private timer: number | undefined
  private closed = false
  private onStatus = new Set<() => void>()
  private onReload = new Set<() => void>()
  private onConflict = new Set<(doc: any) => void>()
  /** the state vector of the copy from the browser, to check the server's document still shares its history */
  private cachedSV: Map<number, number> | null = null
  private saveTimer: number | undefined
  private offlineTimer: number | undefined

  constructor(private pageId: string) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return
      const enc = encoding.createEncoder()
      encoding.writeVarUint(enc, MSG_SYNC)
      syncProtocol.writeUpdate(enc, update)
      this.send(encoding.toUint8Array(enc))
    })
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === this) return
      const enc = encoding.createEncoder()
      encoding.writeVarUint(enc, MSG_AWARENESS)
      encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]))
      this.send(encoding.toUint8Array(enc))
    })
    this.doc.on('update', () => {
      // keep the browser's copy, once the document holds the page (synced, or opened from the copy)
      if (!this.synced || this.closed) return
      window.clearTimeout(this.saveTimer)
      this.saveTimer = window.setTimeout(() => this.store(), 400)
    })
    void this.start()
  }

  private async start() {
    try {
      const saved = await get<Uint8Array>(cacheKey(this.pageId))
      // writing offline can be turned off for a world: the page then waits for the server
      if (saved && !this.closed && featureOn('offline')) {
        Y.applyUpdate(this.doc, saved, 'cache')
        this.cachedSV = Y.decodeStateVector(Y.encodeStateVector(this.doc))
        // no answer from the server soon: open from the copy, for writing offline
        this.offlineTimer = window.setTimeout(() => {
          if (this.synced || this.closed) return
          this.synced = true
          this.setStatus('offline')
        }, OFFLINE_AFTER)
      }
    } catch { /* no copy in this browser */ }
    this.connect()
  }

  private store() {
    if (this.closed) return
    set(cacheKey(this.pageId), Y.encodeStateAsUpdate(this.doc)).catch(() => {})
  }

  /** the server's document has none of the history of the copy in the browser: it was replaced while we were away */
  private replacedOnServer(serverSV: Map<number, number>): boolean {
    if (!this.cachedSV || !this.cachedSV.size) return false
    return ![...this.cachedSV.keys()].some((c) => serverSV.has(c))
  }

  subscribe(h: () => void) { this.onStatus.add(h); return () => { this.onStatus.delete(h) } }
  onReloadNotice(h: () => void) { this.onReload.add(h); return () => { this.onReload.delete(h) } }
  /** the page was replaced on the server while this browser held changes of its own: they come as an editor document */
  onConflictNotice(h: (doc: any) => void) { this.onConflict.add(h); return () => { this.onConflict.delete(h) } }

  private setStatus(status: CollabStatus) {
    if (this.status === status) return
    this.status = status
    this.onStatus.forEach((h) => h())
  }

  private send(msg: Uint8Array) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(msg)
  }

  private connect() {
    if (this.closed) return
    this.setStatus(this.synced ? 'offline' : 'connecting')
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/collab/${encodeURIComponent(this.pageId)}`
    const socket = new WebSocket(url)
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onopen = () => {
      this.attempt = 0
      const enc = encoding.createEncoder()
      encoding.writeVarUint(enc, MSG_SYNC)
      syncProtocol.writeSyncStep1(enc, this.doc)
      this.send(encoding.toUint8Array(enc))
      if (this.awareness.getLocalState() !== null) {
        const a = encoding.createEncoder()
        encoding.writeVarUint(a, MSG_AWARENESS)
        encoding.writeVarUint8Array(a, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]))
        this.send(encoding.toUint8Array(a))
      }
    }
    socket.onmessage = (e) => {
      if (typeof e.data === 'string') {
        const n = JSON.parse(e.data)
        if (n.t === 'reload') { this.forget(); this.onReload.forEach((h) => h()) }
        return
      }
      const bytes = new Uint8Array(e.data as ArrayBuffer)
      const dec = decoding.createDecoder(bytes)
      const type = decoding.readVarUint(dec)
      if (type === MSG_SYNC && this.cachedSV) {
        // before answering the server's first message with what it lacks, make sure it is still the same document
        const peek = decoding.createDecoder(bytes)
        decoding.readVarUint(peek)
        if (decoding.readVarUint(peek) === syncProtocol.messageYjsSyncStep1) {
          const sv = Y.decodeStateVector(decoding.readVarUint8Array(peek))
          if (this.replacedOnServer(sv)) {
            const offline = yXmlFragmentToProsemirrorJSON(this.doc.getXmlFragment('default'))
            this.closed = true
            this.forget()
            socket.close()
            this.onConflict.forEach((h) => h(offline))
            return
          }
          this.cachedSV = null
        }
      }
      if (type === MSG_SYNC) {
        const enc = encoding.createEncoder()
        encoding.writeVarUint(enc, MSG_SYNC)
        const step = syncProtocol.readSyncMessage(dec, enc, this.doc, this)
        if (step === syncProtocol.messageYjsSyncStep2) {
          window.clearTimeout(this.offlineTimer)
          this.synced = true
          this.setStatus('connected')
          this.store()
        }
        if (encoding.length(enc) > 1) this.send(encoding.toUint8Array(enc))
      } else if (type === MSG_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this)
      }
    }
    socket.onclose = (e) => {
      if (this.socket === socket) this.socket = null
      // other people's cursors are stale once we cannot hear them
      const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID)
      awarenessProtocol.removeAwarenessStates(this.awareness, others, this)
      if (this.closed) return
      this.setStatus(this.synced ? 'offline' : 'connecting')
      if (e.code === CLOSE_RELOAD || e.code === CLOSE_DENIED) {
        this.forget()
        this.closed = true
        this.onReload.forEach((h) => h())
        return
      }
      this.attempt++
      this.timer = window.setTimeout(() => this.connect(), Math.min(15000, 500 * 2 ** Math.min(this.attempt, 5)))
    }
  }

  /** drops the browser's copy: the server's document replaced it */
  private forget() {
    window.clearTimeout(this.saveTimer)
    this.cachedSV = null
    del(cacheKey(this.pageId)).catch(() => {})
  }

  destroy() {
    // the last keystrokes before leaving the page still reach the copy
    if (this.synced && !this.closed) { window.clearTimeout(this.saveTimer); this.store() }
    this.closed = true
    clearTimeout(this.timer)
    clearTimeout(this.offlineTimer)
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy')
    this.socket?.close()
    this.awareness.destroy()
    this.doc.destroy()
  }
}

/** The same name always gets the same colour, so a person's cursor and avatar match everywhere. */
export function colorFor(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360
  return `hsl(${h} 55% 38%)`
}
