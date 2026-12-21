import { describe, expect, it } from 'vitest'
import { highlightCode } from './highlight-code'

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
    expect(out).toContain('<code class="hljs language-python">')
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
})
