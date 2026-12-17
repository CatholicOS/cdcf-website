# Blog navigation: pages, index, authors, tags and search

Status: awaiting approval

Since 2026-12-17 Substack articles are also published here in translation; see
[Substack articles in every language](2026-12-17-substack-translations-design.md).

## Intent

The Blog page shows the newest 6 entries (its **Max Posts** setting) and
offers no way to reach the rest. As Substack posts arrived, articles that are
still worth reading dropped out of sight. The Foundation publishes in two
places, WordPress and Substack, and readers should not have to know which.

## Goals

- Every article is reachable from the Blog page.
- One list of articles, WordPress and Substack together, behind every view:
  blog pages, index, author pages, tag pages, search.
- Every view is an ordinary URL that can be bookmarked and indexed, and works
  without browser JavaScript.

## Non-goals

- Copying Substack posts into WordPress, or showing their text on our site.
  They keep linking out to Substack.
- Translating Substack posts, titles, or tags.
- Year or month pages. The index covers them.
- Infinite scroll, or cards added in place.

## Anti-goals

- **Nothing may make articles sound old.** No "archive", "older", "newer" or
  "past articles" in text or URLs. This is not a news service.
- A Substack outage must never hide WordPress articles.
- An article marked "hide from blog" must not appear in any view.

## Approaches

1. **Separate pages, with an index (chosen).** "See more" opens the next page.
   Bookmarkable, indexable, and Back works; costs a page load per click.
2. **"See more" adds cards in place.** Smoother, but needs browser code and
   extra work so Back returns readers to their place.
3. **Index only.** Simplest, but readers cannot keep paging through cards.

Originally 1 came with year pages. The index replaced them: it does the same
job with less to maintain.

For search, our own combined search was chosen over merging WordPress's and
Substack's results. WordPress's works, but Substack's returns articles for
nonsense words, and the two could not be ranked together.

## What readers see

| URL (each with its locale prefix) | Page                                      |
| --------------------------------- | ----------------------------------------- |
| `/blog`                           | Newest cards, search box, "See more"      |
| `/blog/page/2`, …                 | Further cards, "Previous" and "Next"      |
| `/blog/all`                       | Index of all articles                     |
| `/blog/tag/{slug}`                | Cards for one tag                         |
| `/blog/search?q=…`                | Search results                            |
| `/blog/authors/{slug}`            | Existing page, now with Substack articles |

### Blog pages

```text
/blog          [ Search articles ]
               [card] [card] [card]
               [card] [card] [card]
                     [ See more ]
               All articles: 2026 · 2027

/blog/page/2   [card] [card]
               ← Previous   Page 2 of 2   Next →
```

- **Max Posts** becomes articles per page (6 when unset).
- Hidden articles are removed before the list is cut into pages.
- `/blog/page/1` redirects to the Blog page. A page past the end is a 404.
- "See more" appears only when there is a second page.
- "All articles" links to the index; each year links to that year in it.

### All articles

```text
/blog/all      All articles          [ Search articles ]
               Jump to: 2026 · 2027
2026
  December
    15  Why the Church Needs Its Own Digital Tools   Stephanie Quesnelle   Substack
  June
     6  Families Should Also Be Builders             …
```

- Title, author and date only, newest first, under year and month headings.
  Years and months with no articles do not appear.
- Month names follow the reader's language. Anchors are `#2026` and `#2026-12`.
- On narrow screens, author and source go under the title.
- All on one page; no paging.

### Authors

- A new **Substack handle** field on the WordPress user profile (for example
  `johnrdorazio`) ties a Substack byline to a WordPress user. Names are never
  used for matching: Substack has "John D'Orazio", WordPress "John R. D'Orazio".
- Author pages list both kinds of article, by date.
- Wherever a Substack byline has a linked user, it shows that person's site
  name and links to their author page. Otherwise it shows the Substack name as
  plain text.
- Someone with a handle but no WordPress article gets an author page and
  appears on the authors list. Marco Del Pin is the first such case. The
  handle alone decides, so a Substack outage never removes an author page.
- WordPress bylines on cards and in the index link to the author page too, so
  both kinds of article look the same.
- A post with several bylines appears on every linked author's page.
- Only administrators can set the handle. Otherwise any user could claim
  someone else's articles.

### Tags

- Tags on cards and article pages become links to the tag page.
- The tag page address uses the **English** tag slug in every language:
  `/blog/tag/open-source` and `/it/blog/tag/open-source`. WordPress tags reach
  it through their Polylang translation; Substack tags match on slug.
- The visible name is the WordPress tag's name in the reader's language when
  there is one, else Substack's name.
- Substack tags marked hidden are ignored. A tag with no visible articles in
  that language is a 404.
- The Substack section ("Essays & Analysis") keeps its label on the card. It
  is not a tag and does not link.

The four visible WordPress articles were tagged in all six languages on
2026-12-15: CDCF, intro, open source, community, Magnifica Humanitas,
artificial intelligence, Catholic social teaching, data privacy, families.
"The Symbolism of 24" was left untagged because it is hidden from the blog.

### Search

- A box on the blog pages, the index and the results page itself. It is a
  plain form, so it works without JavaScript.
- It covers title, author, tags and full text of both kinds of article.
- Every word must match, ignoring case and accents ("comunita" finds
  "comunità"). Words match from their beginning ("build" finds "builders").
- Title matches come first, then everything else; newest first within each.
- In other languages it covers that language's WordPress articles and the
  English Substack posts, which carry the existing "In English" label.
- Results are cards. An empty query shows just the box; no results shows a
  message and a link to all articles.
- Queries are cut at 200 characters. Results pages are not indexed by
  search engines.

### Settled while writing (not discussed)

- Tag, author and search pages show all their articles on one page.
- English Substack posts appear in every language's blog pages, index and tag
  pages, labelled "In English" as today.
- A WordPress tag with no English translation uses its own slug.

## Constraints

- Every Substack request keeps today's hourly refresh, 8-second limit and
  User-Agent.
- Substack's RSS feed carries only recent posts, so the list now comes from
  its archive API, which also has author handles, tags and sections. RSS is
  the fallback if the archive fails; those posts then lack handles and tags.
- The archive API has no post text. Search reads each post from
  `/api/v1/posts/{slug}`, a few at a time, cached for a day. A post whose text
  cannot be read is still searchable by title, subtitle, author and tags.
- WordPress returns at most 100 posts per request, so the full list must page
  through them.
- These addresses are fixed `/blog/...` routes. The Blog page itself is a
  WordPress page with a different slug per language, so links back to it must
  use its real address, as today.
- The Blog page is served by the shared CMS page route, which must stay
  cacheable: no query parameters there.
- WPGraphQL shows the public only users with published posts. The theme
  exposes users with a Substack handle through a separate `substackAuthors`
  list holding chosen public fields. Their user records stay private.
- The nickname, login and nicename never leave WordPress for these users: the
  first two can be an email address for accounts created by website sign-in.
- Author links keep using the derived slug, never the WordPress login.
- A deploy puts the website live before the theme, and staging shares
  production's WordPress. `substackAuthors` is therefore its own query, and a
  failure means no linked Substack authors, not a broken page.
- New interface text goes in all six `messages/*.json` files.

## Delivery

Four pull requests, each useful alone:

1. Combined list, blog pages, index; sitemap entry for `/blog/all`.
2. Authors: handle field, its administrator guard, author pages.
3. Tags: links and tag pages; sitemap entries for tags.
4. Search.

## Left to the builder

File layout, component boundaries, caching details, exact styling within the
existing `cdcf-` utilities, and translations of the new text.
