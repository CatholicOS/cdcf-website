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
import BlogPostPage from './page'

const tags = (...slugs: string[]) => ({
  nodes: slugs.map((slug) => ({
    name: `${slug} (it)`,
    slug: `${slug}-it`,
    translation: { slug },
  })),
})

type TagProps = Parameters<typeof TagLinks>[0]

/** What the page passes to its tag list. */
function tagProps(node: ReactNode): TagProps | undefined {
  if (Array.isArray(node)) return node.map(tagProps).find(Boolean)
  if (!isValidElement<TagProps & { children?: ReactNode }>(node)) return
  return node.type === TagLinks ? node.props : tagProps(node.props.children)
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

describe('/blog/[slug]', () => {
  it('links only the tags that have a page', async () => {
    const page = await BlogPostPage({
      params: Promise.resolve({ lang: 'it', slug: 'nascosto' }),
    })
    const props = tagProps(page)
    expect(props?.tags).toEqual([
      { slug: 'community', name: 'community (it)' },
      { slug: 'secret', name: 'secret (it)' },
    ])
    expect([...(props?.linked ?? [])]).toEqual(['community'])
    expect(api.getPosts).toHaveBeenCalledWith('it')
  })
})
