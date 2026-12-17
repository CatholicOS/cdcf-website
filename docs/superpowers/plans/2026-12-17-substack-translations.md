# Substack Articles in Every Language: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring each public Substack post into WordPress once a day and publish it, translated automatically, in the languages it was not written in.

**Architecture:** A `cdcf/v1` endpoint reads Substack, stores each post as an ordinary article with its Substack address in a `substack_url` field, and queues translations through the existing pipeline. The website uses that field to list the translation in place of the Substack card, and to name Substack as the canonical address of the original. A scheduled GitHub Actions workflow calls the endpoint.

**Tech Stack:** WordPress theme (PHP 8.3, ACF, Polylang, PHPUnit + Brain Monkey), Next.js App Router, next-intl, WPGraphQL, Vitest, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-17-substack-translations-design.md`

## Delivery

1. **Pull request 1, WordPress:** Tasks 1 to 4. Deployed to production first. It changes nothing readers see, because nothing calls the endpoint yet.
2. **Pull request 2, website and daily run:** Tasks 5 to 8. Its queries need `substackUrl`, which WPGraphQL rejects while the field does not exist.
3. After both are live: the first run, then the checks in Task 8.

## Global Constraints

- Only posts with `audience` `everyone`, written in one of `en it es fr pt de`.
- A post is known by its `canonical_url`. Running twice creates nothing twice.
- The author is the WordPress user with the byline's handle; with several bylines, the first that has a user. No user: not imported, and reported.
- Translations publish automatically. Reviewed ones (`translation_reviewed`) are never overwritten.
- Our copy of the original has Substack as canonical, no `noindex`, and appears in no list, sitemap or `hreflang`. Each translation is its own canonical.
- Code is not translated.
- A failed request to Substack changes nothing already stored.
- Every `cdcf/v1` field declares its `sanitize_callback` at registration. New PHP files start with `defined('ABSPATH') || exit;`.
- Requests to Substack send the website's User-Agent, `CatholicDigitalCommons-website (+https://catholicdigitalcommons.org)`.
- New text goes in all six `messages/*.json` files.
- Codacy rejects `md5`, JSX prop spreading, HTML-looking strings in JS tests, and variables in `console.error` templates.
- Read `node_modules/next/dist/docs/` before changing Next.js code.

## Decisions made while planning

- **Edits are looked for in the 25 newest posts**, about six months at today's pace. The archive says nothing about changed text, so each post has to be read in full, and reading all of them daily would grow without limit. Posts not yet imported are found however old they are.
- **At most 10 new posts per run**, because copying cover images is slow. The rest follow on the next run, and the result says how many.
- **An editor can withdraw an imported article** by setting it to draft or moving it to the trash. The import leaves it alone while it is there.
- **Translations take the original's date.** Today a translation is dated when it is made, which would put old posts at the top of the blog. This also applies to future translations of WordPress articles.
- **The `Link` header is removed from article pages.** next-intl puts the same slug under every language there, but slugs differ by language. The sitemap already has the right addresses.

## Review Focus

- Code with backslashes (`\n`, `C:\dir`): WordPress strips them on saving unless the text is slashed first, in the original and the translations. (Tasks 1, 3)
- A run that stops halfway (timeout, crash) leaves a post without translations: the next run must finish it, not skip or duplicate it. (Task 3)
- The AI drops a code block's placeholder: the job must fail and retry, not publish an article with its code missing. (Task 1)
- A translation exists but its Substack original is hidden or unreadable: lists still show the translation, once. (Task 6)
- A tag that only the Substack card had in a language: its tag page must not be in the sitemap when it would be empty. (Task 6)

---

## Pull request 1: WordPress

### Task 1: Translations keep the original's date and code

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/translation.php`, `includes/handlers/translate.php`, `includes/handlers/translate-all.php`
- Test: `tests/ProcessTranslationTest.php`, `tests/TranslateHandlerTest.php`, `tests/TranslateAllHandlerTest.php`

**Interfaces:**

- Produces: `cdcf_hold_code_blocks(string $html): array{0: string, 1: list<string>}`; each `<pre>…</pre>` becomes `<pre>CDCF_CODE_0</pre>`, numbered from 0.
- Produces: `cdcf_restore_code_blocks(string $html, array $blocks): ?string`; null when a placeholder is missing or repeated.
- Produces: `cdcf_translation_dates(WP_Post $source): array`; `post_date` and `post_date_gmt` of a published source of type `post`, otherwise `[]`.

- [x] **Step 1: Write the failing tests**
  - `test_code_blocks_are_held_and_restored`: for `<p>a</p><pre><code>x = "\n"</code></pre>`, the held text has no `x =`, and restoring gives the input back exactly.
  - `test_a_missing_code_placeholder_is_an_error`: restoring `<p>a</p>` with one block gives null; `cdcf_process_translation` returns `WP_Error` `code_block_lost`, marks the translation failed, and does not call `wp_update_post`.
  - `test_backslashes_survive`: the content given to `wp_update_post` is slashed (`C:\\\\dir` in the source arrives as `wp_slash` output).
  - `test_a_translation_takes_the_date_of_a_published_article`, in both handler tests: `wp_insert_post` receives the source's `post_date` and `post_date_gmt`; not for a draft source, nor for a `project`.
- [x] **Step 2: Run them.** `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter 'ProcessTranslation|TranslateHandler|TranslateAll'`. Expected: the new tests fail.
- [x] **Step 3: Implement.** Hold the blocks in `post_content` before chunking, restore them before `wp_kses_post`. Slash the array passed to `wp_update_post`.
- [x] **Step 4: Run the whole theme suite.** Expected: PASS.
- [x] **Step 5: Commit** `fix: translations keep the original's date and code`.

### Task 2: Read and clean a Substack post

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/substack/source.php`, `tests/SubstackSourceTest.php`, `tests/fixtures/substack/` (one real post of each kind: subscribe forms, code, images)
- Modify: `functions.php`, `tests/bootstrap.php`

**Interfaces:**

- Produces: `cdcf_substack_archive(): array|WP_Error`; every public post, newest first, as `['url', 'slug', 'title', 'subtitle', 'date', 'language', 'cover', 'handles' => list<string>, 'tags' => list<array{name, slug}>]`. 25 per request, following `nextCursor`, 20 requests at most. Any failed request gives `WP_Error`.
- Produces: `cdcf_substack_body(string $slug): string|WP_Error`; the cleaned text.
- Produces: `cdcf_clean_substack_html(string $html): string`.
- Produces: `cdcf_substack_fingerprint(string $title, string $subtitle, string $html): string`; SHA-256, with each image address reduced to the original file it names.

- [x] **Step 1: Write the failing tests**
  - Archive: two pages are joined; a post with `audience` `only_paid` is left out; hidden tags are left out; a URL not under `https://catholicdigitalcommons.substack.com/p/` is left out; HTTP 500 on page 2 gives `WP_Error`, not half a list.
  - Body: a slug other than `[\w-]+` is refused without a request.
  - Cleaning, on the fixtures: no `form`, `input`, `button`, `svg`, `script`, `style`, `subscription-widget` or "Type your email" is left, nor any `class` or `data-` attribute; every paragraph, heading, list item, link and `<pre>` outside the widgets is; an image becomes `<figure><img src alt><figcaption>`, without the link around it; `’`, `“` and `é` are intact; an `iframe` becomes a link to its address; a footnote keeps its `id` and its link.
  - Fingerprint: the same for two sizes of one image, different when one word changes.
- [x] **Step 2: Run them.** `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter SubstackSource`. Expected: FAIL, functions not defined.
- [x] **Step 3: Implement** with `wp_remote_get` (15 s) and `DOMDocument`, reading the text as UTF-8; finish with `wp_kses_post(cdcf_protect_fragment_anchors(…))`.
- [x] **Step 4: Run them.** Expected: PASS.
- [x] **Step 5: Compare with the live posts.** A throwaway script cleans all four and lists any paragraph present on Substack and missing from the result. Expected: only subscribe texts. Fetch each twice: the fingerprints are equal.
- [x] **Step 6: Commit** `feat: read and clean Substack posts`.

### Task 3: Store posts and queue their translations

**Files:**

- Create: `includes/substack/import.php`, `tests/SubstackImportTest.php`
- Modify: `functions.php` (field in `group_post_settings`), `tests/bootstrap.php`

**Interfaces:**

- Consumes: everything Task 2 produces; `cdcf_enqueue_post_translation()`, `cdcf_translation_status_get()`.
- Produces: the ACF field `substack_url` (type `url`, key `field_substack_url`, read-only, `show_in_graphql`), in GraphQL as `postSettings.substackUrl`. The translation job already copies it to translations, because `url` is not a translated type.
- Produces: `cdcf_import_substack(): array|WP_Error`, returning `['imported' => list<url>, 'updated' => list<url>, 'queued' => list<'it:url'>, 'waiting' => list<{url, reason}>, 'reviewed' => list<'it:url'>, 'remaining' => int, 'errors' => list<string>]`.
- Post meta `_cdcf_substack_fingerprint`: written last. A stored post without it is unfinished.

Order for a new post: insert as draft (slashed, with date, author and subtitle as excerpt), language, `substack_url`, tags, cover, publish, queue five translations, fingerprint.

- [x] **Step 1: Write the failing tests**
  - A new post is stored with its date, author, language, excerpt, `substack_url` and tags, published, and queued for the five other languages.
  - A second run with the same text inserts, updates and queues nothing.
  - An unfinished post is completed without a second `wp_insert_post`.
  - No user with the handle: nothing stored, `waiting` names the handle. Two bylines, only the second with a user: that user is the author. Two users with one handle: the lowest ID.
  - Language `nl`: `waiting`.
  - Changed text: the original is updated and translations queued again, except a reviewed one, which is listed in `reviewed`.
  - A translation whose status is `failed`, or that does not exist, is queued again; one that is `enqueued` or `processing` is not.
  - A finished post set to draft or in the trash is not touched.
  - A tag: an existing tag with the same slug is used, in the post's language; a new one is created with Substack's name and slug.
  - A cover from a host outside `substackcdn.com`, `substack-post-media.s3.amazonaws.com` and `images.unsplash.com` is not fetched; a failed cover is an entry in `errors`, and the post is still published.
  - Twelve new posts: ten imported, `remaining` 2.
  - The archive fails: `WP_Error`, and nothing is written.
- [x] **Step 2: Run them.** `… --filter SubstackImport`. Expected: FAIL.
- [x] **Step 3: Implement.** A MySQL lock (`GET_LOCK('cdcf_substack_import', 0)`) keeps two runs apart; the second gets `WP_Error` `import_running`, status 409.
- [x] **Step 4: Run the whole theme suite.** Expected: PASS.
- [x] **Step 5: Commit** `feat: import Substack posts and queue their translations`.

### Task 4: The endpoint, and a real run in local WordPress

**Files:**

- Create: `includes/handlers/import-substack.php`, `tests/ImportSubstackHandlerTest.php`
- Modify: `functions.php`, `AGENTS.md` (endpoint table, "Translated articles", the new field)

**Interfaces:**

- Produces: `POST /cdcf/v1/import-substack`, no parameters, capability `manage_options`. `200` with the result of `cdcf_import_substack()`; `502` when Substack cannot be read; `409` when a run is under way.

- [x] **Step 1: Write the failing tests** for the three answers and for the permission callback.
- [x] **Step 2: Run, implement, run the suite.** Expected: FAIL, then PASS.
- [x] **Step 3: Run it for real** in the local stack, with three local users given the handles and a faked OpenAI answer. Check: 4 originals and 20 translations, all published with Substack's dates; the four texts as on Substack; a second run reports nothing; after one changed word in a stored fingerprint, one post is updated; `postSettings { substackUrl }` answers in GraphQL for a translation. Remove the test data.
- [x] **Step 4: Commit** `feat: endpoint to import Substack posts`, push, and open pull request 1.

---

## Pull request 2: website and daily run

### Task 5: Know an article's place on Substack

**Files:**

- Modify: `lib/wordpress/queries.ts` (`POST_FIELDS`, `POST_CARD_FIELDS`, `GET_POSTS_FOR_SITEMAP`: `postSettings { substackUrl translatedFrom }`), `lib/wordpress/types.ts`, `lib/wordpress/api.ts`
- Test: `lib/wordpress/api.test.ts`

**Interfaces:**

- Produces: `WPPost.postSettings` gains `substackUrl?: string | null` and `translatedFrom?: (string | null)[] | null`.
- Produces: `isSubstackOriginal(post: Pick<WPPost, 'postSettings'>): boolean`, exported from `lib/wordpress/api.ts`: has `substackUrl` and no `translatedFrom`.

- [x] **Step 1: Write the failing tests**
  - `getPosts` and `getPostsByAuthor` leave out the copy of a Substack original, and keep its translation, reviewed or not.
  - `getPostsForSitemap` leaves the original out, and out of its translations' `translations`.
  - An article without `substackUrl` is unaffected.
- [x] **Step 2: Run, implement, run.** `npx vitest run lib/wordpress/api.test.ts`. Expected: FAIL, then PASS.
- [x] **Step 3: Commit** `feat: keep our copy of Substack originals out of lists`.

### Task 6: One entry per article in every list

**Files:**

- Modify: `lib/blog-list.ts`
- Test: `lib/blog-list.test.ts`, `lib/blog-search.test.ts`

**Interfaces:**

- Consumes: `postSettings.substackUrl`.
- Produces: `mergeFeed` leaves out a Substack post whose `url` is the `substackUrl` of one of `posts`. Its signature is unchanged, so blog pages, index, tags, search, author pages and `getTagSlugs` all follow.

- [x] **Step 1: Write the failing tests**
  - With the Italian translation in `posts`, the list has the article once, as `kind: 'wp'`, at the original's date.
  - Without a translation, the Substack card stays.
  - With `substack` empty (Substack unreadable), the translation is still listed.
  - `getTagSlugs` does not give a tag that only the left-out Substack card had.
  - Search in Italian finds the translation by a word of its text, and not the English post.
- [x] **Step 2: Run, implement, run.** `npx vitest run lib/blog-list.test.ts lib/blog-search.test.ts`. Expected: FAIL, then PASS.
- [x] **Step 3: Commit** `feat: list a Substack article's translation in place of its card`.

### Task 7: The article page

**Files:**

- Modify: `app/[lang]/blog/[slug]/page.tsx`, `components/blog/TranslationNote.tsx`, `proxy.ts`, `messages/*.json`
- Create: `components/blog/SubstackNote.tsx`, `lib/article-path.ts`
- Test: `components/blog/TranslationNote.test.tsx`, `components/blog/SubstackNote.test.tsx`, `lib/article-path.test.ts`, `app/[lang]/blog/[slug]/page.test.ts`

**Interfaces:**

- Produces: `TranslationNote({ origin, substackUrl? })`; with `substackUrl`, "Read the original" links there instead of to our copy.
- Produces: `SubstackNote({ url })`, shown when the article has `substackUrl` and no translation note (the original, or a reviewed translation).
- Produces: `isArticlePath(pathname: string): boolean`: `/blog/{slug}` with or without a locale, but not `/blog/all`, `/blog/authors`, `/blog/search` or anything deeper.
- Message `blog.publishedOnSubstack`, with `<link>` around the linked words:
  - en `Originally published on <link>Substack</link>.`
  - it `Pubblicato originariamente su <link>Substack</link>.`
  - es `Publicado originalmente en <link>Substack</link>.`
  - fr `Publié à l’origine sur <link>Substack</link>.`
  - pt `Publicado originalmente no <link>Substack</link>.`
  - de `Ursprünglich auf <link>Substack</link> veröffentlicht.`

- [x] **Step 1: Write the failing tests**
  - `generateMetadata`: for the original, `alternates.canonical` is the Substack address and `robots` is not set; the same at `/it/blog/…` when there is no Italian version and the English text is shown.
  - For a translation opened under another language's slug (`/it/blog/english-slug`, what the language switch does), canonical is `/it/blog/{its own slug}`.
  - The structured data's `mainEntityOfPage` is the same address as canonical.
  - The notes, in all six languages, and where each links.
  - `isArticlePath`: true for `/blog/x` and `/it/blog/x`; false for `/blog`, `/blog/all`, `/it/blog/search`, `/blog/tag/x`, `/blog/page/2`, `/blog/authors/x`.
- [x] **Step 2: Run, implement, run.** In `proxy.ts`, delete the `link` header when `isArticlePath(pathname)`. Expected: FAIL, then PASS.
- [x] **Step 3: Check in a browser** against the local WordPress of Task 4, at 375 and 1280 px: Italian article, switch to English (same article, Substack note), switch to German; the cards in English and Italian; the response headers; the sitemap.
- [x] **Step 4: Commit** `feat: article pages credit Substack`.

### Task 8: The daily run, and going live

**Files:**

- Create: `.github/workflows/import-substack.yml`
- Modify: `AGENTS.md` (`lib/substack.ts` and `lib/blog-list.ts` entries, which say Substack text is never published here), `docs/superpowers/specs/2026-12-15-blog-navigation-design.md` (point to the new design)

- [x] **Step 1: Write the workflow.** `schedule` at `17 6 * * *` and `workflow_dispatch`; `permissions: {}`; `environment: production` for `WP_REST_URL` and the same WordPress credentials `deploy.yml` uses; its own `concurrency` group; a 10-minute limit. It posts to the endpoint, writes the result to the run's summary, gives a warning for each `waiting` and `reviewed` entry, and fails on any status but `200` or on a non-empty `errors`.
- [x] **Step 2: Run everything.** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run lint:biome`, `npm run format:check`, `npm run lint:md`, `npm run build`. Expected: all pass.
- [x] **Step 3: Commit, independent review of both pull requests' code, push, open pull request 2.**
- [ ] **Step 4: After merging and deploying, with the user's approval,** start the workflow by hand. It publishes 20 translated articles.
- [ ] **Step 5: Check the live site:** every translation present and dated right; one article read in full in Italian; canonical, sitemap and language switch; a second run that reports nothing new.
