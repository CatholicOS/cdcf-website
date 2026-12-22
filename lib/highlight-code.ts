import hljs from 'highlight.js/lib/common'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import nginx from 'highlight.js/lib/languages/nginx'
import {
  type DefaultTreeAdapterTypes,
  html,
  parseFragment,
  serialize,
} from 'parse5'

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

/** Merges the highlighting classes into the code element's class tokens. */
function addHighlightClasses(code: Element, language: string): void {
  const kept = classTokens(code)
  const added = ['hljs', `language-${language}`].filter(
    (c) => !kept.includes(c)
  )
  const value = [...kept, ...added].join(' ')
  const existing = code.attrs.find((a) => a.name === 'class')
  if (existing) existing.value = value
  else code.attrs.push({ name: 'class', value })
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
  const stack: ChildNode[] = [...root.childNodes]
  while (stack.length) {
    const node = stack.pop() as ChildNode
    if (!isElement(node)) continue
    if (node.tagName === 'pre' && node.namespaceURI === html.NS.HTML)
      found.push(node)
    stack.push(...node.childNodes)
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

/**
 * Colours the code blocks (`<pre><code>`) of article HTML with highlight.js,
 * on the server, so readers load no script for it. A block names its
 * language with a `language-…` class; otherwise the language is guessed from
 * GUESSES, and a block that cannot be told confidently, or that already
 * holds markup, is left as it was. Inline code is not touched.
 *
 * The HTML is parsed with parse5, so only real elements are blocks (never
 * text inside an attribute), and attributes are read and written as the
 * browser would. HTML without a block, or whose blocks all stay plain, is
 * returned as it came; otherwise the whole fragment is serialised again.
 */
export function highlightCode(source: string): string {
  if (!/<pre/i.test(source)) return source
  const fragment = parseFragment(source)
  let changed = false
  for (const pre of preElements(fragment)) {
    const code = blockCode(pre)
    if (!code) continue
    const text = code.childNodes.map((n) => (isText(n) ? n.value : '')).join('')
    const result = colour(text, namedLanguage(code))
    if (!result) continue
    addHighlightClasses(code, result.language)
    const coloured = parseFragment(code, result.html, {}).childNodes
    for (const node of coloured) node.parentNode = code
    code.childNodes = coloured
    changed = true
  }
  return changed ? serialize(fragment) : source
}
