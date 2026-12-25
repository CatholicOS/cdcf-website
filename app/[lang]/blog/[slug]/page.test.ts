import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  getAuthorProfile: vi.fn(async () => null),
  getPostBySlug: vi.fn(),
  getPostPreview: vi.fn(),
  getPosts: vi.fn(),
  getTranslationOrigin: vi.fn(async () => null),
  getTranslationOriginPreview: vi.fn(async () => null),
}))
vi.mock('@/lib/wordpress/api', () => api)
vi.mock('@/lib/wordpress/preview', () => ({
  activePreviewId: vi.fn(async () => null),
}))
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}))
vi.mock('next/navigation', () => ({ notFound: vi.fn() }))
vi.mock('@/src/i18n/navigation', () => ({ Link: () => null }))
vi.mock('@/components/blog/ShareButtons', () => ({ default: () => null }))
vi.mock('@/components/blog/DisqusComments', () => ({ default: () => null }))

import { isValidElement, type ReactNode } from 'react'
import TagLinks from '@/components/blog/TagLinks'
import TranslationNote from '@/components/blog/TranslationNote'
import SubstackNote from '@/components/blog/SubstackNote'
import JsonLd from '@/components/JsonLd'
import BlogPostPage, { generateMetadata } from './page'

const tags = (...slugs: string[]) => ({
  nodes: slugs.map((slug) => ({
    name: `${slug} (it)`,
    slug: `${slug}-it`,
    translation: { slug },
  })),
})

/** What the page passes to one of its components; undefined if not shown. */
function propsOf<P>(
  node: ReactNode,
  component: (props: P) => ReactNode
): P | undefined {
  if (Array.isArray(node)) {
    return node.map((child) => propsOf(child, component)).find(Boolean)
  }
  if (!isValidElement<P & { children?: ReactNode }>(node)) return
  return node.type === component
    ? node.props
    : propsOf(node.props.children, component)
}

beforeEach(() => {
  api.getPostBySlug.mockResolvedValue({
    title: 'Nascosto',
    slug: 'nascosto',
    date: '2026-06-06T00:00:00',
    tags: tags('community', 'secret'),
  })
  // What the blog shows in this language; the article itself is hidden.
  api.getPosts.mockResolvedValue([
    { slug: 'visible', tags: tags('community') },
    { slug: 'untagged' },
  ])
})

/** The HTML a page element sets with dangerouslySetInnerHTML, if any. */
function innerHtml(node: ReactNode): string | undefined {
  if (Array.isArray(node)) {
    return node.map((child) => innerHtml(child)).find(Boolean)
  }
  if (
    !isValidElement<{
      children?: ReactNode
      dangerouslySetInnerHTML?: { __html: string }
    }>(node)
  )
    return
  return (
    node.props.dangerouslySetInnerHTML?.__html ?? innerHtml(node.props.children)
  )
}

describe('/blog/[slug]', () => {
  it('colours the code blocks of the article', async () => {
    api.getPostBySlug.mockResolvedValue({
      title: 'Code',
      slug: 'code',
      date: '2026-06-06T00:00:00',
      content:
        '<p>Run <code>ls</code></p><pre><code>#!/usr/bin/env bash\nfor f in *.txt; do\n  echo &quot;$f&quot;\ndone</code></pre>',
    })
    const page = await BlogPostPage({
      params: Promise.resolve({ lang: 'en', slug: 'code' }),
    })
    const html = innerHtml(page)
    expect(html).toContain('<code class="hljs language-bash">')
    expect(html).toContain('<p>Run <code>ls</code></p>')
  })

  it('links only the tags that have a page', async () => {
    const page = await BlogPostPage({
      params: Promise.resolve({ lang: 'it', slug: 'nascosto' }),
    })
    const props = propsOf(page, TagLinks)
    expect(props?.tags).toEqual([
      { slug: 'community', name: 'community (it)' },
      { slug: 'secret', name: 'secret (it)' },
    ])
    expect([...(props?.linked ?? [])]).toEqual(['community'])
    expect(api.getPosts).toHaveBeenCalledWith('it')
  })

  describe('for an article from Substack', () => {
    const url = 'https://catholicdigitalcommons.substack.com/p/one'
    const article = (slug: string, from: string | null) =>
      api.getPostBySlug.mockResolvedValue({
        title: 'One',
        slug,
        date: '2026-12-01T20:20:32',
        tags: { nodes: [] },
        postSettings: {
          substackUrl: url,
          translatedFrom: from ? [from] : null,
        },
      })
    const at = (lang: string, slug: string) => ({
      params: Promise.resolve({ lang, slug }),
    })

    it('names Substack as the place of our copy of the original', async () => {
      article('one', null)
      const metadata = await generateMetadata(at('en', 'one'))
      expect(metadata.alternates?.canonical).toBe(url)
      expect(metadata.robots).toBeUndefined()

      const page = await BlogPostPage(at('en', 'one'))
      expect(propsOf(page, SubstackNote)).toEqual({ url })
      expect(propsOf(page, TranslationNote)).toBeUndefined()
      expect(propsOf(page, JsonLd)?.data.mainEntityOfPage).toMatchObject({
        '@id': url,
      })
    })

    it('gives a translation its own address, also under another slug', async () => {
      article('uno', 'en')
      const { alternates } = await generateMetadata(at('it', 'one'))
      expect(alternates?.canonical).toBe(
        'https://catholicdigitalcommons.org/it/blog/uno'
      )
    })

    it('links the note on a translation to Substack', async () => {
      article('uno', 'en')
      const origin = { locale: 'en', path: '/blog/one' }
      api.getTranslationOrigin.mockResolvedValueOnce(origin as never)
      const page = await BlogPostPage(at('it', 'uno'))
      expect(propsOf(page, TranslationNote)).toEqual({
        origin,
        substackUrl: url,
      })
      expect(propsOf(page, SubstackNote)).toBeUndefined()
    })

    it('still credits Substack on a reviewed translation', async () => {
      article('uno', 'en')
      const page = await BlogPostPage(at('it', 'uno'))
      expect(propsOf(page, SubstackNote)).toEqual({ url })
    })
  })
})
