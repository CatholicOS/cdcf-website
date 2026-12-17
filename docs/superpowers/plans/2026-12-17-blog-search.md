# Blog Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let readers search the title, author, tags and full text of WordPress and Substack articles together.

**Architecture:** The results page takes the list every blog view uses (`getBlogEntries`), adds each article's full text from WordPress and Substack, and matches the query in memory. Both texts are cached by Next.js, so a search normally asks neither site for anything. The search box is a plain GET form, rendered on the server.

**Tech Stack:** Next.js App Router, next-intl, WPGraphQL, Substack's public API, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-blog-navigation-design.md` ("Search", "Constraints")

## Global Constraints

- Address: `/blog/search?q=…`, with the locale prefix. The parameter is read only there; the Blog page stays cacheable.
- The box is on the Blog page, its further pages, All articles and the results page. It works without JavaScript.
- Every word must match, ignoring case and accents, from the beginning of a word: "comunita" finds "comunità", "build" finds "builders", "uild" does not.
- Title matches first, then the rest; newest first within each.
- Queries are cut at 200 characters. Results pages are `noindex` and not in the sitemap.
- An empty query shows just the box. No results shows a message and a link to All articles.
- Substack text: `/api/v1/posts/{slug}`, at most 5 at a time, cached for a day, with today's User-Agent and 8-second limit.
- An article whose text cannot be read is still found by title, excerpt, author and tags. A Substack outage never hides WordPress articles.
- An article hidden from the blog never appears in results.
- No "archive", "older", "newer" or "past articles" in text or URLs.
- New text goes in all six `messages/*.json` files.
- Read `node_modules/next/dist/docs/` before changing Next.js code.

## Review Focus

- A query of punctuation only (`"?!"`) has no words: it must act as empty, not match every article. (Task 1)
- `?q=a&q=b` gives an array, not a string: the first one counts and the page works. (Task 4)
- "l'Église" typed with a straight apostrophe finds the curly "l’Église" in the text, and the other way round. (Task 1)
- Next.js does not cache an answer above 2 MB. Some articles are over 35,000 characters, so texts are asked for 25 at a time, not 100. (Task 2)
- Switching language on a results page keeps the query. (Task 3)

---

### Task 1: Matching

**Files:**

- Create: `lib/blog-search.ts`, `lib/blog-search.test.ts`

**Interfaces:**

- Consumes: `FeedEntry` from `lib/blog-list.ts`; `decodeEntities`.
- Produces: `queryWords(query: string): string[]`, normalized words.
- Produces: `htmlToText(html: string): string`, for matching only, never rendered.
- Produces: `searchEntries(entries: FeedEntry[], query: string, texts: Map<FeedEntry, string>): FeedEntry[]`; keeps the order of `entries` within each group.

- [x] **Step 1: Write failing tests**
  - `queryWords('  Comunità, OPEN-source ')` is `['comunita', 'open', 'source']`; `queryWords('"?!"')` is `[]`; `queryWords("l'Église")` equals `queryWords('l’Église')`.
  - `htmlToText('<p>One</p><p>t<b>w</b>o &amp; three</p>')`, split into words, gives `one`, `two`, `three`.
  - Each of title, excerpt, byline name, tag name, Substack section and text finds an entry on its own.
  - Words may match in different places (`quesnelle tools`: author and title). One unmatched word rules the entry out.
  - `build` finds "Builders"; `uild` does not.
  - An entry with all words in its title comes before a newer one that matches in its text; within each group newest stays first.
  - A query without words gives `[]`. An entry missing from `texts` is still found by title.
- [x] **Step 2: Run** `npm test`. Expected: FAIL, module not found.
- [x] **Step 3: Implement.** Normalize with `normalize('NFD')`, drop `\p{M}`, lowercase, split on `/[^\p{L}\p{N}]+/u`. In `htmlToText`, inline tags (`a b strong em i span code mark sub sup`) disappear and every other tag becomes a space, so words neither split nor join; then decode entities.
- [x] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: PASS.
- [x] **Step 5: Commit** `feat: match blog articles to a search`

### Task 2: Full text of both sources

**Files:**

- Modify: `lib/wordpress/{queries,api}.ts`, `lib/substack.ts`, `lib/blog-search.ts`, and their tests

**Interfaces:**

- Consumes: `searchEntries`, `htmlToText` (Task 1).
- Produces: `getPostContents(locale: string): Promise<Map<string, string>>`, WordPress slug to HTML; empty on any error.
- Produces: `getSubstackContents(posts: SubstackPost[]): Promise<Map<string, string>>`, post URL to HTML; leaves out those it cannot read.
- Produces: `searchBlog(locale: string, query: string): Promise<FeedEntry[]>`.

- [x] **Step 1: Write failing tests**
  - `getPostContents('it')` asks with `language: 'IT'`, 25 at a time, follows `pageInfo`, and gives an empty map when the request fails.
  - `getSubstackContents` asks for `/api/v1/posts/{slug}`, with the slug from the post's URL, `revalidate: 86400` and the User-Agent; a 404, a stalled request or a missing `body_html` leaves out only that post; with 12 posts, never more than 5 requests are open at once.
  - `searchBlog` finds a word that is only in a WordPress text, and one only in a Substack text; with both text requests failing it still finds titles; a hidden WordPress article whose text matches is not returned; a query without words asks neither site.
- [x] **Step 2: Run** `npm test`. Expected: the new tests fail.
- [x] **Step 3: Implement.** `GET_POST_CONTENTS` asks for `slug` and `content` only, `first: 25`, through `wpQueryAllNodes`. `substackInit` takes the refresh time as a parameter (3600 as now, 86400 for texts). One 8-second deadline covers all the texts; what was not read in time is tried by the next search.
- [x] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: PASS.
- [x] **Step 5: Commit** `feat: search the full text of both sources`

### Task 3: Search box

**Files:**

- Create: `components/blog/SearchBox.tsx`, `components/blog/SearchBox.test.tsx`
- Modify: `src/i18n/navigation.ts` (also export `getPathname`), `components/LanguageSwitcher.tsx`, `components/sections/PageRenderer.tsx`, `app/[lang]/blog/page/[page]/page.tsx`, `app/[lang]/blog/all/page.tsx`, `messages/*.json`, and tests

**Interfaces:**

- Produces: `SearchBox({ locale, query }: { locale: string; query?: string })`, a Server Component.

New messages, in `blog`:

| Key              | en                    | it                           | es                        | fr                           | pt                         | de                       |
| ---------------- | --------------------- | ---------------------------- | ------------------------- | ---------------------------- | -------------------------- | ------------------------ |
| `searchArticles` | Search articles       | Cerca negli articoli         | Buscar artículos          | Rechercher des articles      | Pesquisar artigos          | Artikel durchsuchen      |
| `searchButton`   | Search                | Cerca                        | Buscar                    | Rechercher                   | Pesquisar                  | Suchen                   |
| `resultsFor`     | Results for “{query}” | Risultati per «{query}»      | Resultados para «{query}» | Résultats pour « {query} »   | Resultados para «{query}»  | Ergebnisse für „{query}“ |
| `noResults`      | No articles match.    | Nessun articolo corrisponde. | Ningún artículo coincide. | Aucun article ne correspond. | Nenhum artigo corresponde. | Keine passenden Artikel. |

- [x] **Step 1: Write failing tests**
  - The form has `role="search"`, method GET and action `/blog/search` in English, `/it/blog/search` in Italian; its input is `type="search"`, `name="q"`, `maxLength` 200, labelled `searchArticles`, and shows `query`.
  - Page 1 from `PageRenderer`, `/blog/page/2` and `/blog/all` each have one box.
  - The language switcher on `/blog/search?q=tools` goes to `/blog/search?q=tools` in the new language; on any other page it drops the query as today.
- [x] **Step 2: Run** `npm test`. Expected: FAIL.
- [x] **Step 3: Implement.** A plain `<form>`. The switcher reads `window.location.search` when clicked, so static pages stay static.
- [x] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: PASS.
- [x] **Step 5: Commit** `feat: add a search box to the blog pages`

### Task 4: Results page

**Files:**

- Create: `app/[lang]/blog/search/page.tsx`, `app/[lang]/blog/search/page.test.ts`

**Interfaces:**

- Consumes: `searchBlog`, `queryWords`, `SearchBox`, `BlogFeed`.

- [x] **Step 1: Write failing tests**
  - `q=tools` shows the box filled in, the heading `resultsFor` and the cards; in Italian, Substack cards carry "In English".
  - No `q`, an empty one, and `?!` show the heading `searchArticles` and the box, with no message and no search.
  - No results shows `noResults` and a link to `/blog/all`.
  - `q` given twice uses the first. A 300-character `q` is searched and shown as its first 200.
  - Metadata has `robots: { index: false, follow: true }`.
- [x] **Step 2: Run** `npm test`. Expected: FAIL, module not found.
- [x] **Step 3: Implement**, laid out like the tag page.
- [x] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run build`. Expected: all pass; the build lists the Blog page's route as it does on `main`, and only `/[lang]/blog/search` is new.
- [x] **Step 5: Commit** `feat: add the blog search results page`

### Task 5: Check in a browser and document

- [x] **Step 1:** With live content, in English and Italian, at 375px and 1280px: search for a word only in a WordPress text, one only in a Substack text, an author, an accented word without its accent, and nonsense. Repeat one with JavaScript off. Switch language on a results page.
- [x] **Step 2:** Count requests: a second search within a minute asks neither WordPress nor Substack for article texts.
- [x] **Step 3:** Describe `lib/blog-search.ts` in `AGENTS.md`.
- [x] **Step 4: Commit** `docs: describe blog search`, then push and open the pull request.

## Known limits

- Word beginnings only: no typo correction, synonyms or word stems ("families" does not find "family").
- A change to a Substack post's text can take a day to be found. Its title, subtitle and tags follow within the hour.
- The full texts of at most 500 WordPress articles per language are read; any beyond that are found by the rest.
- The whole list is matched on each search. That suits hundreds of articles, not tens of thousands.
