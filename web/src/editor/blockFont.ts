import { Extension } from '@tiptap/core'
import { fontOf } from '../fonts'

/** Blocks that can carry a font of their own: a letter in a handwriting font, a secret in a gothic one. Inner blocks inherit it. */
export const FONT_BLOCKS = ['paragraph', 'heading', 'blockquote', 'callout', 'fold', 'aside', 'bulletList', 'orderedList', 'taskList', 'columns']

/** The `font` attribute (an id from fonts.ts) on the blocks above; it is drawn as an inline font-family. */
export const BlockFont = Extension.create({
  name: 'blockFont',
  addGlobalAttributes() {
    return [{
      types: FONT_BLOCKS,
      attributes: {
        font: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-font'),
          renderHTML: (attrs) => {
            const f = fontOf(attrs.font)
            return f ? { 'data-font': f.id, style: `font-family: ${f.stack}` } : {}
          },
        },
      },
    }]
  },
})

/** The style a node view puts on its content for the block's own font. */
export const fontStyle = (id: unknown) => {
  const f = typeof id === 'string' ? fontOf(id) : undefined
  return f ? { fontFamily: f.stack } : undefined
}
