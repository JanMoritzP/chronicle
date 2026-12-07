import { EditorContent, useEditor } from '@tiptap/react'
import { BookMarked, BookUp, Check, Clock, CloudSun, Link2, Copy, CopyPlus, Download, Globe, ImagePlus, LayoutTemplate, Lock, Maximize2, MoreHorizontal, MoveHorizontal, PanelRightOpen, Printer, Star, Trash2, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useFeature } from '../lib/useFeature'
import { MOODS, setPageMood, type Mood } from '../themes'
import { api, ApiError } from '../api'
import { buildExtensions } from '../editor/extensions'
import { embedPicker, imagePicker, worldPicker } from '../editor/slash'
import { EventDialog, PageWorldSection, PinDialog } from './PageWorld'
import { PageRelationsSection, RelationDialog } from './Relations'
import { ShareDialog } from './ShareDialog'
import { AccessDialog } from './AccessDialog'
import { canNow, folderRule, hasRule, ruleSummary, useCan, useIsGm } from '../lib/access'
import { liveBus } from '../lib/bus'
import { CollabProvider, colorFor, type CollabStatus } from '../lib/collab'
import { ago, backlinksOf } from '../lib/data'
import { autolinkDoc, buildMatcher } from '../lib/autolink'
import { useLibrary } from '../lib/library'
import { searchPages } from '../lib/linkSearch'
import { useStore } from '../store'
import { alertDialog, askText, confirmDialog } from '../lib/dialog'
import { importCharacter } from '../lib/importers'
import { coverBlock, infoboxNode, typeOf, zonesInText, type BoxZone } from '../lib/pageTypes'
import { PageCover, PageOutline, useArticleSize } from './PageArticle'
import type { Node as PMNode } from '@tiptap/pm/model'
import { TypeIcon, useTypes } from './TypeIcon'
import { TypeLayout, ZoneBlocks } from './TypeLayout'
import { InfoboxContext, type InfoboxHost } from '../editor/Infobox'
import type { SheetPatch } from './SheetView'
import { emptyCharacter, emptyPf2eCharacter, emptyPf2eCreature, pfDerived, patchSheetLocal, sheetOf, wholeSheetPatch, type Sheet } from '../lib/sheet'
import { CharacterBuilder } from './CharacterBuilder'
import { PhoneSheet } from './PhoneSheet'
import { useNarrow } from '../lib/useNarrow'
import { CharacterSheet, type PictureKey } from './CharacterSheet'
import { PushDialog, RulesPanel } from './Homebrew'
import { emptyRules, hasRules, isHomebrewKey } from '../lib/homebrew'
import { Pf2eCharacterSheet } from './Pf2eCharacterSheet'
import { Select } from './Select'
import { PlayedBy } from './PlayedBy'
import type { FullPage, PageVersion } from '../types'
import { ReadOnlyDoc } from '../editor/Embed'
import { BlockHandle } from '../editor/BlockHandle'
import { FindBar } from './FindBar'
import { LinkHintPopup } from '../editor/LinkHintPopup'
import { linkAllMentions } from '../editor/linkHints'
import { FormatBubble } from '../editor/FormatBubble'
import { PAGE_WIDTHS, setPageWidth, usePageWidth } from '../lib/pageWidth'
import { useDismiss } from '../lib/useDismiss'
import { useIsFavourite, usePrefs } from '../lib/prefs'
import { downloadMarkdown } from './PageMenu'

type SaveState = 'saved' | 'saving' | 'dirty' | 'error'

/** "side" or "side,top": the zones the editor's document shows as boxes. */
function boxesOf(doc: PMNode): string {
  const out = new Set<string>()
  doc.descendants((n) => {
    if (n.type.name === 'infobox') out.add(String(n.attrs.zone || 'side'))
    return !n.isTextblock
  })
  return [...out].sort().join(',')
}

/** Zen writing options, kept on this device. */
const readZenPref = (key: string) => { try { return localStorage.getItem(key) === 'on' } catch { return false } }
const setZenPref = (key: string, on: boolean, set: (v: boolean) => void) => { try { localStorage.setItem(key, on ? 'on' : 'off') } catch { /* private window */ } set(on) }

export function PageView({ id, anchor }: { id: string; anchor?: string }) {
  const [page, setPage] = useState<FullPage | null>(null)
  const [error, setError] = useState('')
  // bumped when the page was replaced behind our back (version restore, backup restore): load it again
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    let alive = true
    setPage(null)
    setError('')
    api.getPage(id, true).then((p) => alive && setPage(p)).catch((e) => alive && setError(e instanceof ApiError && e.status === 404 ? 'This page no longer exists.' : e.message))
    return () => { alive = false }
  }, [id, epoch])
  if (error) return <div className="view muted">{error}</div>
  if (!page) return <div className="view muted">Loading…</div>
  return <PageEditor key={`${id}:${epoch}`} page={page} anchor={anchor} onReload={() => setEpoch((e) => e + 1)} />
}

type PropsPatch = { data?: Record<string, any>; portrait?: string | null; type?: string | null; sheet?: Record<string, unknown>; players?: string[]; rules?: Record<string, any> | null; library?: string | null; mood?: Mood | null }
type Pending = { title?: string; tags?: string[]; propsPatch?: PropsPatch }

function PageEditor({ page, anchor, onReload }: { page: FullPage; anchor?: string; onReload: () => void }) {
  const user = useStore((s) => s.user)!
  const online = useStore((s) => s.online)
  const others = online.filter((o) => o.id !== user.id)
  /** the account reads only; it may still change a page given to it (the character it plays, or one a GM opened to it): its text and sheet */
  const accountReads = user.role === 'viewer'
  /** this page is for reading: a GM made it so, or it holds secrets kept from this person and came without them */
  const pageReads = page.level === 'view' || !!page.secretsHidden
  const meta = useStore((s) => s.data.pages.find((p) => p.id === page.id))
  /** a player made this page (their note or character): theirs to change, share and delete, though not to move or say who plays it */
  const own = accountReads && !!meta?.mine
  /** no controls for the page's place in the world (tags, type, menus) */
  const viewer = (accountReads && !own) || pageReads
  const gm = useIsGm()
  const [showAccess, setShowAccess] = useState(false)
  const zen = useStore((s) => s.zen)
  const links = useStore((s) => s.data.links)
  const allPages = useStore((s) => s.data.pages)
  const folders = useStore((s) => s.data.folders)
  const [title, setTitle] = useState(page.title)
  const [tags, setTags] = useState<string[]>(page.tags)
  const [tagDraft, setTagDraft] = useState('')
  const [save, setSave] = useState<SaveState>('saved')
  const [words, setWords] = useState(page.wordCount)
  const [showHistory, setShowHistory] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const menuBox = useRef<HTMLDivElement>(null)
  const favourite = useIsFavourite(page.id)
  const canPages = useCan('pages')
  const on = {
    favourites: useFeature('favourites'), export: useFeature('export'), copy: useFeature('copy'), templates: useFeature('templates'),
    share: useFeature('share'), characters: useFeature('characters'), relations: useFeature('relations'), maps: useFeature('maps'), timeline: useFeature('timeline'),
  }
  // an opened page is no longer "changed since your last visit"
  useEffect(() => { usePrefs.getState().read(page.id) }, [page.id])
  const closeMenu = useCallback(() => setShowMenu(false), [])
  useDismiss(menuBox, showMenu, closeMenu)
  const [showShare, setShowShare] = useState(false)
  const [pushing, setPushing] = useState(false)
  const pending = useRef<Pending>({})
  const [props, setProps] = useState<Record<string, any>>(page.props ?? {})
  const players: string[] = Array.isArray(props.players) ? props.players : []
  const readOnly = pageReads || (accountReads && !own && page.level !== 'edit' && !players.includes(user.id))
  const setPlayers = (next: string[]) => { setProps({ ...props, players: next }); schedule({ propsPatch: { players: next } }, 100) }
  const pageMood: Mood | null = MOODS.some((m) => m.id === props.mood) ? props.mood : null
  const setMood = (mood: Mood | null) => { setProps({ ...props, mood }); schedule({ propsPatch: { mood } }, 100) }
  // the page's own weather shows while it is open
  useEffect(() => { setPageMood(pageMood); return () => setPageMood(null) }, [pageMood])
  const types = useTypes()
  const pageType = typeOf(types, { type: props.type ?? null })
  const timer = useRef<number | undefined>(undefined)
  const fileInput = useRef<HTMLInputElement>(null)
  /** the placeholder the next uploaded picture fills, or null to put it in at the cursor */
  const fillAt = useRef<number | null>(null)
  const [embedFor, setEmbedFor] = useState<{ range: { from: number; to: number } } | null>(null)
  const [worldDialog, setWorldDialog] = useState<'pin' | 'event' | 'relation' | null>(null)
  const [worldVersion, setWorldVersion] = useState(0)
  // which zones of a special page sit in the text as boxes; kept as a string so unrelated edits do not redraw the layout
  const [boxKey, setBoxKey] = useState(() => [...zonesInText(page.content)].sort().join(','))
  const boxZones = useMemo(() => new Set(boxKey ? boxKey.split(',') as BoxZone[] : []), [boxKey])

  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const body = pending.current
    if (!Object.keys(body).length) return
    pending.current = {}
    setSave('saving')
    try {
      const r = await api.patchPage(page.id, body)
      const st = useStore.getState()
      // the text itself is saved by the server from the shared document; only the page's own fields go through here
      st.patchPageMeta(page.id, {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.tags ? { tags: body.tags } : {}),
        ...(body.propsPatch ? { type: r.type ?? null, portrait: r.portrait } : {}),
        updatedAt: r.updatedAt,
      })
      if (body.title !== undefined) st.refresh()
      setSave(Object.keys(pending.current).length ? 'dirty' : 'saved')
    } catch {
      pending.current = { ...body, ...pending.current }
      setSave('error')
      timer.current = window.setTimeout(flush, 5000)
    }
  }, [page.id])

  const schedule = useCallback((patch: Pending, delay = 700) => {
    const cur = pending.current
    pending.current = { ...cur, ...patch }
    // field changes pile up until the save goes out, so none is lost
    if (patch.propsPatch) {
      const data = cur.propsPatch?.data || patch.propsPatch.data ? { data: { ...cur.propsPatch?.data, ...patch.propsPatch.data } } : {}
      const sheet = cur.propsPatch?.sheet || patch.propsPatch.sheet ? { sheet: { ...cur.propsPatch?.sheet, ...patch.propsPatch.sheet } } : {}
      pending.current.propsPatch = { ...cur.propsPatch, ...patch.propsPatch, ...data, ...sheet }
    }
    setSave('dirty')
    clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, delay)
  }, [flush])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  // The text lives in a shared document that everyone editing this page is connected to. Until it has loaded the page
  // shows the last saved text, read-only, so nobody types into a document that is about to be replaced.
  const reloadRef = useRef(onReload)
  reloadRef.current = onReload
  const [provider, setProvider] = useState<CollabProvider | null>(null)
  const [live, setLive] = useState(false)
  const [conn, setConn] = useState<CollabStatus>('connecting')
  useEffect(() => {
    // someone a secret is kept from reads the page as it came, without joining the shared document (which holds the secret)
    if (page.secretsHidden) return
    const p = new CollabProvider(page.id)
    const offs = [
      p.subscribe(() => { setConn(p.status); if (p.synced) setLive(true) }),
      p.onReloadNotice(() => { api.invalidate(page.id); reloadRef.current() }),
      // the page was replaced (a version restored) while this browser wrote offline: what was written becomes a copy
      p.onConflictNotice(async (doc) => {
        api.invalidate(page.id)
        const copy = await useStore.getState().createPage({ title: `${page.title || 'Untitled'} (written offline)`, folderId: page.folderId, content: doc, open: false, imported: true }).catch(() => null)
        alertDialog(copy
          ? `This page was replaced while you were offline, so what you wrote offline is in a new page, "${copy.title}". Compare the two and copy over what you need.`
          : 'This page was replaced while you were offline, and what you wrote offline could not be saved as a copy.', 'Written offline')
        reloadRef.current()
      }),
    ]
    setProvider(p)
    return () => { offs.forEach((off) => off()); setProvider(null); setLive(false); p.destroy() }
  }, [page.id])

  const collab = live && provider ? { provider, user: { name: user.username, color: colorFor(user.username) } } : undefined
  const extensions = useMemo(() => buildExtensions({ collab, pageId: page.id }), [collab?.provider, page.id])
  const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length
  const editor = useEditor({
    extensions,
    content: collab ? undefined : page.content,
    editable: !readOnly && !!collab,
    onCreate: ({ editor }) => { setWords(countWords(editor.getText())); setBoxKey(boxesOf(editor.state.doc)) },
    onUpdate: ({ editor }) => { setWords(countWords(editor.getText())); setBoxKey(boxesOf(editor.state.doc)) },
  }, [page.id, collab?.provider])

  // images
  const upload = useCallback(async (file: File) => {
    const ws = useStore.getState().wsId!
    const fd = new FormData()
    fd.append('file', file)
    const r = await fetch(`/api/workspaces/${ws}/uploads`, { method: 'POST', body: fd })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) { alertDialog(data.error ?? 'Upload failed'); return null }
    return data.url as string
  }, [])
  useEffect(() => {
    imagePicker.pick = (ed, at) => {
      if (ed !== editor) return
      fillAt.current = at ?? null
      fileInput.current?.click()
    }
    embedPicker.pick = (ed, range) => { if (ed === editor) setEmbedFor({ range }) }
    // what a GM has not allowed (permissions.ts) says so instead of opening a dialog that can not save
    const allowed = (id: string, what: string) => canNow(id) || (alertDialog(`A GM has not allowed you to ${what} in this world.`, 'Not allowed'), false)
    worldPicker.pin = (ed) => { if (ed === editor && allowed('markers', 'place map markers')) setWorldDialog('pin') }
    worldPicker.event = (ed) => { if (ed === editor && allowed('events', 'add timeline events')) setWorldDialog('event') }
    worldPicker.relation = (ed) => { if (ed === editor && allowed('relations', 'add relations')) setWorldDialog('relation') }
    return () => { imagePicker.pick = null; embedPicker.pick = null; worldPicker.pin = null; worldPicker.event = null; worldPicker.relation = null }
  }, [editor])

  useEffect(() => {
    if (!editor || readOnly) return
    const dom = editor.view.dom
    /** Uploads the images and puts them in at `at` (a document position), or at the cursor. */
    const insertImages = async (files: File[], at?: number) => {
      const nodes = []
      for (const f of files) {
        const url = await upload(f)
        if (url) nodes.push({ type: 'image', attrs: { src: url, alt: f.name } })
      }
      if (!nodes.length || editor.isDestroyed) return
      const c = editor.chain().focus()
      ;(at != null ? c.insertContentAt(Math.min(at, editor.state.doc.content.size), nodes) : c.insertContent(nodes)).run()
    }
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((x) => x.type.startsWith('image/'))
      if (!files.length) return
      e.preventDefault()
      insertImages(files).catch((err) => alertDialog(err.message))
    }
    const onDrop = (e: DragEvent) => {
      const files = [...(e.dataTransfer?.files ?? [])].filter((x) => x.type.startsWith('image/'))
      if (!files.length) return
      e.preventDefault()
      // where the pictures were let go, not where the cursor happened to be
      const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos
      insertImages(files, at).catch((err) => alertDialog(err.message))
    }
    dom.addEventListener('paste', onPaste)
    dom.addEventListener('drop', onDrop)
    return () => { dom.removeEventListener('paste', onPaste); dom.removeEventListener('drop', onDrop) }
  }, [editor, readOnly, upload])

  // scroll to a section when opened through {{Page#Section}}, or to a todo marker when opened from the Todos tab
  useEffect(() => {
    if (!anchor || !editor) return
    const t = setTimeout(() => {
      const el = editor.view.dom.querySelector(`[data-id="${CSS.escape(anchor)}"]`)
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      if (el?.matches('[data-todo], [data-comment]')) {
        el.classList.add('flash')
        setTimeout(() => el.classList.remove('flash'), 2200)
      }
    }, 120)
    return () => clearTimeout(t)
  }, [anchor, editor])

  // someone else changed this page's title, tags or fields: show it unless we have our own change on its way
  useEffect(() => liveBus.on((c) => {
    if (c.pageId !== page.id) return
    api.getPage(page.id, true).then((p) => {
      const mine = pending.current
      if (mine.title === undefined && document.activeElement !== titleRef.current) setTitle(p.title)
      if (!mine.tags) setTags(p.tags)
      if (!mine.propsPatch) setProps(p.props ?? {})
    }).catch(() => {})
  }), [page.id])

  // focus empty new pages on the title
  const titleRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!page.title && !readOnly) titleRef.current?.focus() }, [page.id, page.title, readOnly])

  const backlinks = useMemo(() => backlinksOf(links, page.id), [links, page.id])
  const unlinked = useMemo(() => {
    const t = (meta?.title ?? title).trim().toLowerCase()
    if (t.length < 3) return []
    const linked = new Set(backlinks.map((b) => b.sourceId))
    return allPages.filter((p) => p.id !== page.id && !linked.has(p.id) && p.text.toLowerCase().includes(t))
  }, [allPages, backlinks, meta?.title, title, page.id])

  const addTag = (raw: string) => {
    const t = raw.trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-')
    if (!t || tags.includes(t)) return setTagDraft('')
    const next = [...tags, t]
    setTags(next)
    setTagDraft('')
    schedule({ tags: next }, 200)
  }
  const removeTag = (t: string) => {
    const next = tags.filter((x) => x !== t)
    setTags(next)
    schedule({ tags: next }, 200)
  }

  const typeData = useMemo(() => ({ ...(props.data ?? {}), portrait: props.portrait }), [props])
  const setTypeValue = (key: string, value: any) => {
    const next = { ...props }
    if (key === 'portrait') {
      if (value) next.portrait = value; else delete next.portrait
    } else {
      next.data = { ...(props.data ?? {}) }
      if (value == null || value === '') delete next.data[key]; else next.data[key] = value
      if (key === 'main') delete next.sheet
    }
    setProps(next)
    schedule({ propsPatch: key === 'portrait' ? { portrait: value || null } : { data: { [key]: value == null || value === '' ? null : value } } }, 500)
  }
  /** Edits the creature sheet. The first edit of an old stat block stores the whole converted sheet. */
  const setSheetFields = (patch: SheetPatch) => {
    const base = sheetOf(props)
    if (!base) return
    setProps({ ...props, sheet: patchSheetLocal(base, patch) })
    schedule({ propsPatch: { sheet: props.sheet ? patch : { ...wholeSheetPatch(base), ...patch } } }, 500)
  }
  const system = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.settings?.system ?? '5e')
  /** A first creature sheet: from the library, or empty. */
  const addCreatureSheet = (sheet: Sheet) => {
    setProps({ ...props, sheet })
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) } }, 200)
  }
  const addPf2eSheet = () => {
    const sheet = { ...emptyPf2eCreature(), name: title }
    setProps({ ...props, sheet })
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) } }, 200)
  }
  const addPf2eCharacter = () => {
    const base = { ...emptyPf2eCharacter(), name: title }
    const sheet = patchSheetLocal(base, pfDerived(base))
    setProps({ ...props, sheet })
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) } }, 200)
  }
  const addCharacterSheet = () => {
    const sheet = { ...emptyCharacter(system === '5e-2024' ? '5e-2024' : '5e'), name: title }
    setProps({ ...props, sheet })
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) } }, 200)
  }
  /** The rules a homebrew class, species or background gives the character builder. */
  const setRules = (rules: Record<string, any>) => {
    setProps({ ...props, rules })
    schedule({ propsPatch: { rules } }, 100)
  }
  const [building, setBuilding] = useState(false)
  // on a phone a character is played from the phone sheet; the full sheet (and its form) is a tap away
  const narrow = useNarrow('(max-width: 700px)')
  const [fullSheet, setFullSheet] = useState(false)
  const createBuilt = (sheet: Sheet) => {
    setBuilding(false)
    setProps({ ...props, sheet })
    if (!title.trim() && sheet.name) setTitle(sheet.name)
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) }, ...(!title.trim() && sheet.name ? { title: sheet.name } : {}) }, 100)
  }
  const importCharacterFile = async () => {
    const f = await new Promise<File | null>((resolve) => { const el = document.createElement('input'); el.type = 'file'; el.accept = '.json,application/json'; el.onchange = () => resolve(el.files?.[0] ?? null); el.oncancel = () => resolve(null); el.click() })
    if (!f) return
    let raw: unknown
    try { raw = JSON.parse(await f.text()) } catch { alertDialog('That file could not be read. A character is a JSON file.'); return }
    const r = importCharacter(raw, system === '5e-2024' ? '5e-2024' : '5e')
    if ('error' in r) { alertDialog(r.error); return }
    const sheet = { ...r.sheet, kind: 'character' as const, name: r.sheet.name || title }
    setProps({ ...props, sheet })
    schedule({ propsPatch: { sheet: wholeSheetPatch(sheet) } }, 200)
  }
  const pickImage = () => new Promise<string | null>((resolve) => {
    const el = document.createElement('input')
    el.type = 'file'
    el.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif'
    el.onchange = async () => { const f = el.files?.[0]; resolve(f ? await upload(f) : null) }
    el.oncancel = () => resolve(null)
    el.click()
  })
  const changeType = (id: string) => {
    const next = { ...props }
    if (id) next.type = id; else delete next.type
    setProps(next)
    const newTag = types.find((t) => t.id === id)?.tag
    let nextTags = tags
    if (pageType?.tag && pageType.tag !== newTag) nextTags = nextTags.filter((t) => t !== pageType.tag)
    if (newTag && !nextTags.includes(newTag)) nextTags = [...nextTags, newTag]
    if (nextTags !== tags) setTags(nextTags)
    schedule({ propsPatch: { type: id || null }, ...(nextTags !== tags ? { tags: nextTags } : {}) }, 100)
  }

  /** A person page that was given a character sheet before player characters had their own type: the sheet stays, the details box goes. */
  const makePlayerCharacter = () => {
    if (editor?.isEditable) {
      const boxes: { from: number; to: number }[] = []
      editor.state.doc.descendants((n, pos) => { if (n.type.name === 'infobox') boxes.push({ from: pos, to: pos + n.nodeSize }) })
      if (boxes.length) { const tr = editor.state.tr; for (const b of boxes.reverse()) tr.delete(b.from, b.to); editor.view.dispatch(tr) }
    }
    changeType('pc')
  }

  const nav = useStore.getState().navigate
  const width = usePageWidth()
  const nextWidth = PAGE_WIDTHS[(PAGE_WIDTHS.findIndex((w) => w.id === width) + 1) % PAGE_WIDTHS.length]
  const hasSide = !!pageType && pageType.layout.columns !== 'single' && pageType.layout.side.length > 0
  const blockProps = { data: typeData, readOnly, setValue: setTypeValue, pickImage, sheet: { value: sheetOf(props), set: setSheetFields, createPf2e: system === 'pf2e' ? addPf2eSheet : undefined, create: addCreatureSheet, name: title, ruleset: system === '5e-2024' ? '5e-2024' as const : '5e' as const } }
  const host: InfoboxHost | null = pageType ? {
    render: (zone) => {
      const blocks = pageType.layout[zone].filter((b) => b.type !== 'body')
      return blocks.length ? <ZoneBlocks blocks={blocks} zone={`box-${zone}`} {...blockProps} /> : null
    },
  } : null
  const moveToText = (zone: BoxZone) => {
    if (!editor || !pageType) return
    editor.chain().focus().insertContentAt(0, infoboxNode(pageType.layout, zone)).run()
  }
  const surface = (
    <InfoboxContext.Provider value={host}>
      <div className="editor-surface">
        <BlockHandle editor={editor} pageId={page.id} title={title} />
        <LinkHintPopup editor={editor} />
        <EditorContent editor={editor} />
        {!readOnly && <FormatBubble editor={editor} />}
      </div>
    </InfoboxContext.Provider>
  )
  const worldName = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.name)
  const folderPath = useMemo(() => {
    const out: string[] = []
    const seen = new Set<string>()
    for (let f = folders.find((x) => x.id === meta?.folderId); f && !seen.has(f.id); f = folders.find((x) => x.id === f!.parentId)) { seen.add(f.id); out.unshift(f.name) }
    return out
  }, [folders, meta?.folderId])
  const articleRef = useRef<HTMLDivElement>(null)
  const size = useArticleSize(articleRef)
  const [finding, setFinding] = useState(false)
  const [typewriter, setTypewriter] = useState(() => readZenPref('zen-typewriter'))
  const [focusMode, setFocusMode] = useState(() => readZenPref('zen-focus'))
  // typewriter scrolling: in zen mode the line being written stays in the middle of the screen
  useEffect(() => {
    if (!editor || !zen || !typewriter) return
    const centre = () => {
      if (!editor.isFocused) return
      let at: { top: number }
      try { at = editor.view.coordsAtPos(editor.state.selection.head) } catch { return }
      let box: HTMLElement | null = editor.view.dom.parentElement
      while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement
      const r = box ? box.getBoundingClientRect() : { top: 0, height: window.innerHeight }
      const by = at.top - (r.top + r.height / 2)
      if (Math.abs(by) > 4) (box ?? window).scrollBy({ top: by, behavior: 'smooth' })
    }
    editor.on('selectionUpdate', centre)
    editor.on('update', centre)
    return () => { editor.off('selectionUpdate', centre); editor.off('update', centre) }
  }, [editor, zen, typewriter])
  // Ctrl+F (App.tsx) finds in the page that has the focus, or in the first page shown
  useEffect(() => {
    const on = () => {
      const focused = document.activeElement?.closest('.article')
      if ((focused ?? document.querySelector('.article')) === articleRef.current) setFinding(true)
    }
    window.addEventListener('chronicle-find', on)
    return () => window.removeEventListener('chronicle-find', on)
  }, [])
  const isCharacter = sheetOf(props)?.kind === 'character' || pageType?.id === 'pc'
  // the picture across the top: a layout's banner when its top zone is just that, otherwise a cover any page can have
  const typeCover = pageType && !boxZones.has('top') ? coverBlock(pageType.layout) : null
  const cover = isCharacter || (pageType && !typeCover && pageType.layout.top.length > 0) ? null
    : typeCover ? { key: typeCover.key, label: (typeCover.label ?? 'banner').toLowerCase() } : { key: 'cover', label: 'cover' }
  const coverUrl = cover ? (cover.key === 'portrait' ? props.portrait : props.data?.[cover.key]) : null
  const showCover = !zen && !!cover && typeof coverUrl === 'string' && !!coverUrl
  const addCover = !zen && !!cover && !showCover && !readOnly
  const state = readOnly ? (conn === 'offline' ? 'offline' : 'readonly') : conn === 'offline' || save === 'error' ? 'offline' : !live ? 'connecting' : save

  return (
    <div ref={articleRef} className={`article${zen ? ' zen' : ''}${zen && focusMode ? ' zen-focus' : ''}`} data-size={size}>
      {!zen && (
        <div className="toolbar page-toolbar">
          <nav className="crumbs grow" aria-label="Where this page is">
            {worldName && <span className="crumb">{worldName}</span>}
            {folderPath.map((f, i) => <span key={i} className="crumb">{f}</span>)}
            <span className="crumb here">{title || 'Untitled'}</span>
          </nav>
          {others.length > 0 && (
            <span className="presence" title={`Also here: ${others.map((o) => o.username).join(', ')}`}>
              {others.slice(0, 4).map((o) => <span key={o.id} className="avatar" style={{ background: colorFor(o.username) }}>{o.username.slice(0, 1).toUpperCase()}</span>)}
              {others.length > 4 && <span className="avatar more">+{others.length - 4}</span>}
            </span>
          )}
          {(gm || own) && (
            <button className={`icon-btn${hasRule(meta?.access) ? ' on' : ''}`} aria-label="Who can see this page"
              title={`Who can see this page: ${hasRule(meta?.access) ? ruleSummary(meta?.access, [], own) : folderRule(folders, meta?.folderId ?? null).from ? 'follows its folder' : 'everyone by their role'}`}
              onClick={() => setShowAccess(true)}>{hasRule(meta?.access) ? <Lock size={16} /> : <Users size={16} />}</button>
          )}
          <span className="save-state" data-state={state}>{readOnly ? (conn === 'offline' ? 'Offline' : 'Read-only') : conn === 'offline' ? 'Offline, changes sync later' : !live ? 'Connecting…' : save === 'saved' ? 'Saved' : save === 'saving' ? 'Saving…' : save === 'error' ? 'Offline, retrying…' : 'Unsaved'}</span>
          <button className="icon-btn" aria-label="Page width" title={`Page width: ${PAGE_WIDTHS.find((w) => w.id === width)?.label}. Click for ${nextWidth.label.toLowerCase()}.`} onClick={() => setPageWidth(nextWidth.id)}><MoveHorizontal size={16} /></button>
          <button className="icon-btn" title="Zen mode (Alt+Z)" onClick={() => useStore.getState().setUi({ zen: true })}><Maximize2 size={16} /></button>
          {on.favourites && <button className={`icon-btn ${favourite ? 'on' : ''}`} title={favourite ? 'Remove from favourites' : 'Add to favourites (top of the sidebar)'} aria-label={favourite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={favourite}
            onClick={() => usePrefs.getState().toggleFavourite(page.id).catch((e) => alertDialog(e.message))}><Star size={16} fill={favourite ? 'currentColor' : 'none'} /></button>}
          <button className="icon-btn" title="Open in split view" onClick={() => nav({ type: 'page', id: page.id }, { split: true })}><PanelRightOpen size={16} /></button>
          <button className="icon-btn" title="Version history" onClick={() => setShowHistory(true)}><Clock size={16} /></button>
          <button className="icon-btn" title="Print or save as PDF (Ctrl+P)" aria-label="Print" onClick={() => window.print()}><Printer size={16} /></button>
          {!viewer && (
            <div style={{ position: 'relative' }} ref={menuBox}>
            <button className="icon-btn" title="More actions" aria-haspopup="menu" aria-expanded={showMenu} onClick={() => setShowMenu(!showMenu)}><MoreHorizontal size={16} /></button>
              {showMenu && (
                <div className="menu" role="menu" aria-label="More actions" style={{ position: 'absolute', right: 0, top: 30 }}>
                  {own ? <>
                    <button onClick={() => { setShowMenu(false); setShowAccess(true) }}><Lock size={15} /> Who can see this…</button>
                    <button onClick={async () => { await flush(); await useStore.getState().deletePage(page.id) }}><Trash2 size={15} /> Move to trash</button>
                  </> : <>
                  {canPages && <button onClick={async () => { setShowMenu(false); await flush(); useStore.getState().duplicatePage(page.id).catch((e) => alertDialog(e.message)) }}><CopyPlus size={15} /> Duplicate</button>}
                  {on.export && <button onClick={async () => { setShowMenu(false); await flush(); downloadMarkdown(page.id) }}><Download size={15} /> Export as Markdown</button>}
                  {on.copy && <button onClick={async () => { setShowMenu(false); await flush(); useStore.getState().setUi({ copyPages: [page.id] }) }}><Copy size={15} /> Copy to another world…</button>}
                  {on.templates && <button onClick={async () => {
                    setShowMenu(false)
                    const name = (await askText('Save as template', { label: 'Template name (you will type /name to use it)', initial: title || '', okLabel: 'Save' }))?.trim()
                    if (!name || !editor) return
                    try {
                      const t = await api.createTemplate(useStore.getState().wsId!, { name, content: editor.getJSON() })
                      useStore.getState().upsertTemplate(t)
                      alertDialog(`Type /${t.slug} in any page to insert it.`, 'Template saved')
                    } catch (e: any) { alertDialog(e.message) }
                  }}><LayoutTemplate size={15} /> Save as template…</button>}
                  <button title="Turns the names of spells, conditions, abilities and other library entries in the text into links" onClick={async () => {
                    setShowMenu(false)
                    if (!editor) return
                    const lib = useLibrary.getState()
                    if (!lib.loaded) await lib.load().catch(() => {})
                    const index = useLibrary.getState().index
                    if (!index) { alertDialog('The library is empty. The owner can download it from the Library view.'); return }
                    const { doc, count } = autolinkDoc(editor.getJSON(), buildMatcher(index), { key: meta?.library ?? undefined, name: title })
                    if (!count) { alertDialog('No names of library entries were found that are not linked yet.', 'Nothing to link'); return }
                    editor.chain().setContent(doc, { emitUpdate: true }).run()
                    alertDialog(`${count === 1 ? '1 name is' : `${count} names are`} now linked to the library.`, 'Links added')
                  }}><BookMarked size={15} /> Link library terms</button>
                  <button title="Turns the names of other pages written in the text (underlined with dots) into links" onClick={() => {
                    setShowMenu(false)
                    if (!editor) return
                    const n = linkAllMentions(editor)
                    alertDialog(n ? `${n === 1 ? '1 page name is' : `${n} page names are`} now linked.` : 'Every page name in the text is linked already.', n ? 'Links added' : 'Nothing to link')
                  }}><Link2 size={15} /> Link page names</button>
                  <button title="Copies the page into one of your libraries, so every world on this server can add it" onClick={async () => { setShowMenu(false); await flush(); setPushing(true) }}><BookUp size={15} /> {isHomebrewKey(meta?.library) ? 'Update in the library…' : 'Put in a library…'}</button>
                  {on.share && <button onClick={() => { setShowMenu(false); setShowShare(true) }}><Globe size={15} /> Share publicly…</button>}
                  {gm && <>
                    <div className="menu-label">Mood of this page</div>
                    {[null, ...MOODS.map((m) => m.id)].map((m) => (
                      <button key={m ?? 'none'} aria-pressed={pageMood === m} onClick={() => { setShowMenu(false); setMood(m) }}>
                        <CloudSun size={15} /> {m ? MOODS.find((x) => x.id === m)!.name : "The world's mood"}{pageMood === m && <Check size={14} style={{ marginLeft: 'auto' }} />}
                      </button>
                    ))}
                  </>}
                  <button onClick={async () => { await flush(); await useStore.getState().deletePage(page.id) }}><Trash2 size={15} /> Move to trash</button>
                  </>}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {finding && editor && <FindBar key={page.id} editor={editor} canReplace={!readOnly} onClose={() => setFinding(false)} />}
      {zen && (
        <div className="zen-bar">
          <button className="btn sm" onClick={() => useStore.getState().setUi({ searchOpen: true })}>Search</button>
          <button className="btn sm" onClick={() => useStore.getState().createPage()}>New page</button>
          <button className={`btn sm${typewriter ? ' on' : ''}`} aria-pressed={typewriter} title="Keep the line being written in the middle of the screen" onClick={() => setZenPref('zen-typewriter', !typewriter, setTypewriter)}>Typewriter</button>
          <button className={`btn sm${focusMode ? ' on' : ''}`} aria-pressed={focusMode} title="Fade every paragraph but the one being written" onClick={() => setZenPref('zen-focus', !focusMode, setFocusMode)}>Focus</button>
          <button className="btn sm" onClick={() => useStore.getState().setUi({ zen: false })}>Exit (Esc)</button>
        </div>
      )}
      {showCover && <PageCover url={coverUrl as string} label={cover!.label} readOnly={readOnly} set={(v) => setTypeValue(cover!.key, v)} pick={pickImage} />}
      <div className={zen ? 'page' : `page width-${width}${hasSide ? ' has-side' : ''}${showCover ? ' has-cover' : ''}`}>
        {!zen && size !== 's' && size !== 'm' && size !== 'l' && <div className="page-rail page-rail-left"><PageOutline editor={editor} /></div>}
        <div className="page-main">
        <header className="page-head">
          <div className="page-eyebrow">
            {(pageType || !viewer) && (
              <span className="type-pick" title="Page type">
                <TypeIcon name={pageType?.icon ?? 'file-text'} size={14} />
                {viewer ? <span>{pageType?.name}</span> : (
                  <Select value={pageType?.id ?? ''} onChange={changeType}>
                    <option value="">Plain page</option>
                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select>
                )}
              </span>
            )}
            {addCover && (
              <button className="btn ghost sm page-add-cover" onClick={async () => { const u = await pickImage(); if (u) setTypeValue(cover!.key, u) }}>
                <ImagePlus size={14} /> Add {cover!.label}
              </button>
            )}
          </div>
          <input
            ref={titleRef}
            className="page-title"
            aria-label="Page title"
            value={title}
            placeholder="Untitled"
            readOnly={readOnly}
            onChange={(e) => { setTitle(e.target.value); schedule({ title: e.target.value }, 600) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start') } }}
          />
        <div className="meta-row">
          {tags.map((t) => (
            <span key={t} className="chip">
              <a style={{ color: 'inherit', textDecoration: 'none', cursor: 'pointer' }} onClick={() => nav({ type: 'tag', tag: t })}>#{t}</a>
              {!viewer && <button onClick={() => removeTag(t)} style={{ opacity: .6 }}>×</button>}
            </span>
          ))}
          {!viewer && (
            <input
              className="tag-input" aria-label="Add tags" placeholder="+ tag (nested: npc/villain)" value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagDraft) }
                if (e.key === 'Backspace' && !tagDraft && tags.length) removeTag(tags[tags.length - 1])
              }}
              onBlur={() => tagDraft && addTag(tagDraft)}
            />
          )}
        </div>
        </header>
        {(pageType?.id === 'pc' || sheetOf(props)?.kind === 'character' || players.length > 0) && !zen && <PlayedBy players={players} readOnly={viewer || own} onChange={setPlayers} />}
        {pageType?.id === 'person' && sheetOf(props)?.kind === 'character' && !viewer && !zen && (
          <p className="cs-convert muted">This person has a character sheet. Player characters now have their own special page, without the details box.
            <button className="btn sm" onClick={makePlayerCharacter}>Make it a player character</button></p>
        )}
        {viewer && !readOnly && <p className="player-note muted">{players.includes(user.id) ? 'You play this character: you can change its text and sheet.' : 'A GM opened this page to you: you can change its text and sheet.'}</p>}
        {page.found && <p className="player-note muted">Found at the table{page.found.session != null ? ` in session ${page.found.session}` : ''}, {new Date(page.found.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
        {page.secretsHidden && <p className="player-note muted">Parts of this page are for the GM. You read it without them, so it can not be changed here.</p>}
        {sheetOf(props)?.kind === 'character' ? (
          sheetOf(props)!.pf2e?.char
            ? <Pf2eCharacterSheet sheet={sheetOf(props)!} set={readOnly ? undefined : setSheetFields} />
            : narrow && !fullSheet && !zen && (sheetOf(props)!.classes ?? []).some((c) => c.name.trim())
            ? <PhoneSheet sheet={sheetOf(props)!} name={title || page.title || 'Character'} portrait={typeof props.portrait === 'string' ? props.portrait : undefined}
                set={readOnly ? undefined : setSheetFields} onFullSheet={() => setFullSheet(true)} />
            : <>{narrow && <button className="btn sm ps-back" onClick={() => setFullSheet(false)}>Phone sheet</button>}<CharacterSheet sheet={sheetOf(props)!} set={readOnly ? undefined : setSheetFields} pictures={{
              banner: typeof props.data?.banner === 'string' ? props.data.banner : undefined,
              portrait: typeof props.portrait === 'string' ? props.portrait : undefined,
              token: typeof props.data?.token === 'string' ? props.data.token : undefined,
              symbol: typeof props.data?.symbol === 'string' ? props.data.symbol : undefined,
              ...(readOnly ? {} : { set: (k: PictureKey, url: string | null) => setTypeValue(k, url), pick: pickImage }),
            }} /></>
        ) : pageType?.id === 'pc' && !readOnly && !zen && on.characters ? (
          <div className="cs-start">
            <div>
              <b>No character sheet yet</b>
              <span className="muted">{system === 'pf2e' ? 'Add a Pathfinder sheet and fill it in.' : 'Build one step by step with the rules, start from a blank sheet, or bring one from another tool.'}</span>
            </div>
            <div className="cs-start-actions">
              {system !== 'pf2e' && <button className="btn primary" onClick={() => setBuilding(true)}>Build a character</button>}
              <button className="btn sm" onClick={system === 'pf2e' ? addPf2eCharacter : addCharacterSheet}>Add a character sheet</button>
              {system !== 'pf2e' && <button className="btn sm" title="From a Chronicle, Foundry, D&D Beyond or Roll20 file" onClick={importCharacterFile}>Import a character</button>}
            </div>
          </div>
        ) : null}
        {pageType && hasRules(pageType.id) && (props.rules || !readOnly) && !zen && (props.rules
          ? <RulesPanel category={pageType.id} rules={props.rules} readOnly={readOnly} ruleset={system === '5e-2024' ? '5e-2024' : '5e'} onSave={setRules} />
          : <div className="cs-start"><div><b>Not in the character builder yet</b><span className="muted">Give this {pageType.name.toLowerCase()} the numbers the builder needs, and it can be chosen there.</span></div><button className="btn sm" onClick={() => setRules(emptyRules(pageType.id as 'class'))}>Add rules for the builder</button></div>)}
        {pageType ? (
          <TypeLayout layout={pageType.layout} {...blockProps} inText={boxZones} onMoveToText={editor?.isEditable ? moveToText : undefined}
            coverTop={!!typeCover} body={surface} />
        ) : (
          <div className="editor">{surface}</div>
        )}
        </div>

        {!zen && (
          <section className="page-rail page-rail-right" aria-label="About this page">
            <div className="section page-facts">
              <h3>About this page</h3>
              <dl>
                <dt>Words</dt><dd>{words.toLocaleString('en')}</dd>
                {meta && <><dt>Edited</dt><dd title={new Date(meta.updatedAt).toLocaleString()}>{ago(meta.updatedAt)}</dd></>}
                <dt>Folder</dt><dd className="ellipsis">{folderPath.length ? folderPath.join(' / ') : <span className="muted">None</span>}</dd>
                {pageType && <><dt>Type</dt><dd>{pageType.name}</dd></>}
              </dl>
            </div>
            {(on.maps || on.timeline) && <PageWorldSection pageId={page.id} readOnly={viewer || own} version={worldVersion} />}
            {on.relations && <PageRelationsSection pageId={page.id} readOnly={viewer || own} version={worldVersion} />}
            <div className="section">
              <h3>Linked from{backlinks.length > 0 && <span className="count">{backlinks.length}</span>}</h3>
              {backlinks.length ? backlinks.map((b) => {
                const src = allPages.find((p) => p.id === b.sourceId)
                return src && (
                  <a key={b.sourceId} className="backlink" data-page-id={src.id} onClick={() => nav({ type: 'page', id: src.id })}>
                    {src.icon && <span className="backlink-icon">{src.icon}</span>}<span className="ellipsis">{src.title || 'Untitled'}</span>
                  </a>
                )
              }) : <p className="rail-empty">No page links here yet. Type {'{{'}{title || 'its name'}{'}}'} in another page to link it.</p>}
            </div>
            {unlinked.length > 0 && (
              <div className="section">
                <h3>Unlinked mentions<span className="count">{unlinked.length}</span></h3>
                {unlinked.slice(0, 8).map((p) => (
                  <a key={p.id} className="backlink" data-page-id={p.id} onClick={() => nav({ type: 'page', id: p.id })}><span className="ellipsis">{p.title || 'Untitled'}</span></a>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
      {zen && <div className="zen-count">{words} words</div>}

      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f || !editor) return
          const at = fillAt.current
          fillAt.current = null
          const url = await upload(f)
          if (!url || editor.isDestroyed) return
          // someone may have moved the placeholder while the picture uploaded: fill it only if it is still there and empty
          const slot = at != null ? editor.state.doc.nodeAt(at) : null
          if (at != null && slot?.type.name === 'image' && !slot.attrs.src) editor.chain().command(({ tr }) => { tr.setNodeMarkup(at, undefined, { ...slot.attrs, src: url, alt: slot.attrs.alt || f.name }); return true }).run()
          else editor.chain().focus().insertContent({ type: 'image', attrs: { src: url, alt: f.name } }).run()
        }} />

      {worldDialog === 'pin' && <PinDialog pageId={page.id} onClose={() => setWorldDialog(null)} />}
      {worldDialog === 'event' && <EventDialog pageId={page.id} pageTitle={title} onClose={() => setWorldDialog(null)} onSaved={() => setWorldVersion((v) => v + 1)} />}
      {worldDialog === 'relation' && <RelationDialog pageId={page.id} pageTitle={title} onClose={() => setWorldDialog(null)} onSaved={() => setWorldVersion((v) => v + 1)} />}
      {embedFor && editor && <EmbedPicker onClose={() => setEmbedFor(null)} onPick={(p, anchorId) => {
        editor.chain().focus().deleteRange(embedFor.range).insertContent({ type: 'embed', attrs: { pageId: p.id, name: p.title, anchor: anchorId } }).run()
        setEmbedFor(null)
      }} />}
      {showShare && <ShareDialog pageId={page.id} title={title} onClose={() => setShowShare(false)} />}
      {showAccess && <AccessDialog kind="page" id={page.id} onClose={() => setShowAccess(false)} />}
      {pushing && <PushDialog pageId={page.id} onClose={() => setPushing(false)} />}
      {building && <CharacterBuilder ruleset={system === '5e-2024' ? '5e-2024' : '5e'} name={title} onCreate={createBuilt} onClose={() => setBuilding(false)} />}
      {showHistory && <History pageId={page.id} readOnly={viewer || own} onClose={() => setShowHistory(false)}
        onRestore={async (vid) => {
          await flush()
          const r = await api.restoreVersion(vid, page.id)
          useStore.getState().patchPageMeta(page.id, {
            title: r.title, icon: r.icon, aliases: r.aliases, tags: r.tags, outline: r.outline, text: r.text,
            wordCount: r.wordCount, hasStats: r.hasStats, portrait: r.portrait, updatedAt: r.updatedAt, todos: r.todos, type: r.type,
          })
          useStore.getState().setLinksFor(page.id, r.links)
          setShowHistory(false)
          onReload()
        }} />}
    </div>
  )
}

function EmbedPicker({ onClose, onPick }: { onClose: () => void; onPick: (p: { id: string; title: string }, anchor: string | null) => void }) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const [chosen, setChosen] = useState<{ id: string; title: string; outline: { id: string; text: string; level: number }[] } | null>(null)
  const hits = useMemo(() => searchPages(q, 10), [q])
  const rows = chosen
    ? [{ key: 'whole', label: 'Whole page', run: () => onPick(chosen, null) },
       ...chosen.outline.map((h) => ({ key: h.id, label: `${'  '.repeat(h.level - 1)}${h.text}`, run: () => onPick(chosen, h.id) }))]
    : hits.map((h) => ({ key: h.page.id, label: h.page.title || 'Untitled', run: () => (h.page.outline.length ? setChosen(h.page) : onPick(h.page, null)) }))
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="dialog" onMouseDown={(e) => e.stopPropagation()}>
        <input className="big" autoFocus aria-label={chosen ? `Embed from ${chosen.title}: whole page or a section` : 'Embed which page?'} placeholder={chosen ? `Embed from "${chosen.title}": whole page or a section` : 'Embed which page?'} value={chosen ? '' : q} readOnly={!!chosen}
          onChange={(e) => { setQ(e.target.value); setIdx(0) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose()
            if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(rows.length - 1, i + 1)) }
            if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)) }
            if (e.key === 'Enter') rows[idx]?.run()
          }} />
        <div className="results" aria-live="polite">
          {rows.map((r, i) => <div key={r.key} className={`result ${i === idx ? 'sel' : ''}`} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={r.run} style={{ whiteSpace: 'pre' }}>{r.label}</div>)}
        </div>
      </div>
    </div>
  )
}

function History({ pageId, readOnly, onClose, onRestore }: { pageId: string; readOnly: boolean; onClose: () => void; onRestore: (versionId: string) => Promise<void> }) {
  const [versions, setVersions] = useState<PageVersion[]>([])
  const [sel, setSel] = useState<{ id: string; content: any; title: string; meta: { icon: string | null; aliases: string[]; tags: string[] } | null; createdAt: number } | null>(null)
  useEffect(() => { api.versions(pageId).then(setVersions).catch((e) => alertDialog(e.message)) }, [pageId])
  const restore = async () => {
    if (!sel) return
    const when = new Date(sel.createdAt).toLocaleString()
    if (!await confirmDialog(`Restore the page as it was on ${when}? The page as it is now stays in the history, so you can go back.`, { title: 'Restore this version', okLabel: 'Restore' })) return
    onRestore(sel.id).catch((e) => alertDialog(e.message))
  }
  return (
    <div className="overlay" onMouseDown={onClose} role="dialog" aria-modal="true" aria-label="Version history">
      <div className="dialog" style={{ width: 860 }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="row" style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <b className="grow">Version history</b>
          <button className="btn sm" onClick={onClose} aria-label="Close">Close</button>
        </div>
        <div className="row" style={{ alignItems: 'stretch', minHeight: 0, flex: 1 }}>
          <div className="results" style={{ width: 230, borderRight: '1px solid var(--border)', flex: 'none' }} role="listbox" aria-label="Versions">
            {!versions.length && <div className="muted" style={{ padding: 10 }}>No versions yet. Every edit to this page is recorded here, with who made it.</div>}
            {versions.map((v) => (
              <div key={v.id} className={`result ${sel?.id === v.id ? 'sel' : ''}`} role="option" aria-selected={sel?.id === v.id} tabIndex={0}
                onClick={() => api.version(v.id).then((d) => setSel({ id: v.id, createdAt: v.createdAt, ...d })).catch((e) => alertDialog(e.message))}>
                <div>
                  <div>{new Date(v.createdAt).toLocaleString()}</div>
                  <div className="sub">{v.authorName ?? 'Earlier version'} · {v.wordCount} words</div>
                  {v.reason === 'restore' && v.restoredFrom && <div className="sub">Restored the version from {new Date(v.restoredFrom).toLocaleString()}</div>}
                </div>
              </div>
            ))}
          </div>
          <div className="grow" style={{ overflow: 'auto', padding: 16 }} role="region" aria-label="Version preview">
            {sel ? (
              <>
                {!readOnly && <button className="btn primary sm" style={{ marginBottom: 10 }} onClick={restore}>Restore this version</button>}
                <h2 style={{ marginTop: 0 }}>{sel.title}</h2>
                {sel.meta && (sel.meta.tags.length > 0 || sel.meta.aliases.length > 0) && (
                  <div className="muted" style={{ marginBottom: 8 }}>
                    {sel.meta.tags.length > 0 && <div>Tags: {sel.meta.tags.map((t) => `#${t}`).join(', ')}</div>}
                    {sel.meta.aliases.length > 0 && <div>Also known as: {sel.meta.aliases.join(', ')}</div>}
                  </div>
                )}
                <div className="editor"><ReadOnlyDoc doc={sel.content} /></div>
              </>
            ) : <span className="muted">Select a version to preview it.</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
