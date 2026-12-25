// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderDom } from '@/components/testing/renderDom'
import { keepsWholeText } from '@/lib/keeps-whole-text'
import type { MyArticleFull } from '@/lib/my-articles'

vi.mock('./ArticleEditor', () => ({ ArticleEditor: () => 'the editor' }))
import { ArticleGate } from './ArticleGate'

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
  ['<p style="text-align:center">x</p>', false],
  ['<table><tbody><tr><td>1</td></tr></tbody></table>', false],
])('keeps %s: %s', (html, kept) => {
  expect(keepsWholeText(html)).toBe(kept)
})

it('opens an article from WordPress only when nothing is lost', () => {
  const article = {
    title: 'T',
    content: '<table><tbody><tr><td>1</td></tr></tbody></table>',
    web_edited: false,
    edit_url: 'https://cms.example.org/edit',
    link: '',
  } as MyArticleFull
  const show = (over: Partial<MyArticleFull>) => {
    const view = renderDom(<ArticleGate initial={{ ...article, ...over }} />)
    const { textContent, innerHTML } = view.container
    view.unmount()
    return { textContent, innerHTML }
  }
  expect(show({}).textContent).toContain('cannot keep')
  expect(show({}).innerHTML).toContain('https://cms.example.org/edit')
  expect(show({ content: '<p>x</p>' }).textContent).toBe('the editor')
  expect(show({ web_edited: true }).textContent).toBe('the editor')
})
