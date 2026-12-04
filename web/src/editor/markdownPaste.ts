import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { blocks, esc, type InlineHooks } from '../lib/import/markdown'
import { resolveLink } from '../lib/linkSearch'
import { parseDice } from './dice'

// Text copied from a chat, an AI assistant, a Markdown file or another note app arrives as plain text full of # and **.
// When it reads like Markdown it is pasted as formatted text instead, through the same converter the importers use.

const BLOCK_SIGNS = /^\s{0,3}(#{1,6}\s|[-*+]\s+\S|\d{1,3}[.)]\s+\S|>\s?|```|~~~|\|.*\|\s*$|- \[[ xX]\]\s)/m
const INLINE_SIGNS = /\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\([^)\s]+\)|`[^`\n]+`|~~[^~\n]+~~|==[^=\n]+==|\[\[[^\]\n]+\]\]/

/** Whether plain text is worth reading as Markdown: a heading, a list, a quote, a fence or a table, or inline marks. */
export function looksLikeMarkdown(text: string): boolean {
  return BLOCK_SIGNS.test(text) || INLINE_SIGNS.test(text)
}

const hooks: InlineHooks = {
  wikilink(target, alias, anchor) {
    // [[2d6+3]] is a roll, as in the chat; anything else is a link to a page
    const dice = !anchor && !alias ? parseDice(target) : null
    if (dice) return `<span data-dice data-expr="${esc(dice.expr)}"${dice.label ? ` data-label="${esc(dice.label)}"` : ''}></span>`
    if (!target) return esc(alias ?? '')
    const r = resolveLink(target, anchor)
    const shown = alias ?? null
    return `<span data-wikilink name="${esc(r.name)}"${r.pageId ? ` pageid="${r.pageId}"` : ''}${r.anchor ? ` anchor="${r.anchor}"` : ''}${r.anchorText ? ` anchortext="${esc(r.anchorText)}"` : ''}${shown ? ` alias="${esc(shown)}"` : ''}>${esc(shown ?? r.name)}</span>`
  },
  embed(target) { return hooks.wikilink(target, null, null) },
  image(src, alt) { return /^https?:\/\//.test(src) ? `<img src="${esc(src)}" alt="${esc(alt)}">` : esc(alt) },
  link(href, textHtml) { return /^(https?:|mailto:)/i.test(href) ? `<a href="${esc(href)}">${textHtml}</a>` : textHtml },
}

/** Markdown to the editor's HTML. A single paragraph comes back without its <p>, so it joins the line it is pasted into. */
export function markdownToHtml(text: string): string {
  const html = blocks(text, hooks)
  const one = /^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>$/.exec(html.trim())
  return one ? one[1] : html
}

// HTML that only wraps plain text (a code editor's coloured lines) does not count as formatted
const FORMATTED_HTML = /<(p|h[1-6]|ul|ol|li|table|blockquote|strong|b|em|i|a)[\s>]/i

export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    const editor = this.editor
    return [new Plugin({
      key: new PluginKey('markdownPaste'),
      props: {
        handlePaste(view, event) {
          const data = event.clipboardData
          const text = data?.getData('text/plain') ?? ''
          if (!text || data?.files.length) return false
          const html = data?.getData('text/html') ?? ''
          if (html && FORMATTED_HTML.test(html)) return false
          if (view.state.selection.$from.parent.type.spec.code) return false
          if (!looksLikeMarkdown(text)) return false
          editor.commands.insertContent(markdownToHtml(text))
          return true
        },
      },
    })]
  },
})
