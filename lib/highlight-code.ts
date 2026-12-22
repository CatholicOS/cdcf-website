import hljs from 'highlight.js/lib/common'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import nginx from 'highlight.js/lib/languages/nginx'
import { type DefaultTreeAdapterTypes, html, parseFragment } from 'parse5'

// The common bundle has neither; GUESSES and `language-x` classes need them.
hljs.registerLanguage('nginx', nginx)
hljs.registerLanguage('dockerfile', dockerfile)

/**
 * Languages a block without a name may be guessed as. Python, PHP and CSS
 * are left out: highlight.js took shell commands and SSH configuration for
 * Python, and nginx configuration for CSS. A block naming one of them
 * (`class="language-python"`) is still coloured.
 */
const GUESSES = [
  'bash',
  'ini',
  'yaml',
  'json',
  'javascript',
  'typescript',
  'xml',
  'sql',
  'nginx',
  'diff',
  'dockerfile',
]

/** Below this, a guess is too unsure to colour: the block stays plain. */
const MIN_RELEVANCE = 5

type Element = DefaultTreeAdapterTypes.Element
type ChildNode = DefaultTreeAdapterTypes.ChildNode

const isElement = (node: ChildNode): node is Element => 'tagName' in node
const isText = (node: ChildNode): node is DefaultTreeAdapterTypes.TextNode =>
  node.nodeName === '#text'

/** ASCII whitespace, which separates the tokens of a class attribute. */
const CLASS_SEPARATOR = /[\t\n\f\r ]+/

function classTokens(el: Element): string[] {
  const value = el.attrs.find((a) => a.name === 'class')?.value ?? ''
  return value.split(CLASS_SEPARATOR).filter(Boolean)
}

function namedLanguage(code: Element): string | null {
  const cls = classTokens(code).join(' ')
  const name = /(?:^|\s)lang(?:uage)?-([\w+#-]+)/i.exec(cls)?.[1]
  return name && hljs.getLanguage(name) ? name.toLowerCase() : null
}

/** A value escaped for a double-quoted attribute. */
const escapeAttribute = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/**
 * The opening tag of the code element, its attributes as parsed with the
 * highlighting classes merged into its class tokens.
 */
function openingTag(code: Element, language: string): string {
  const kept = classTokens(code)
  const added = ['hljs', `language-${language}`].filter(
    (c) => !kept.includes(c)
  )
  const classes = kept.concat(added).join(' ')
  const attrs = code.attrs.map((a) =>
    a.name === 'class' ? { name: a.name, value: classes } : a
  )
  if (!attrs.some((a) => a.name === 'class'))
    attrs.push({ name: 'class', value: classes })
  const text = attrs.map((a) => ` ${a.name}="${escapeAttribute(a.value)}"`)
  return `<code${text.join('')}>`
}

/**
 * The code element of a block, `<pre><code>…</code></pre>` with nothing but
 * whitespace beside the code, and only text inside it; null otherwise.
 */
function blockCode(pre: Element): Element | null {
  let code: Element | null = null
  for (const node of pre.childNodes) {
    if (isElement(node)) {
      if (code || node.tagName !== 'code') return null
      code = node
    } else if (isText(node)) {
      if (node.value.trim() !== '') return null
    } else return null
  }
  if (!code?.childNodes.every(isText)) return null
  return code
}

/** Every pre element of the fragment, without recursion. */
function preElements(
  root: DefaultTreeAdapterTypes.DocumentFragment
): Element[] {
  const found: Element[] = []
  const stack: ChildNode[] = root.childNodes.slice()
  while (stack.length) {
    const node = stack.pop() as ChildNode
    if (!isElement(node)) continue
    if (node.tagName === 'pre' && node.namespaceURI === html.NS.HTML)
      found.push(node)
    for (const child of node.childNodes) stack.push(child)
  }
  return found
}

function isJson(text: string): boolean {
  const t = text.trim()
  if (!/^[[{]/.test(t)) return false
  try {
    JSON.parse(t)
    return true
  } catch {
    return false
  }
}

/** The block's text coloured, with its language; null to leave it plain. */
function colour(
  text: string,
  named: string | null
): { html: string; language: string } | null {
  const known =
    named ??
    (isJson(text) ? 'json' : null) ??
    (/^\s*<\?php\b/.test(text) ? 'php' : null)
  if (known) {
    return {
      html: hljs.highlight(text, { language: known, ignoreIllegals: true })
        .value,
      language: known,
    }
  }
  const guess = hljs.highlightAuto(text, GUESSES)
  if (!guess.language || guess.relevance < MIN_RELEVANCE) return null
  return { html: guess.value, language: guess.language }
}

/** A range of the source, `[start, end)`, and the text replacing it. */
type Splice = { start: number; end: number; text: string }

/**
 * Colours the code blocks (`<pre><code>`) of article HTML with highlight.js,
 * on the server, so readers load no script for it. A block names its
 * language with a `language-…` class; otherwise the language is guessed from
 * GUESSES, and a block that cannot be told confidently, or that already
 * holds markup, is left as it was. Inline code is not touched.
 *
 * The HTML is parsed with parse5, so only real elements are blocks (never
 * text inside an attribute), and attributes are read as the browser would.
 * Only the opening tag and the content of each coloured code element are
 * rewritten, in the source string itself; every other byte of the article
 * stays as it came, so nothing outside the blocks is normalised. A code
 * element without an end tag in the source is left plain. HTML without a
 * block, or whose blocks all stay plain, is returned as the same string.
 */
export function highlightCode(source: string): string {
  if (!/<pre/i.test(source)) return source
  const fragment = parseFragment(source, { sourceCodeLocationInfo: true })
  const splices: Splice[] = []
  for (const pre of preElements(fragment)) {
    const code = blockCode(pre)
    const startTag = code?.sourceCodeLocation?.startTag
    const endTag = code?.sourceCodeLocation?.endTag
    if (!code || !startTag || !endTag) continue
    const text = code.childNodes.map((n) => (isText(n) ? n.value : '')).join('')
    const result = colour(text, namedLanguage(code))
    if (!result) continue
    splices.push({
      start: startTag.startOffset,
      end: startTag.endOffset,
      text: openingTag(code, result.language),
    })
    splices.push({
      start: startTag.endOffset,
      end: endTag.startOffset,
      text: result.html,
    })
  }
  if (!splices.length) return source
  splices.sort((a, b) => a.start - b.start || a.end - b.end)
  const parts: string[] = []
  let at = 0
  for (const { start, end, text } of splices) {
    parts.push(source.slice(at, start), text)
    at = end
  }
  parts.push(source.slice(at))
  return parts.join('')
}
