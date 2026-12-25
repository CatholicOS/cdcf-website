// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { keepsWholeText } from './keeps-whole-text'

it.each([
  ['', true],
  ['<p>One <strong>two</strong> <em>three</em>.</p>\n<p>Four</p>', true],
  ['<p><a href="https://example.org/">Link</a></p>', true],
  ['<ul><li>One</li><li><p>Two</p></li></ul>', true],
  [
    '<!-- wp:heading {"level":3} -->\n<h3 class="wp-block-heading">A</h3>\n<!-- /wp:heading -->',
    true,
  ],
  ['<pre><code>a\n  b</code></pre>', true],
  ['<h1>Title</h1>', false],
  ['<h2 id="here">Title</h2>', false],
  ['<p>Text<sup><a href="#fn1">1</a></sup></p>', false],
  ['<figure><img src="https://example.org/a.png" alt="A"></figure>', false],
  ['<!-- wp:gallery --><p>x</p>', false],
  ['<!-- wp:list-view --><p>x</p>', false],
  ['<p style="text-align:center">x</p>', false],
  ['<ul><li><p style="text-align:center">x</p></li></ul>', false],
  ['<ul><li><p id="here">x</p></li></ul>', false],
  ['<table><tbody><tr><td>1</td></tr></tbody></table>', false],
])('keeps %s: %s', (html, kept) => {
  expect(keepsWholeText(html)).toBe(kept)
})
