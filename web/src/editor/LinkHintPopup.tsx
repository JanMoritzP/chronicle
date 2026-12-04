import type { Editor } from '@tiptap/core'
import { Link2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { LINK_HINTS, linkMentions, type Mention } from './linkHints'

/** The offer under a page name that is not linked yet: link it here, or everywhere in the page. */
export function LinkHintPopup({ editor }: { editor: Editor | null }) {
  const [open, setOpen] = useState<Mention | null>(null)
  useEffect(() => {
    if (!editor) return
    const on = () => setOpen(LINK_HINTS.getState(editor.state)?.open ?? null)
    editor.on('transaction', on)
    return () => { editor.off('transaction', on) }
  }, [editor])
  if (!editor || !open || !editor.isEditable) return null
  let at: { left: number; bottom: number }
  try { at = editor.view.coordsAtPos(open.from) } catch { return null }
  const count = (LINK_HINTS.getState(editor.state)?.hits ?? []).filter((h) => h.pageId === open.pageId).length
  const close = () => editor.view.dispatch(editor.state.tr.setMeta(LINK_HINTS, { open: null }))
  return (
    <div className="menu link-hint-pop" role="dialog" aria-label={`Link ${open.title}`} style={{ left: at.left, top: at.bottom + 4 }} onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <button type="button" onClick={() => linkMentions(editor, open, false)}><Link2 size={14} /> Link to {open.title}</button>
      {count > 1 && <button type="button" onClick={() => linkMentions(editor, open, true)}><Link2 size={14} /> Link all {count} mentions</button>}
    </div>
  )
}
