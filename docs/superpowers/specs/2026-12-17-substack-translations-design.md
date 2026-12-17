# Substack articles in every language: design

Status: approved, 2026-12-17. Follows option 3 of issue #424.

## Intent

The Foundation writes its articles on Substack, usually in English. Readers of
the other five languages should be able to read them on our site, in their
language, and find them through search engines. Substack's own automatic
translation is switched on, but on 2026-12-17 a post had a single English page
with no links to other languages, so it does not give search engines anything.

This replaces the non-goals "copying Substack posts into WordPress" and
"translating Substack posts" of `2026-12-15-blog-navigation-design.md`.

## Goals

- Every public Substack post becomes an article on our site in the languages
  it was not written in, published without anyone having to act.
- Each translation is an ordinary article: its own address, in the sitemap,
  with author, tags, search and the "translated automatically" note.
- Search engines are told that Substack holds the original, so that our copy of
  it does not compete with it.
- Changing language on an article always leads to the same article.

## Non-goals

- Publishing from WordPress to Substack.
- Copying comments, likes or subscriber-only posts.
- Removing an article here when it is deleted on Substack: an editor does that.

## Anti-goals

- A failed check must not remove or blank an article.
- An article must never appear under the wrong author.
- A translation that a person has reviewed must not be overwritten.

## Approaches

1. **Store the original and its translations in WordPress (chosen).** Reuses
   the translation queue, tags, notes, author pages, sitemap and the editor,
   where translations can be corrected. Costs an import step.
2. **Translate in Next.js and cache the result.** No import, but nowhere to
   correct a translation, and a second translation system to maintain.
3. **Rely on Substack's automatic translation.** No work, but no indexable
   pages, which is the point of the request.

## Behaviour

### Importing

- Once a day, and on demand, WordPress reads the Substack archive. New public
  posts (`audience: everyone`) are stored with their original date, language,
  cover image and tags, and the translations are queued.
- A scheduled GitHub Actions workflow calls a `cdcf/v1` endpoint for this. It
  needs no change on the server, has a button for running it at once, and
  shows a failure. Running it twice creates nothing twice: a post is known by
  its Substack address.
- Substack's subscribe forms, buttons and scripts are removed from the text.
  Links, lists, images, quotations and code stay. Code is not translated.
- The author is the WordPress user with the post's Substack handle. A post
  whose handle no user has is not imported, and the run reports it; it is
  imported once the handle is set. With several authors, the first one with an
  account is used (WordPress articles have one author).
- The first run imports the posts already on Substack (four today).

### What readers see

| Where                                   | In the original's language                                                                                         | In the other languages                                                |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Blog, index, tags, author pages, search | The Substack card, linking to Substack, as today                                                                   | The translated article, in place of the Substack card                 |
| The article's page on our site          | The original text, with a note linking to Substack; with Substack as its canonical address, and not in the sitemap | The translation, with the note and a link to the original on Substack |

- **Changing language.** From the Italian article to English, the reader stays
  on our site and gets the English text, with the note "Originally published
  on Substack". From there they can change to any other language.
- Until a translation is ready, or if it fails, that language keeps showing
  the Substack card marked "In English", as today.
- The sitemap and language links (`hreflang`) list only the translations. The
  `Link` header that next-intl adds to every page also lists the original's
  address, which would contradict its canonical link, so it must leave that
  address out for these articles.
- Each translation is its own canonical address, never Substack's: a canonical
  link to a page in another language would take it out of search results.

### Canonical link or `noindex` for our copy of the original

A canonical link to Substack (chosen) passes the credit for links to our copy
on to Substack. Search engines treat it as a hint, so our copy may still be
listed at times. `noindex` would prevent that for certain, and Google advises it
for articles republished by a partner, but it passes nothing on. Here both
sites are ours, so our copy being listed now and then does no harm. The two are
not combined, because they give search engines contradictory instructions.

### Later changes

- The daily check compares the text, not Substack's "updated" date, which also
  changes when only tags are edited. When the title or text has changed, our
  copy is updated and translated again.
- Translations marked as reviewed are left alone, and the run reports them.
  A correction made without ticking "reviewed" is lost if the original changes.
- Editing a translation never starts another translation, as decided before.
- If Substack cannot be read, nothing changes until the next run.

## Left to the builder

- Field and endpoint names, and how a post is recognized as imported.
- How the site learns of the new fields without breaking while WordPress does
  not have them yet: the theme is deployed first.

## Checks before it goes live

- All four posts imported and translated in a local WordPress; the text
  compared with Substack for anything lost or left over.
- Every language: card, page, language change in both directions, sitemap,
  canonical link to Substack on the original only.
- A second run changes nothing; a changed text updates only unreviewed
  translations; an unknown handle imports nothing.
