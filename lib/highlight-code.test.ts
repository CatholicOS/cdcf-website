import { type DefaultTreeAdapterTypes, parseFragment } from 'parse5'
import { describe, expect, it } from 'vitest'
import { highlightCode } from './highlight-code'

type Node = DefaultTreeAdapterTypes.ChildNode

/** Every element of a fragment, in document order. */
function elements(html: string): DefaultTreeAdapterTypes.Element[] {
  const out: DefaultTreeAdapterTypes.Element[] = []
  const stack: Node[] = [...parseFragment(html).childNodes].reverse()
  while (stack.length) {
    const node = stack.pop() as Node
    if (!('tagName' in node)) continue
    out.push(node)
    for (let i = node.childNodes.length - 1; i >= 0; i--)
      stack.push(node.childNodes[i])
  }
  return out
}

const attr = (el: DefaultTreeAdapterTypes.Element | undefined, name: string) =>
  el?.attrs.find((a) => a.name === name)?.value

const codeOf = (html: string) =>
  elements(html).find((e) => e.tagName === 'code')

const block = (text: string, codeAttrs = '', preAttrs = '') =>
  `<pre${preAttrs}><code${codeAttrs}>${text}</code></pre>`

describe('highlightCode', () => {
  it('colours a block whose language it can tell', () => {
    const out = highlightCode(
      block(
        '#!/usr/bin/env bash\nif [ -S &quot;$SOCK&quot; ]; then\n  export SSH_AUTH_SOCK=&quot;$SOCK&quot;\nfi'
      )
    )
    expect(out).toContain('<code class="hljs language-bash">')
    expect(out).toContain('<span class="hljs-')
  })

  it('leaves a block it cannot tell as it was', () => {
    const html = block('keychain ~/.ssh/id_ed25519')
    expect(highlightCode(html)).toBe(html)
  })

  it('does not take shell commands for Python', () => {
    const out = highlightCode(
      block(
        'git config --global gpg.format ssh\ngit config --global user.signingkey ~/.ssh/id_ed25519.pub\ngit config --global commit.gpgsign true'
      )
    )
    expect(out).not.toContain('language-python')
  })

  it('uses the language a block names, even one it never guesses', () => {
    const out = highlightCode(
      block('def greet(name):\n    return name', ' class="language-python"')
    )
    expect(out).toContain('<code class="language-python hljs">')
    expect(out).toContain('<span class="hljs-keyword">def</span>')
  })

  it.each([
    ['language-foo language-python', 'def'],
    ['lang-x language-js', 'const'],
  ])('uses the first language it knows in %s', (cls, keyword) => {
    const out = highlightCode(
      block(
        keyword === 'def' ? 'def f():\n    return 1' : 'const x = 1',
        ` class="${cls}"`
      )
    )
    expect(out).toContain(`<code class="${cls} hljs">`)
    expect(attr(codeOf(out), 'class')).toBe(`${cls} hljs`)
    expect(out).toContain(`<span class="hljs-keyword">${keyword}</span>`)
  })

  it('reads only whole language class tokens', () => {
    const out = highlightCode(
      block('def f():\n    return 1', ' class="not-language-python"')
    )
    expect(out).not.toContain('language-python hljs')
    expect(out).not.toContain('hljs-keyword">def')
  })

  it('guesses when the named language is unknown', () => {
    const out = highlightCode(
      block(
        '[Unit]\n# Start without a graphical session\nConditionPathExists=\n\n[Service]\nExecStart=/usr/bin/ssh-agent -D -a %t/ssh-agent.socket',
        ' class="language-systemd"'
      )
    )
    expect(out).toContain('language-ini')
  })

  it('recognises JSON by parsing it', () => {
    const out = highlightCode(
      block('{\n  &quot;name&quot;: &quot;cdcf&quot;\n}')
    )
    expect(out).toContain('language-json')
  })

  it('recognises PHP by its opening tag', () => {
    const out = highlightCode(
      block('&lt;?php\nfunction cdcf_x(int $id): array { return []; }')
    )
    expect(out).toContain('language-php')
  })

  it('keeps escaped characters escaped', () => {
    const out = highlightCode(
      block(
        '#!/usr/bin/env bash\nexport SOCK=/run/user/&lt;uid&gt;/ssh-agent.socket &amp;&amp; echo ok\nif [ -S &quot;$SOCK&quot; ]; then echo yes; fi'
      )
    )
    expect(out).toContain('language-bash')
    expect(out).toContain('&lt;uid&gt;')
    expect(out).not.toContain('<uid>')
    expect(out).toContain('&amp;&amp;')
  })

  it('leaves a block that already holds markup alone', () => {
    const html = block('<span class="x">ls -la</span>')
    expect(highlightCode(html)).toBe(html)
  })

  it('keeps the attributes of the pre element', () => {
    const out = highlightCode(
      block(
        '#!/usr/bin/env bash\nfor f in *.txt; do\n  echo &quot;$f&quot;\ndone',
        '',
        ' class="wp-block-code"'
      )
    )
    expect(out).toMatch(
      /^<pre class="wp-block-code"><code class="hljs language-bash">/
    )
  })

  it('touches neither inline code nor the rest of the text', () => {
    const html =
      '<p>Run <code>ls</code> &amp; see.</p>' +
      block('keychain ~/.ssh/id_ed25519') +
      '<p>End</p>'
    expect(highlightCode(html)).toBe(html)
  })

  it('colours each of several blocks on its own', () => {
    const out = highlightCode(
      block(
        'SELECT id, title FROM posts WHERE status = &#39;publish&#39; ORDER BY id DESC;'
      ) +
        '<p>and</p>' +
        block('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new')
    )
    expect(out).toContain('language-sql')
    expect(out).toContain('language-diff')
  })

  it('colours a block naming nginx', () => {
    const out = highlightCode(
      block(
        'server {\n  listen 80;\n  server_name example.org;\n}',
        ' class="language-nginx"'
      )
    )
    expect(out).toContain('language-nginx')
    expect(out).toContain('<span class="hljs-')
  })

  it('colours a block naming dockerfile', () => {
    const out = highlightCode(
      block(
        'FROM node:22\nRUN npm ci\nCMD [&quot;npm&quot;, &quot;start&quot;]',
        ' class="language-dockerfile"'
      )
    )
    expect(out).toContain('language-dockerfile')
    expect(out).toContain('<span class="hljs-')
  })

  it('decodes each entity once', () => {
    const out = highlightCode(
      block('const x = &quot;&#x26;lt;&quot;;', ' class="language-javascript"')
    )
    expect(out).toContain('&amp;lt;')
    expect(out).not.toContain('&amp;amp;')
    expect(out).not.toContain('&lt;;')
  })

  it('keeps the attributes of the code element', () => {
    const out = highlightCode(
      block(
        'def f():\n    return 1',
        ' id="sample" data-x="1" class="foo language-python" style="color:red"'
      )
    )
    expect(out).toBe(
      '<pre><code id="sample" data-x="1" class="foo language-python hljs" style="color:red">' +
        '<span class="hljs-keyword">def</span> <span class="hljs-title function_">f</span>():\n' +
        '    <span class="hljs-keyword">return</span> <span class="hljs-number">1</span>' +
        '</code></pre>'
    )
  })

  it('keeps the other attribute values of the code element as written', () => {
    const out = highlightCode(
      block(
        'const x = 1',
        ` class="language-javascript" title='say "hi" &amp; go' data-u=a&amp;b`
      )
    )
    expect(out).toBe(
      `<pre><code class="language-javascript hljs" title='say "hi" &amp; go' data-u=a&amp;b>` +
        '<span class="hljs-keyword">const</span> x = <span class="hljs-number">1</span>' +
        '</code></pre>'
    )
    expect(attr(codeOf(out), 'title')).toBe('say "hi" & go')
  })

  it.each([
    ['double', '"'],
    ['single', "'"],
  ])('keeps a %s-quoted attribute holding ">"', (_, q) => {
    const html = `<pre><code class=${q}language-javascript${q} title=${q}a > b${q}>const x = 1</code></pre><p>After</p>`
    const out = highlightCode(html)
    expect(out).toBe(
      `<pre><code class="language-javascript hljs" title=${q}a > b${q}>` +
        '<span class="hljs-keyword">const</span> x = <span class="hljs-number">1</span>' +
        '</code></pre><p>After</p>'
    )
  })

  it('does not mistake a class inside another attribute for the class', () => {
    const out = highlightCode(
      block('const x = 1', ` title="a class='b'" class="language-javascript"`)
    )
    expect(out).toBe(
      `<pre><code title="a class='b'" class="language-javascript hljs">` +
        '<span class="hljs-keyword">const</span> x = <span class="hljs-number">1</span>' +
        '</code></pre>'
    )
  })

  it('leaves the reviewer example intact', () => {
    const html = '<pre><code title="a > b">hello</code></pre><p>After</p>'
    expect(highlightCode(html)).toBe(html)
  })

  it('leaves a block with an unparseable tag unchanged', () => {
    const html = '<pre><code title="a>const x = 1</code></pre><p>After</p>'
    expect(highlightCode(html)).toBe(html)
  })

  it('ignores block-like text inside an attribute value', () => {
    const html =
      '<p><img alt="x <pre><code>{&quot;a&quot;:1}</code></pre> y" src="a.png"></p>'
    const out = highlightCode(html)
    const els = elements(out)
    expect(els.map((e) => e.tagName)).toEqual(['p', 'img'])
    expect(attr(els[1], 'alt')).toBe('x <pre><code>{"a":1}</code></pre> y')
    expect(attr(els[1], 'src')).toBe('a.png')
    expect(out).not.toContain('hljs')
  })

  it('fills a valueless class attribute instead of adding a second one', () => {
    const out = highlightCode(
      block(
        '#!/usr/bin/env bash\nfor f in *.txt; do\n  echo &quot;$f&quot;\ndone',
        ' class'
      )
    )
    expect(out).toMatch(/^<pre><code class="hljs language-bash">/)
    expect(attr(codeOf(out), 'class')).toBe('hljs language-bash')
  })

  it('keeps an unrelated attribute verbatim', () => {
    const out = highlightCode(block('{}', ' data-x="a&#13;b"'))
    expect(out).toMatch(
      /^<pre><code class="hljs language-json" data-x="a&#13;b">/
    )
    expect(attr(codeOf(out), 'data-x')).toBe('a\rb')
  })

  it('keeps the case of the tag and its attributes', () => {
    const out = highlightCode('<pre><CODE ID=x>{}</CODE></pre>')
    expect(out).toMatch(/^<pre><CODE class="hljs language-json" ID=x>/)
    expect(out).toMatch(/<\/CODE><\/pre>$/)
  })

  it('fills a valueless class attribute in place', () => {
    const out = highlightCode(block('{}', ' id=a class data-y'))
    expect(out).toMatch(/^<pre><code id=a class="hljs language-json" data-y>/)
  })

  it('merges into a single-quoted class holding double quotes', () => {
    const out = highlightCode(block('{}', ` class='a "b"' title='t'`))
    expect(out).toMatch(
      /^<pre><code class="a &quot;b&quot; hljs language-json" title='t'>/
    )
    expect(attr(codeOf(out), 'class')?.split(' ')).toEqual([
      'a',
      '"b"',
      'hljs',
      'language-json',
    ])
  })

  it('inserts the class after the tag name when there is none', () => {
    const out = highlightCode(block('{}', ' id="z"/'))
    expect(out).toMatch(/^<pre><code class="hljs language-json" id="z"\/>/)
  })

  it('leaves a duplicate attribute as it was', () => {
    const out = highlightCode(
      block('{}', ' class="language-json" class="foo" id=1 id=2')
    )
    expect(out).toMatch(
      /^<pre><code class="language-json hljs" class="foo" id=1 id=2>/
    )
  })

  it('keeps quote characters in existing class tokens', () => {
    const out = highlightCode(
      block('const x = 1', ` class='language-javascript token"quoted'`)
    )
    expect(out).toMatch(
      /^<pre><code class="language-javascript token&quot;quoted hljs">/
    )
    expect(attr(codeOf(out), 'class')?.split(' ')).toEqual([
      'language-javascript',
      'token"quoted',
      'hljs',
    ])
  })

  it('leaves everything outside the code elements byte for byte', () => {
    const article =
      '<!-- wp:heading --><H2 id=setup>It&#8217;s set up</H2><!-- /wp:heading -->' +
      "<p>First, read <a href='https://example.org/a?b=1&amp;c=2' target=_blank>the guide</a> &amp; the <em>notes</em>.<br />Then&nbsp;go.</p>" +
      "<figure class='wp-block-image'><img src='/a.png' alt='A \"diagram\"' width=640><figcaption>Fig. 1</figcaption></figure>" +
      '<ul><li>One <code>ls</code></li><li>Two&#160;words</li></ul>' +
      "<PRE CLASS='wp-block-code'>\n" +
      "<CODE data-x='1'>#!/usr/bin/env bash\nfor f in *.txt; do\n  echo &quot;$f&quot;\ndone</CODE>\n" +
      '</PRE>' +
      '<p>Then the configuration:</p>' +
      block('{\n  &quot;name&quot;: &quot;cdcf&quot;\n}') +
      '<blockquote><p>Done.<br/></p></blockquote>'
    const out = highlightCode(article)
    expect(out).toContain(`<CODE class="hljs language-bash" data-x='1'>`)
    expect(out).toContain('language-json')
    const codeElement = /<code\b[^>]*>[\s\S]*?<\/code>/gi
    const outside = (html: string) => html.split(codeElement)
    expect(outside(out)).toEqual(outside(article))
    expect(outside(article)).toHaveLength(4)
  })

  it('keeps the leading newlines of other preformatted text', () => {
    const first = '<pre>\n\nline</pre>'
    const out = highlightCode(
      `${first}<pre><code class="language-json">{}</code></pre>`
    )
    expect(out.startsWith(first)).toBe(true)
    expect(out).toContain('hljs')
  })

  it('keeps the leading newlines of a textarea', () => {
    const first = '<textarea>\n\nx</textarea>'
    const out = highlightCode(
      `${first}<pre><code class="language-json">{}</code></pre>`
    )
    expect(out.startsWith(first)).toBe(true)
    expect(out).toContain('hljs')
  })

  it('keeps a newline at the start of the code', () => {
    const out = highlightCode(
      '<pre>\n<code class="language-json">\n{}</code></pre>'
    )
    expect(out).toBe(
      '<pre>\n<code class="language-json hljs">\n' +
        '<span class="hljs-punctuation">{</span><span class="hljs-punctuation">}</span>' +
        '</code></pre>'
    )
  })

  it('skips a code element without an end tag', () => {
    const html = '<pre><code class="language-json">{}</pre><p>After</p>'
    expect(highlightCode(html)).toBe(html)
  })

  it.each([
    '<pre><code>{}</pre><p>Keep</p><pre>{}</code></pre>',
    '<pre><code class="language-json">{}</pre><p>Keep</p><pre>{}</code></pre>',
    '<pre><code>{}</pre><pre>{}</code></pre>',
    '<p><code>a</p><pre>{}</code></pre>',
  ])('skips a code element reconstructed across blocks: %s', (html) => {
    expect(highlightCode(html)).toBe(html)
  })

  it('skips a block whose pre element is not closed', () => {
    const html = '<pre><code class="language-json">{}</code>'
    expect(highlightCode(html)).toBe(html)
  })

  it.each([
    '<form><pre><code class="language-json">{}</form></code></pre><input name="q">',
    '<pre><code class="language-json">{<!-- note -->}</code></pre>',
  ])('leaves a block whose code source holds markup plain: %s', (html) => {
    expect(highlightCode(html)).toBe(html)
  })

  it('still colours code written with character references', () => {
    const out = highlightCode(
      '<pre><code class="language-json">{"a": "&lt;b&gt; &amp; &#34;"}</code></pre>'
    )
    expect(out).toContain('hljs')
  })

  it('handles a very wide fragment quickly', () => {
    const html = `<div>${'<b></b>'.repeat(150000)}</div>${block('{}', ' class="language-json"')}`
    const start = Date.now()
    const out = highlightCode(html)
    expect(Date.now() - start).toBeLessThan(2000)
    expect(out.startsWith(`<div>${'<b></b>'.repeat(150000)}</div>`)).toBe(true)
    expect(out).toContain('<code class="language-json hljs">')
  })

  it('returns HTML without code blocks as the very same string', () => {
    const html = "<p class=x>It&#8217;s <b>bold<br/></p><img src='a.png'>"
    expect(highlightCode(html) === html).toBe(true)
  })

  it('handles a long hostile input quickly', () => {
    const start = Date.now()
    highlightCode(block(`${' '.repeat(200000)}x`))
    highlightCode('<pre><code>'.repeat(3000))
    highlightCode(`<pre><code ${'a='.repeat(50000)}>x</code></pre>`)
    highlightCode(`<pre><code ${'a="'.repeat(50000)}`)
    highlightCode(`<pre><code ${"a='b' ".repeat(50000)}`)
    expect(Date.now() - start).toBeLessThan(2000)
  })
})
