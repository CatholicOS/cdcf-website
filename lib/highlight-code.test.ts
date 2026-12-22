import { type DefaultTreeAdapterTypes, parseFragment, serialize } from 'parse5'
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
    stack.push(...[...node.childNodes].reverse())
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
    expect(out).toContain('id="sample"')
    expect(out).toContain('data-x="1"')
    expect(out).toContain('style="color:red"')
    const cls = /<code[^>]*\sclass="([^"]*)"/.exec(out)?.[1].split(/\s+/)
    expect(cls).toEqual(
      expect.arrayContaining(['foo', 'hljs', 'language-python'])
    )
    expect(cls?.filter((c) => c === 'language-python')).toHaveLength(1)
  })

  it.each([
    ['double', '"'],
    ['single', "'"],
  ])('keeps a %s-quoted attribute holding ">"', (_, q) => {
    const html = `<pre><code class=${q}language-javascript${q} title=${q}a > b${q}>const x = 1</code></pre><p>After</p>`
    const out = highlightCode(html)
    expect(attr(codeOf(out), 'title')).toBe('a > b')
    expect(out).toContain('<span class="hljs-')
    expect(out.endsWith('</code></pre><p>After</p>')).toBe(true)
    expect(out.match(/<p>After<\/p>/g)).toHaveLength(1)
    expect(out).not.toMatch(/<code[^>]*title=[^>]*$/)
  })

  it('does not mistake a class inside another attribute for the class', () => {
    const out = highlightCode(
      block('const x = 1', ` title="a class='b'" class="language-javascript"`)
    )
    expect(out).toContain(`title="a class='b'"`)
    expect(out).toContain('class="language-javascript hljs"')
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
    const tag = /<code[^>]*>/.exec(out)?.[0] ?? ''
    expect(tag.match(/\sclass\b/g)).toHaveLength(1)
    expect(attr(codeOf(out), 'class')).toBe('hljs language-bash')
  })

  it('keeps quote characters in existing class tokens', () => {
    const out = highlightCode(
      block('const x = 1', ` class='language-javascript token"quoted'`)
    )
    expect(attr(codeOf(out), 'class')?.split(' ')).toEqual([
      'language-javascript',
      'token"quoted',
      'hljs',
    ])
  })

  it('leaves everything outside the code blocks of an article as it was', () => {
    const article =
      '<h2 id="setup">Setting up</h2>' +
      '<p>First, read <a href="https://example.org/a?b=1&amp;c=2" target="_blank" rel="noopener">the guide</a> &amp; the <em>notes</em>.</p>' +
      '<figure class="wp-block-image"><img src="/a.png" alt="A &quot;diagram&quot;" width="640" height="480"><figcaption>Fig. 1</figcaption></figure>' +
      '<ul><li>One <code>ls</code></li><li>Two&nbsp;words</li></ul>' +
      block(
        '#!/usr/bin/env bash\nfor f in *.txt; do\n  echo &quot;$f&quot;\ndone',
        '',
        ' class="wp-block-code"'
      ) +
      '<p>Then the configuration:</p>' +
      block('{\n  &quot;name&quot;: &quot;cdcf&quot;\n}') +
      '<blockquote><p>Done.</p></blockquote>'
    const out = highlightCode(article)
    expect(out).toContain('language-bash')
    expect(out).toContain('language-json')
    const outside = (html: string) => html.split(/<pre[\s\S]*?<\/pre>/)
    expect(outside(out)).toEqual(outside(article))
    expect(outside(out)).toEqual(outside(serialize(parseFragment(article))))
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
