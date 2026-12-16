import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./wordpress/client', () => ({ wpQuery: vi.fn() }))

import {
  findAuthor,
  getAuthorDirectory,
  postsByHandle,
  type DirectoryAuthor,
} from './author-directory'
import { deriveAuthorSlug } from './author-profile'
import type { SubstackPost } from './substack'
import { wpQuery } from './wordpress/client'

const user = (databaseId: number, name: string, slug: string) => ({
  databaseId,
  name,
  nickname: null,
  firstName: null,
  lastName: null,
  slug,
  description: null,
  url: null,
  avatar: null,
  authorProfile: null,
})
const writer = (databaseId: number, name: string, handle: string) => ({
  databaseId,
  handle,
  name,
  firstName: null,
  lastName: null,
  description: 'Writes.',
  url: 'https://example.org/',
  avatarUrl: 'https://secure.gravatar.com/avatar/x',
  teamMemberId: 702,
})

/** Answers the two author queries; null makes that query fail. */
function answer(users: unknown[] | null, writers: unknown[] | null) {
  vi.mocked(wpQuery).mockImplementation(async (query: string) => {
    const isWriters = query.includes('substackAuthors')
    const nodes = isWriters ? writers : users
    if (!nodes) throw new Error('boom')
    return isWriters ? { substackAuthors: nodes } : { users: { nodes } }
  })
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('getAuthorDirectory', () => {
  it('lists someone with articles in both places once', async () => {
    answer([user(1, 'Ann Lee', 'ann_login')], [writer(1, 'Ann Lee', 'annlee')])
    const directory = await getAuthorDirectory()
    expect(directory).toHaveLength(1)
    expect(directory[0]).toMatchObject({
      nicename: 'ann_login',
      handle: 'annlee',
    })
  })

  it('adds someone who only writes on Substack', async () => {
    answer([user(1, 'Ann Lee', 'ann_login')], [writer(2, 'Ben Roe', 'benroe')])
    const [ann, ben] = await getAuthorDirectory()
    expect(ann).toMatchObject({ nicename: 'ann_login', handle: null })
    expect(ben).toMatchObject({
      nicename: null,
      handle: 'benroe',
      author: {
        name: 'Ben Roe',
        description: 'Writes.',
        url: 'https://example.org/',
        avatar: { url: 'https://secure.gravatar.com/avatar/x' },
        authorProfile: { authorTeamMember: { nodes: [{ databaseId: 702 }] } },
      },
    })
    expect(deriveAuthorSlug(ben.author)).toBe('ben-roe')
  })

  it('keeps the WordPress authors when the Substack list fails', async () => {
    answer([user(1, 'Ann Lee', 'ann_login')], null)
    expect(await getAuthorDirectory()).toMatchObject([
      { nicename: 'ann_login', handle: null },
    ])
  })

  it('keeps the Substack authors when the WordPress list fails', async () => {
    answer(null, [writer(2, 'Ben Roe', 'benroe')])
    expect(await getAuthorDirectory()).toMatchObject([{ handle: 'benroe' }])
  })
})

describe('findAuthor', () => {
  const entry = (name: string, nicename: string) =>
    ({ author: user(1, name, nicename), nicename, handle: null }) as never
  const directory: DirectoryAuthor[] = [
    entry('John Doe', 'jane-roe'),
    entry('Jane Roe', 'jroe_2'),
    entry('John Doe', 'jdoe_dup'),
  ]

  it('matches the slug made from the name, the first one on a tie', () => {
    expect(findAuthor(directory, 'john-doe')).toBe(directory[0])
  })

  it('prefers it to a WordPress nicename', () => {
    expect(findAuthor(directory, 'jane-roe')).toBe(directory[1])
  })

  it('accepts a nicename, so that old links still work', () => {
    expect(findAuthor(directory, 'jroe_2')).toBe(directory[1])
  })

  it('finds nobody under another slug', () => {
    expect(findAuthor(directory, 'nobody')).toBeNull()
  })
})

describe('postsByHandle', () => {
  const post = (url: string, ...handles: (string | null)[]) =>
    ({
      url,
      authors: handles.map((handle) => ({ name: 'x', handle })),
    }) as SubstackPost
  const posts = [
    post('a', 'ann'),
    post('both', 'ben', 'ann'),
    post('rss', null),
  ]

  it("finds a person's posts, shared ones too", () => {
    expect(postsByHandle(posts, 'ann').map((p) => p.url)).toEqual(['a', 'both'])
  })

  it('finds nothing without a handle', () => {
    expect(postsByHandle(posts, null)).toEqual([])
  })
})
