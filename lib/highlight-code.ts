import hljs from 'highlight.js/lib/common'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import nginx from 'highlight.js/lib/languages/nginx'
import { decodeEntities } from './decode-entities'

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

/**
 * One attribute: whitespace, a name, and optionally `=` with a double-quoted,
 * single-quoted or bare value. The name and the bare value exclude whitespace
 * and quotes, and the next attribute must start with whitespace, so each
 * piece of text can be matched in only one way and the match is linear.
 */
const ATTR = String.raw`\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`

// A tag whose attributes cannot be read this way does not match: untouched.
const BLOCK = new RegExp(
  `<pre((?:${ATTR})*)\\s*>\\s*<code((?:${ATTR})*)\\s*>([\\s\\S]*?)</code>\\s*</pre>`,
  'gi'
)

/** Each attribute of a tag matched by ATTR: name and quoted or bare value. */
const ATTR_TOKEN =
  /(\s+)([^\s"'<>/=]+)(?:(\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function attributes(attrs: string) {
  return [...attrs.matchAll(ATTR_TOKEN)].map((m) => ({
    name: m[2].toLowerCase(),
    value: m[4] ?? m[5] ?? m[6] ?? '',
  }))
}

function namedLanguage(attrs: string): string | null {
  const cls = attributes(attrs).find((a) => a.name === 'class')?.value ?? ''
  const name = /(?:^|\s)lang(?:uage)?-([\w+#-]+)/i.exec(cls)?.[1]
  return name && hljs.getLanguage(name) ? name.toLowerCase() : null
}

/** The code element's attributes, its class list merged with the highlighting classes. */
function withHighlightClasses(attrs: string, language: string): string {
  const added = ['hljs', `language-${language}`]
  let found = false
  const out = attrs.replace(
    ATTR_TOKEN,
    (whole, space, name, eq, dq, sq, bare) => {
      if (found || name.toLowerCase() !== 'class' || eq === undefined)
        return whole
      found = true
      const kept = (dq ?? sq ?? bare).split(/\s+/).filter(Boolean)
      const all = [...kept, ...added.filter((c) => !kept.includes(c))]
      return `${space}${name}${eq}"${all.join(' ').replaceAll('"', '')}"`
    }
  )
  return found ? out : `${attrs} class="${added.join(' ')}"`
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
 */
export function highlightCode(html: string): string {
  return html.replace(BLOCK, (whole, preAttrs = '', codeAttrs = '', inner) => {
    if (/</.test(inner)) return whole
    const text = decodeEntities(inner)
    const result = colour(text, namedLanguage(codeAttrs))
    if (!result) return whole
    return `<pre${preAttrs}><code${withHighlightClasses(codeAttrs, result.language)}>${result.html}</code></pre>`
  })
}
