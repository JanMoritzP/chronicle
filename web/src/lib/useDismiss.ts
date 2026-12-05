import { useEffect, type RefObject } from 'react'

/**
 * Closes a menu or popup on a mouse press outside it (and outside `also`, such as the button that opens it) or on Escape.
 * Menus that closed when the mouse left them were lost by a slightly diagonal move.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void, also?: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const t = e.target as Node
      if (ref.current?.contains(t) || also?.current?.contains(t)) return
      // a Select's list is drawn at the end of the page, outside the menu
      if ((t as HTMLElement).closest?.('.select-list')) return
      close()
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true) }
  }, [open, close, ref, also])
}
