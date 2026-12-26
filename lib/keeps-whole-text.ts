import { Editor } from '@tiptap/core'
import { articleEditorExtensions } from '@/components/articles/articleEditorExtensions'

/** Block markers of WordPress that say nothing the HTML does not. */
const PLAIN_BLOCKS = new Set(
  ['paragraph', 'heading', 'list', 'list-item', 'quote', 'separator'].flatMap(
    (block) => [`wp:${block}`, `/wp:${block}`]
  )
)

/** A text as a string to compare, without the differences no reader sees. */
function canonical(html: string): string {
  // Parsed apart from the page: nothing in it is loaded or run. Without the
  // <body>, a comment that comes first would end up outside it.
  const page = ['<body>', html].join('')
  const { body } = new DOMParser().parseFromString(page, 'text/html')
  const write = (node: Node, inPre: boolean): string => {
    if (node.nodeType === Node.COMMENT_NODE) {
      const text = (node.textContent ?? '').trim()
      return PLAIN_BLOCKS.has(text.split(/\s/, 1)[0]) ? '' : `<!--${text}-->`
    }
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
      return inPre ? text : text.replace(/[ \t\r\n]+/g, ' ')
    }
    if (!(node instanceof Element)) return ''
    const tag = node.tagName.toLowerCase()
    const inside = [...node.childNodes]
      .map((child) => write(child, inPre || tag === 'pre'))
      .join('')
    const attributes = [...node.attributes]
      .map(({ name, value }): [string, string] => [
        name,
        name === 'class'
          ? value.replace(/(^|\s)wp-block-\S+/g, '').trim()
          : value,
      ])
      .filter(
        ([name, value]) =>
          !(name === 'class' && value === '') &&
          !(tag === 'a' && (name === 'rel' || name === 'target'))
      )
      .map(([name, value]) => ` ${name}="${value}"`)
      .sort()
      .join('')
    // The editor wraps the text of a list item in a paragraph.
    if (tag === 'p' && !attributes && node.parentElement?.tagName === 'LI') {
      return inside
    }
    return `<${tag}${attributes}>${inside}</${tag}>`
  }
  return [...body.childNodes]
    .map((node) => write(node, false))
    .join('')
    .replace(/ *(<\/?(?:p|h\d|ul|ol|li|blockquote|hr|br|pre)\b[^>]*>) */g, '$1')
}

/** Whether two texts differ in nothing a reader sees. */
export function sameText(a: string, b: string): boolean {
  return a === b || canonical(a) === canonical(b)
}

let last: { html: string; kept: boolean } | undefined

/**
 * Whether the article editor gives a text back as it was. It drops what it
 * does not know, such as footnotes, captions and embedded content.
 */
export function keepsWholeText(html: string): boolean {
  if (last?.html !== html) {
    const editor = new Editor({
      extensions: articleEditorExtensions(),
      content: html,
    })
    const kept =
      html.trim() === '' || canonical(editor.getHTML()) === canonical(html)
    editor.destroy()
    last = { html, kept }
  }
  return last.kept
}
