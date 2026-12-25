// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderDom } from '@/components/testing/renderDom'
import type { MyArticleFull } from '@/lib/my-articles'

vi.mock('./ArticleEditor', () => ({ ArticleEditor: () => 'the editor' }))
import { ArticleGate } from './ArticleGate'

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
  expect(show({ content: '' }).textContent).toBe('the editor')
  expect(show({ web_edited: true }).textContent).toBe('the editor')
})
