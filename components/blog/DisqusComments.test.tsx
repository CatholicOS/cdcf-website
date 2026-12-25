// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { buttonByText, click, renderDom } from '@/components/testing/renderDom'

const post = { slug: 'a-post', title: 'A post' }
let view: ReturnType<typeof renderDom>
let appended: string[]
const mount = async (shortname: string) => {
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_DISQUS_SHORTNAME', shortname)
  const { default: DisqusComments } = await import('./DisqusComments')
  view = renderDom(<DisqusComments slug={post.slug} title={post.title} />)
  return view.container
}

beforeEach(() => {
  appended = []
  // Record the script instead of letting the document fetch it.
  const append = Node.prototype.appendChild
  vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function <
    T extends Node,
  >(this: Node, node: T): T {
    if (node instanceof HTMLScriptElement) {
      appended.push(node.src)
      return node
    }
    return append.call(this, node) as T
  })
})
afterEach(() => {
  view.unmount()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

it('loads nothing from Disqus until the reader asks', async () => {
  const root = await mount('cdcf')
  expect(appended).toEqual([])
  expect(root.textContent).toContain('sets its own cookies')

  click(buttonByText(root, 'Show comments'))
  expect(appended).toEqual(['https://cdcf.disqus.com/embed.js'])
  expect(root.querySelector('#disqus_thread')).toBeTruthy()
  expect(buttonByText(root, 'Show comments')).toBeUndefined()
})

it('offers no comments when they are not set up', async () => {
  const root = await mount('')
  expect(root.textContent).toContain('coming soon')
  expect(buttonByText(root, 'Show comments')).toBeUndefined()
})
