# Blog Pages and Index (Step 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every article, WordPress or Substack, is reachable from the Blog page through "See more" pages and an All articles index.

**Architecture:** `lib/blog-list.ts` builds one complete, date-ordered list from all WordPress posts and all Substack posts (from Substack's archive API, with RSS as fallback), and has pure helpers to page it and group it by month. The Blog page, `/blog/page/[page]` and `/blog/all` are server-rendered views of that list. No client JavaScript.

**Tech Stack:** Next.js App Router (read `node_modules/next/dist/docs/` first, see `AGENTS.md`), next-intl, WPGraphQL, Tailwind v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-blog-navigation-design.md`. This plan is delivery step 1 only. Authors, tags and search, including the search boxes drawn in the spec, come in later plans.

## Global Constraints

- No "archive", "older", "newer" or "past articles" in interface text or URLs. (Code may say "archive" for Substack's API.)
- A Substack outage must never hide WordPress articles.
- An article marked "hide from blog" appears in no view, and is removed before the list is cut into pages.
- Max Posts is the number of articles per page, 6 when unset.
- Substack requests keep the hourly refresh (`revalidate: 3600`), one 8-second deadline and the User-Agent.
- The shared CMS page route (`app/[lang]/[[...slug]]/page.tsx`) must not read query parameters.
- Links back to the Blog page use its real per-language path (`/blog-2` in Italian): `localizeHref('/blog', await getLocalizedPagePaths(lang))`.
- Substack entries link out to Substack; on non-English pages they carry the existing `blog.inEnglish` label.
- New interface text goes in all six `messages/*.json` files.
- Dates are grouped and shown by UTC day (the WordPress site runs on UTC).
- Components are server components. Do not stage `.serena/`, `.codacy/`, `.playwright-mcp/` or `.semgrep/`.

## Review Focus

1. Max Posts set to 0, a negative number or left empty: 6 per page, never a crash or endless pages (Task 2).
2. The article count is an exact multiple of the page size: no "See more" or "Next" leading to an empty page (Tasks 2, 3).
3. Hand-typed addresses such as `/blog/page/abc`, `/0`, `/02` or `/999`: 404, not an error page (Task 3).
4. Substack's archive repeats a post across two of its pages because one was published in between: it is listed once (Task 1).
5. An entry with no usable date: it sorts last on the cards and is left out of the index, without breaking either (Task 2).

## File Structure

| File                                         | Responsibility                                  |
| -------------------------------------------- | ----------------------------------------------- |
| `lib/substack.ts`                            | Read all Substack posts; no longer merges       |
| `lib/blog-list.ts` (new)                     | The combined list, paging, grouping by month    |
| `lib/wordpress/api.ts`, `queries.ts`         | `getPosts` returns every visible post           |
| `components/blog/BlogNav.tsx` (new)          | "See more", Previous/Next, links into the index |
| `components/blog/ArticleIndex.tsx` (new)     | Year and month list of articles                 |
| `app/[lang]/blog/page/[page]/page.tsx` (new) | Pages 2 and up                                  |
| `app/[lang]/blog/all/page.tsx` (new)         | The index page                                  |
| `components/sections/PageRenderer.tsx`       | Blog template shows page 1 of the list          |

---

### Task 1: Read every Substack post from the archive API

**Files:**

- Modify: `lib/substack.ts`
- Test: `lib/substack.test.ts`

**Interfaces:**

- Produces: `getSubstackPosts(): Promise<SubstackPost[]>` (unchanged signature, now complete); `SubstackArchivePage` becomes `{ posts: SubstackPost[]; nextCursor: string | null }`. `SubstackPost` is unchanged.

- [ ] **Step 1: Write the failing tests**

Replace the `sections` assertions in `describe('parseSubstackArchive')` with:

```ts
const archivePost = (over: Record<string, unknown> = {}) => ({
  title: "A Community, Not a Product",
  subtitle: " What the Foundation is building ",
  canonical_url: postUrl,
  post_date: "2026-12-01T19:20:32.154Z",
  cover_image: "https://substackcdn.com/image/fetch/x.jpeg",
  section_name: "Foundation Updates",
  publishedBylines: [{ name: "Stephanie Quesnelle" }],
  ...over,
});

it("reads the fields a card needs", () => {
  const page = parseSubstackArchive({
    posts: [archivePost()],
    nextCursor: "abc==",
  });
  expect(page).toEqual({
    posts: [
      {
        title: "A Community, Not a Product",
        excerpt: "What the Foundation is building",
        url: postUrl,
        author: "Stephanie Quesnelle",
        date: "2026-12-01T19:20:32.154Z",
        image: "https://substackcdn.com/image/fetch/x.jpeg",
        section: "Foundation Updates",
      },
    ],
    nextCursor: "abc==",
  });
});
```

Add one test for each of these, with `archivePost(...)` inputs:

- two bylines `Ann`, `Ben` → `author` is `'Ann, Ben'`; no bylines → `''`
- `subtitle: null, description: 'D'` → `excerpt` is `'D'`; both missing → `''`
- blank `section_name` → `section` is `null`
- `cover_image: 'https://tracker.example/p.gif'` → `image` is `null`
- skipped: no title, `post_date: 'soon'`, `canonical_url: 'https://evil.example/p/x'`, `canonical_url: 42`, `null`, `'nonsense'`
- a bare array is accepted; non-archives (`null`, `'x'`, `7`, `{}`, `{ posts: 'x' }`) give `{ posts: [], nextCursor: null }`

In `describe('getSubstackPosts')`, keep the revalidation, deadline and total-failure tests, and replace the section ones with:

- `'lists posts the RSS feed no longer carries'`: the archive returns the feed's post and `/p/first-post`; both are returned.
- `'follows the cursor, up to a cap'`: a cursor that never ends stops after 20 archive requests.
- `'lists a post once when two archive pages repeat it'`: the same `postUrl` on both pages gives length 1.
- `'keeps earlier archive pages when a later one fails'`: page 1 has `postUrl`, page 2 is a 500; result is `[postUrl]`.
- `'falls back to the RSS feed when the archive fails'`: for a rejected request, a 429, and an HTML body, the feed's post is returned with `section` `null`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run lib/substack.test.ts`
Expected: FAIL (`page.posts` undefined, cap is 4).

- [ ] **Step 3: Implement**

- `parseSubstackArchive` builds posts. Apply the same rules as the feed parser: non-empty title, URL starting `${SUBSTACK_URL}/p/`, valid date as ISO. Extract the image host check from `coverImage` into `substackImage(url: string): string | null` and use it in both parsers.
- `ARCHIVE_MAX_PAGES` becomes 20.
- `readSections` becomes `readArchive(signal: AbortSignal): Promise<SubstackPost[]>`, deduplicating by `url` and keeping pages read before a failure.
- `getSubstackPosts` requests both **in parallel** under the single deadline, and returns the archive's posts when there are any, else the feed's. They stay parallel because a stalled archive would otherwise use up the deadline before the fallback starts.
- Update the doc comments that describe the archive as only the source of sections.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run lib/substack.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/substack.ts lib/substack.test.ts
git commit -m "feat: list every Substack post, not only those in the RSS feed"
```

---

### Task 2: One complete list, paged and grouped

**Files:**

- Create: `lib/blog-list.ts`, `lib/blog-list.test.ts`
- Modify: `lib/substack.ts` (move out `FeedEntry`, `mergeFeed`, `wordPressInstant`), `lib/substack.test.ts` (move out the `mergeFeed` tests), `lib/wordpress/queries.ts` (`POST_CARD_FIELDS`, `GET_POSTS`), `lib/wordpress/api.ts` (`getPosts`), `lib/wordpress/types.ts`, `components/sections/BlogFeed.tsx` (type import), `components/sections/PageRenderer.tsx`, `app/[lang]/[[...slug]]/page.tsx`
- Test: `lib/wordpress/api.test.ts`, `components/sections/PageRenderer.test.tsx`

**Interfaces:**

- Consumes: `getSubstackPosts()` from Task 1.
- Produces:
  - `getPosts(locale: string, options?: FetchOptions): Promise<WPPost[]>`: every visible post; the `count` parameter is gone
  - in `lib/blog-list.ts`:

```ts
export type FeedEntry =
  { kind: "wp"; post: WPPost } | { kind: "substack"; post: SubstackPost };
export function mergeFeed(
  posts: WPPost[],
  substack: SubstackPost[],
): FeedEntry[];
export function getBlogEntries(locale: string): Promise<FeedEntry[]>;
/** Max Posts, or 6 when it is not a positive whole number. */
export function blogPageSize(page: WPPage | null): number;
export interface EntryPage {
  entries: FeedEntry[];
  page: number;
  totalPages: number;
}
/** Null when `page` is past the end; page 1 always exists, even empty. */
export function paginate(
  entries: FeedEntry[],
  page: number,
  size: number,
): EntryPage | null;
/** Publication time, or null when the entry has no usable date. */
export function entryDate(entry: FeedEntry): Date | null;
export interface YearGroup {
  year: number;
  months: { month: number; entries: FeedEntry[] }[];
}
/** Newest first; `month` is 1-12, UTC; undated entries are left out. */
export function groupByMonth(entries: FeedEntry[]): YearGroup[];
```

- `PageRenderer` prop `blogEntries?: FeedEntry[]` (the whole list), replacing `posts` and `substackPosts`

- [ ] **Step 1: Write the failing tests**

`lib/blog-list.test.ts`. Move the two `mergeFeed` tests here, dropping the limit argument and expecting every entry. Add:

```ts
const wp = (slug: string, date: string | null) =>
  ({ kind: "wp", post: { slug, date } }) as FeedEntry;
const nine = Array.from({ length: 9 }, (_, i) =>
  wp(`p${i}`, "2026-06-06T00:00:00"),
);

describe("paginate", () => {
  it("cuts the list into pages", () => {
    expect(paginate(nine, 1, 6)?.entries).toHaveLength(6);
    expect(paginate(nine, 2, 6)).toMatchObject({ page: 2, totalPages: 2 });
    expect(paginate(nine, 2, 6)?.entries).toHaveLength(3);
  });
  it("has no empty last page on an exact multiple", () => {
    expect(paginate(nine, 1, 9)?.totalPages).toBe(1);
    expect(paginate(nine, 2, 9)).toBeNull();
  });
  it("keeps page 1 of an empty list", () => {
    expect(paginate([], 1, 6)).toEqual({ entries: [], page: 1, totalPages: 1 });
  });
});

describe("blogPageSize", () => {
  it.each([
    [9, 9],
    [0, 6],
    [-3, 6],
    [2.5, 6],
    [null, 6],
  ])("%s → %s", (max, size) => {
    expect(blogPageSize({ blogFields: { maxPosts: max } } as WPPage)).toBe(
      size,
    );
  });
  it("is 6 without a page", () => expect(blogPageSize(null)).toBe(6));
});

describe("groupByMonth", () => {
  it("groups by UTC year and month, newest first, skipping undated entries", () => {
    const groups = groupByMonth(
      mergeFeed(
        [
          { slug: "feb", dateGmt: "2026-02-15T15:56:54" },
          { slug: "none", date: null },
          { slug: "jan", dateGmt: "2027-01-01T00:30:00" },
        ] as WPPost[],
        [{ url: "s", date: "2026-12-31T23:30:00.000Z" }] as SubstackPost[],
      ),
    );
    expect(groups.map((y) => [y.year, y.months.map((m) => m.month)])).toEqual([
      [2027, [1]],
      [2026, [12, 2]],
    ]);
  });
});
```

Test `getBlogEntries` with `getPosts` and `getSubstackPosts` mocked: it passes the locale to `getPosts`, and returns the WordPress posts when Substack yields `[]`.

`lib/wordpress/api.test.ts`, `describe('getPosts')`: change the calls to the new signature, replace the count test with `'follows pageInfo past the first 100 posts'` (two mocked responses with `pageInfo`; both pages returned; second call's variables have `after: 'cursor-1'`, both have `language: 'IT'`), and keep the hidden and failure tests.

`PageRenderer.test.tsx`: pass `blogEntries: mergeFeed([wpPost], [substack])` in place of `posts` and `substackPosts`. Add `'shows only the first page of entries'`: `maxPosts: 1` with two entries renders one `article`.

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run lib/blog-list.test.ts lib/wordpress/api.test.ts components/sections/PageRenderer.test.tsx`
Expected: FAIL (`./blog-list` not found).

- [ ] **Step 3: Implement**

- `GET_POSTS` takes `$after`, uses `first: 100` and selects `pageInfo { hasNextPage endCursor }`, like `GET_EVENTS`. `getPosts` uses `wpQueryAllNodes`, then filters hidden posts.
- Drop `content` from `POST_CARD_FIELDS`. The cards show `excerpt`, and Next.js will not cache a response over 2 MB, which 100 full articles could reach. Make `WPPost.content` optional and fix any type error this shows up.
- Undated entries sort last, as today (`|| 0`).
- The CMS page route fetches `getBlogEntries(lang)` for the Blog template only. The Home template fetched posts it never showed; drop that fetch.
- `renderBlog` shows `paginate(blogEntries, 1, blogPageSize(page))`.

- [ ] **Step 4: Run the tests, types and lint**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add lib components/sections 'app/[lang]/[[...slug]]/page.tsx'
git commit -m "feat: build the blog from one complete list of articles"
```

---

### Task 3: "See more" and the further pages

**Files:**

- Create: `components/blog/BlogNav.tsx`, `components/blog/BlogNav.test.tsx`, `app/[lang]/blog/page/[page]/page.tsx`, `app/[lang]/blog/page/[page]/page.test.ts`
- Modify: `components/sections/PageRenderer.tsx` (`renderBlog`), `src/i18n/navigation.ts` (also export `permanentRedirect`), `messages/{en,it,es,fr,pt,de}.json`
- Test: `components/sections/PageRenderer.test.tsx`

**Interfaces:**

- Consumes: `getBlogEntries`, `blogPageSize`, `paginate`, `groupByMonth` from Task 2; `getPage('blog', lang)`; `localizeHref`, `getLocalizedPagePaths`.
- Produces: `BlogNav({ page, totalPages, years, blogPath }: { page: number; totalPages: number; years: number[]; blogPath: string }): Promise<ReactElement>`; the message keys below, used again in Task 4.

- [ ] **Step 1: Add the messages to the `blog` object of each file**

| Key            | en                     | it                       | es                       | fr                      | pt                       | de                       |
| -------------- | ---------------------- | ------------------------ | ------------------------ | ----------------------- | ------------------------ | ------------------------ |
| `seeMore`      | See more               | Mostra altri             | Ver más                  | Voir plus               | Ver mais                 | Mehr anzeigen            |
| `allArticles`  | All articles           | Tutti gli articoli       | Todos los artículos      | Tous les articles       | Todos os artigos         | Alle Artikel             |
| `jumpTo`       | Jump to                | Vai a                    | Ir a                     | Aller à                 | Ir para                  | Springe zu               |
| `previousPage` | Previous               | Precedente               | Anterior                 | Précédente              | Anterior                 | Zurück                   |
| `nextPage`     | Next                   | Successiva               | Siguiente                | Suivante                | Próxima                  | Weiter                   |
| `pageOf`       | Page {page} of {total} | Pagina {page} di {total} | Página {page} de {total} | Page {page} sur {total} | Página {page} de {total} | Seite {page} von {total} |
| `pagination`   | Blog pages             | Pagine del blog          | Páginas del blog         | Pages du blog           | Páginas do blog          | Blogseiten               |

- [ ] **Step 2: Write the failing tests**

`BlogNav.test.tsx` (mock `getTranslations` and `Link` as `PageRenderer.test.tsx` does; render `await BlogNav({...})` with `renderDom`; `hrefs` is the list of `a[href]` values):

| Case                                                     | Expected `hrefs`                                                |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| page 1 of 2, years `[2027, 2026]`, `blogPath: '/blog-2'` | `/blog/page/2`, `/blog/all`, `/blog/all#2027`, `/blog/all#2026` |
| page 1 of 1, years `[2026]`                              | `/blog/all`, `/blog/all#2026` (no `seeMore` text)               |
| page 2 of 3, `blogPath: '/blog-2'`                       | `/blog-2`, `/blog/page/3`                                       |
| page 3 of 3                                              | `/blog/page/2`                                                  |

Also assert that pages 2 and up sit in a `nav` whose `aria-label` is `pagination` and show `pageOf`.

`page.test.ts` for the route. Mock `notFound` and `permanentRedirect` to throw distinct errors, and mock the data functions (7 entries, size 6):

- `'abc'`, `'0'`, `'02'`, `'-1'`, `'1e3'`, `'3'`, `'999'` → `notFound`
- `'1'` with `lang: 'it'` → `permanentRedirect({ href: '/blog-2', locale: 'it' })`
- `'2'` → resolves; `generateMetadata` gives canonical `https://catholicdigitalcommons.org/it/blog/page/2` for `it` and a title containing `pageOf`

`PageRenderer.test.tsx`: two entries with `maxPosts: 1` show a link to `/blog/page/2`; with `maxPosts: 2` they do not.

- [ ] **Step 3: Run the tests to see them fail**

Run: `npx vitest run components/blog 'app/[lang]/blog' components/sections/PageRenderer.test.tsx`
Expected: FAIL (modules not found).

- [ ] **Step 4: Implement**

- `BlogNav`: on page 1, "See more" (only when `totalPages > 1`) as a centred `cdcf-btn-secondary` link, then one line "All articles: 2027 · 2026", where the words link to `/blog/all` and each year to its anchor. On later pages, "← Previous", "Page 2 of 3", "Next →"; Previous on page 2 goes to `blogPath`.
- `renderBlog`: `BlogNav` goes between `BlogFeed` and `NewsletterSignup`, with years from `groupByMonth`.
- The route accepts only `/^[1-9]\d*$/`. It shows an `h1` with the Blog page's WordPress title (falling back to "Blog"), then `BlogFeed` with the same `substackLabels` as `renderBlog`, then `BlogNav`. No hero, events or newsletter box. Start with `setRequestLocale(lang)`.
- Metadata title is `{page title} – {pageOf}`; canonical is the page's own URL with its locale prefix (none for `en`).

- [ ] **Step 5: Run everything**

Run: `npm test && npx tsc --noEmit && npm run lint`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add components src/i18n/navigation.ts messages 'app/[lang]/blog/page'
git commit -m "feat: add See more and further pages to the blog"
```

---

### Task 4: The All articles index

**Files:**

- Create: `components/blog/ArticleIndex.tsx`, `components/blog/ArticleIndex.test.tsx`, `app/[lang]/blog/all/page.tsx`
- Modify: `app/api/sitemap/[lang]/route.ts`, `AGENTS.md` (the `lib/substack.ts` bullet)

**Interfaces:**

- Consumes: `getBlogEntries`, `groupByMonth`, `entryDate`, `YearGroup` from Task 2; messages from Task 3; existing `authors.noArticles`, `blog.substackBadge`, `blog.inEnglish`.
- Produces: `ArticleIndex({ years, locale }: { years: YearGroup[]; locale: string }): Promise<ReactElement>`.

- [ ] **Step 1: Write the failing tests**

`ArticleIndex.test.tsx`, same mocks as `BlogNav.test.tsx`, with a WordPress article dated 2027-01-03 by "Ann Lee", a Substack post dated 2026-12-15 and a WordPress article dated 2026-06-06:

- "Jump to" links are `#2027`, `#2026`
- ids `2027`, `2027-01`, `2026`, `2026-12`, `2026-06` exist in that document order; years are `h2`, months `h3`
- with `locale: 'it'`, the month headings are `gennaio`, `dicembre`, `giugno`
- the WordPress title links to `/blog/{slug}`; the Substack title links to its Substack URL and its row contains `substackBadge`
- the Substack row contains `inEnglish` for `it` and not for `en`
- each row has a `time` with `dateTime` `2027-01-03` and text `3`, and the author's name
- a WordPress article with `author: null` renders without an author
- `years: []` renders `noArticles` and no "Jump to"

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run components/blog/ArticleIndex.test.tsx`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

- Month names: `Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' })`. Days are UTC too.
- Headings carry the ids and `scroll-mt-24`, so the sticky header does not cover them.
- Each month is a `ul`. A row is day, title, author, source; below the `sm` breakpoint, author and source move under the title.
- The page: `setRequestLocale`, `h1` from `blog.allArticles`, then `ArticleIndex` with `groupByMonth(await getBlogEntries(lang))`. Metadata title is the same text; canonical is the locale's own `/blog/all`.
- Sitemap: one `urlEntry` for `/blog/all` next to the `/blog/authors` one, `'weekly'`, priority `0.5`.
- `AGENTS.md`: `lib/substack.ts` now reads Substack's archive API with RSS as fallback. Add a `lib/blog-list.ts` bullet: the combined list behind the Blog page, `/blog/page/N` and `/blog/all`; Max Posts is articles per page.

- [ ] **Step 4: Run every check**

Run: `npm test && npm run lint && npm run lint:biome && npm run format:check && npm run lint:md && npm run build`
Expected: all pass; the build lists `/[lang]/blog/all` and `/[lang]/blog/page/[page]`.

- [ ] **Step 5: Look at it in a browser**

Start the local stack and `npm run dev`. At desktop and phone widths check `/blog`, `/it/blog-2`, `/blog/page/2` (lower Max Posts locally if there is only one page), `/blog/page/1` and `/it/blog/page/1` (redirects), `/blog/page/999` (404), `/blog/all`, `/it/blog/all#2026` (heading not hidden by the header), and `/api/sitemap/en` (has `/blog/all`).

- [ ] **Step 6: Commit, push and open the pull request**

```bash
git add components/blog 'app/[lang]/blog/all' app/api/sitemap AGENTS.md
git commit -m "feat: add an index of all articles"
git push -u origin feat/blog-navigation
```

Open the pull request against `main`. It is frontend only, so a staging deploy shows all of it.
