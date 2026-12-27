# AGENTS.md

Guidance for AI coding agents working in this repository. Nothing here is
specific to one vendor — `CLAUDE.md` and `GEMINI.md` are symlinks to this
file, so whichever agent reads its own conventional filename gets these same
instructions. Add a new symlink rather than a second copy if another tool
needs a different name.

## Build & Development Commands

```bash
npm run dev               # Start Next.js dev server (localhost:3000)
npm run build             # Production build (catches TypeScript errors)
npm run lint              # ESLint with Next.js rules
npm run lint:biome        # Biome (Codacy's linter) over files changed vs origin/main
npm run format            # Prettier over JS/TS (format:check to verify; format:md for Markdown)
npm test                  # Vitest suite over lib/wordpress/* (data layer)
npm run test:watch        # Vitest in watch mode
npm run test:coverage     # Vitest with v8 coverage
npm start                 # Start production server
docker compose up --build # Full stack: WordPress + MariaDB + Next.js + Nginx

# WordPress plugin / theme tests (PHPUnit + Brain Monkey + Mockery).
# The two trees are independent — each has its own composer.json,
# vendor/, and phpunit.xml.dist. vendor/ is gitignored; composer.lock
# + composer.json are checked in.
composer install --working-dir=wordpress/plugins/cdcf-redis-translations
composer test    --working-dir=wordpress/plugins/cdcf-redis-translations
composer install --working-dir=wordpress/themes/cdcf-headless
composer test    --working-dir=wordpress/themes/cdcf-headless

scripts/tests/bats/bin/bats scripts/tests/   # Queue-worker bash unit tests (bats-core)
```

`npm test` covers the Next.js data layer (`lib/wordpress/*` — GraphQL client + per-template `get*` helpers). CI runs it non-blocking on PRs that touch `lib/**`, `package.json`, or `vitest.config.ts`.

`composer test` (per WordPress tree) covers the `/cdcf/v1/*` REST handlers: maintenance + process-queue + the translation-enqueue fallback in the plugin, and the relationship GET/POST endpoints in the theme. CI runs both non-blocking on PRs that touch the respective tree.

`scripts/tests/bats/bin/bats scripts/tests/` covers the queue-worker helpers (`scripts/cdcf_queue_worker.lib.sh`). bats-core is vendored as a git submodule at `scripts/tests/bats/`, so fresh checkouts need `git clone --recurse-submodules` (or `git submodule update --init --recursive` after a plain clone). CI runs it non-blocking on PRs that touch `scripts/cdcf_queue_worker*` or `scripts/tests/**`. See `scripts/tests/README.md` for the shim convention and how to add a new test.

## Architecture Overview

Headless CMS: Next.js 15 (App Router) frontend fetches content from WordPress via WPGraphQL.

- **Development:** Docker Compose runs everything on `localhost` with Nginx reverse-proxying WordPress paths (`/wp-admin`, `/graphql`, `/wp-content`) and everything else to Next.js.
- **Production:** Two subdomains on Plesk (no Docker). `catholicdigitalcommons.org` runs Next.js standalone, `cms.catholicdigitalcommons.org` runs WordPress. Cross-origin GraphQL requests are allowed via CORS headers in the theme.

### Page Rendering Pipeline

1. **Request** hits `app/[lang]/[[...slug]]/page.tsx` (catch-all route)
2. `getPage(slug, locale)` fetches the page from WordPress GraphQL
3. The page's `template.templateName` (Home, About, Projects, Community, Blog, Contact) determines which sections render
4. Additional data (posts, projects, sponsors, partners) is fetched in parallel based on template
5. `PageRenderer` dispatches to template-specific render functions, each producing a fixed section order (Hero → template sections → CTA)

### Data Flow

- `lib/wordpress/client.ts` — `wpQuery<T>()` wraps `fetch()` with ISR (60s default) and draft mode support
- `lib/wordpress/queries.ts` — GraphQL query strings built from fragments
- `lib/wordpress/api.ts` — Typed fetch functions (`getPage`, `getPosts`, `getProjects`, etc.) that map next-intl locale codes to Polylang uppercase codes (`en` → `EN`)
- `lib/wordpress/types.ts` — TypeScript interfaces for all WordPress data
- `lib/substack.ts` — reads all of the newsletter's Substack posts (hourly) from Substack's archive API, with the RSS feed, which only carries the latest ones, as fallback. The blog lists them among its articles as links out to Substack, or in other languages as the translation made by the import (see [Articles from Substack](#articles-from-substack)); "Newsletter" in the News menu and the box under the list link to the publication
- `lib/author-directory.ts` — everyone with an author page: WordPress users with published articles, and users with a **Substack handle** (an administrator-only field on the user profile, `includes/admin/substack-handle.php`). Author pages, the authors list, the sitemap and bylines all use it. Substack articles are matched by handle, never by name. The theme lists these users in its own `substackAuthors` GraphQL field (`includes/substack-authors.php`), because WPGraphQL hides users without published posts; never add the login, nickname, nicename, email or avatar to it, since accounts made by website sign-in use the email address for them, and an avatar's address is a hash of it
- `lib/blog-list.ts` — the combined, newest-first list of WordPress articles and Substack posts behind the Blog page, its further pages (`/blog/page/N`) and the All articles index (`/blog/all`). A Substack post translated into the page's language is listed once, as that translation, matched on `substackUrl`; our copy of the original is never listed (`isSubstackOriginal()` in `lib/article-address.ts`). The Blog page's Max Posts field is the number of articles per page (6 when unset). When WordPress cannot be read, `getPosts()` and `getPostsByAuthor()` return `null` rather than an empty list, and the blog pages, search and author pages show a notice (`components/blog/ArticlesUnavailable.tsx`) instead of a shorter list or a 404
- `lib/blog-tags.ts` — tags of WordPress and Substack articles. A tag is identified by its English slug, which is also its address in every language (`/blog/tag/{slug}`); WordPress tags reach it through their Polylang translation and Substack tags match on slug, never on name. Creating a tag in WordPress with the same slug gives a Substack-only tag translated names. Article pages link only tags that a visible WordPress article in that language has, so they never wait for Substack
- `lib/blog-search.ts` — the search behind `/blog/search?q=…`: title, excerpt, author, tags and full text of the articles in `getBlogEntries`, matched in memory by word beginnings, ignoring case and accents. The full texts come from `getPostContents` (25 per request, because Next.js does not cache an answer above 2 MB) and `getSubstackContents` (cached for a day); a text that cannot be read only means its article is found by the rest. `?q=` is read only on that page, so the Blog page stays free of query parameters

### Dual i18n System

- **UI strings:** `messages/*.json` via next-intl. Use `useTranslations()` (client) or `getTranslations()` (server). Managed externally via Weblate.
- **CMS content:** WordPress + Polylang. Fetched per-locale at render time via WPGraphQL translation queries.
- Locales: en (default), it, es, fr, pt, de. Configured in `src/i18n/routing.ts`.
- Locale prefix is `as-needed` (no `/en/` prefix for default locale).

### WordPress Theme (`wordpress/themes/cdcf-headless/`)

`functions.php` registers everything programmatically:

- **CPTs:** project, team_member, sponsor, partner, community_channel, local_group, stat_item, event, event_series, press_article (all with `show_in_graphql: true`, `has_archive: false`), plus the admin-only `offline_gift` (no REST/GraphQL; see [docs/donations.md](docs/donations.md#offline-gifts))
- **ACF field groups:** Shared (hero, cta) + per-template (homeFields, aboutFields, etc.) + per-CPT
- **Page templates:** Home, About, Projects, Community, Blog, Contact, Events
- **Events:** shared event fields (dates, status, registration URL, series, organizers, press) are read only from the English post; see [docs/events.md](docs/events.md)
- **Translated articles:** the AI translation stores the original's language in the article's `translated_from` field (`includes/translation-origin.php`), and the article page shows a note linking to the original until an editor ticks `translation_reviewed`, which cannot be ticked while a translation of it is queued or under way (the box is shown as "Translation in progress.", and a REST write that ticks it is refused with `409 translation_in_progress`). Only an article's original can be translated (`cdcf_refuse_unless_original()`, checked when queuing and again by the worker; error `not_the_original`, `409`), so a translation never overwrites the author's text. Bios and other content are not restricted. The translation job also gives the article its original's tags in its own language, creating and linking the ones that are missing (`cdcf_copy_tags_to_translation()`); it only adds tags, and tags added to the original later reach a translation when it is next translated. Pages keep the same two fields (in their own ACF group, `pageTranslation` in GraphQL), and the website shows the note on text pages only (`TEXT_TEMPLATES` in `PageRenderer.tsx`: Default, About, Governance TOC); in the editor a page is still translated from English, whatever its mark; one queued through the API is translated from its own language, which its note names. The website reads the origin in its own query (`getTranslationOrigin`, `getPageTranslationOrigin`), so that a WordPress without the field only loses the note
- **CORS headers** for GraphQL, **preview URL rewriting** to Next.js draft mode, **AI translation** via OpenAI
- **Custom REST endpoints** under `cdcf/v1` namespace (see REST API Endpoints below)

## Key Conventions

- Components are React Server Components by default; only add `'use client'` when hooks/state are needed
- Use `Link` from `@/src/i18n/navigation` for locale-aware navigation, not from `next/link`
- Use `clsx()` for conditional classNames
- WordPress content rendered via `dangerouslySetInnerHTML` with Tailwind `.prose` class
- Brand custom utilities are `cdcf-` prefixed (e.g. `cdcf-section`, `cdcf-btn-primary`, `cdcf-heading`) defined in `css/globals.css`
- Code style is set in `.prettierrc.json` (single quotes, no semicolons, ES5 trailing commas, 80 columns). `npm run format` fixes and `npm run format:check` verifies every JS/TS file; CI runs the check (blocking) in `lint-eslint.yml`

## Tailwind CSS v4

Uses `@import 'tailwindcss'` (not `@tailwind` directives). Custom utilities via `@utility name { ... }` syntax. Config loaded via `@config` directive in `css/globals.css`.

## WPGraphQL Gotchas

- ACF select fields return `string[]` arrays — access with `?.[0]`
- ACF relationship fields return `AcfContentNodeConnection` — need inline fragments (`... on Project`)
- ACF image fields return `AcfMediaItemConnectionEdge` — need `node { ... }` wrapper
- Polylang `translation()` uses `LanguageCodeEnum!`; `where` filters use `LanguageCodeFilterEnum`
- CPTs must have `has_archive => false` to avoid hijacking page URIs with the same slug

## REST API Endpoints (`cdcf/v1`)

All endpoints accept either **Application Password** (for the Python CLI and other server-side callers) or **Zitadel OIDC bearer tokens** (for the Next.js frontend acting on behalf of a signed-in user — see [Zitadel bearer authentication](#zitadel-bearer-authentication) below). Most endpoints require `edit_posts` capability; `/process-queue` and `/maintenance` require `manage_options` (administrator); `/create-user` and `/author-team-member` require the custom `cdcf_create_limited_users` capability — see the row notes where capability differs.

| Method      | Route                              | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`       | `/relationship`                    | Read an ACF relationship field (`post_id`, `field`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST`      | `/relationship`                    | Update an ACF relationship field (`post_id`, `field`, `value[]`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST`      | `/translate`                       | Translate a post to a target language via OpenAI (`source_id`, `target_lang`, optional `post_id`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST`      | `/translate-all`                   | Create-or-reuse drafts for ALL non-source Polylang languages of `source_id` and queue each translation atomically (one `pll_save_post_translations` call). Fixes the lost-update race that orphaned 2-3 of 5 langs per Translate-All.                                                                                                                                                                                                                                                                                                                                                             |
| `POST`      | `/update-disposable-domains`       | Download latest disposable email domain blocklist from GitHub (called daily by Redis worker)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `POST`      | `/team-member`                     | Create a team member with auto-translation and About page linking (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST`      | `/community-channel`               | Create a community channel with auto-translation and Community page linking (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST`      | `/local-group`                     | Create a local group with auto-translation and Community page linking (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST`      | `/maintenance`                     | Pause or resume the cdcf-queue-worker by setting/clearing a Redis flag. Body: `action` is `"begin"` or `"end"`; optional `duration_seconds` is clamped server-side to 60–600. Requires administrator (`manage_options`) capability.                                                                                                                                                                                                                                                                                                                                                               |
| `POST`      | `/academic-collaboration`          | Create an academic collaboration with auto-translation and Community page linking (see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `POST`      | `/create-user`                     | Provision a low-privilege WordPress user (author/contributor/subscriber only) and email a set-password link. Requires the custom `cdcf_create_limited_users` capability, NOT `edit_posts` (see below).                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST`      | `/author-team-member`              | Link (or unlink) a WordPress user to their `team_member` bio card by writing the `author_team_member` ACF field on the user (`user_id`, `team_member_id`; pass `0` to clear). Requires `cdcf_create_limited_users` (see below).                                                                                                                                                                                                                                                                                                                                                                   |
| `GET`       | `/my-team-member`                  | Discover the caller's linked `team_member` post + every Polylang sibling translation. Returns 403 when the caller has no `author_team_member` link. Phase 3 of bio self-edit.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PATCH`     | `/my-team-member/{lang}`           | Edit the `{lang}` version of the caller's bio (content + member_title/linkedin/github) and queue re-translation to the other 5 langs from the just-saved source. Ownership enforced via the Polylang group. See below.                                                                                                                                                                                                                                                                                                                                                                            |
| `POST`      | `/import-substack`                 | Store new and changed public Substack posts as articles and queue their translations (no parameters; see [Articles from Substack](#articles-from-substack)). Requires `manage_options`. Answers with what was `imported`, `updated`, `queued`, `retried` (with the reason), left `waiting` (no user has the author's handle) or `reviewed`, how many are `remaining`, and any `errors`. `409` while another run is under way, `502` when Substack cannot be read.                                                                                                                                 |
| `GET`       | `/translation-status`              | Read the queued-translation lifecycle (`enqueued`/`processing`/`completed`/`failed`/`unknown`) recorded on a target post. Used by the AI-translate meta-box JS to poll until the worker is done so the badge can flip past "Queued".                                                                                                                                                                                                                                                                                                                                                              |
| `GET`       | `/activity`                        | The caller's `role` (`admin`, `editor`, `owner`, `none`), `generated_at`, and the `items` (articles and other translated content with a round in the last 24 hours, or a round not yet completed in every language) they may see; `jobs` (the queue's other jobs, state only) for administrators. Any signed-in user. See [Translation activity](#translation-activity).                                                                                                                                                                                                                          |
| `POST`      | `/activity/retry`                  | Queue one translation language again (`post_id` of the target; optional `original_id`, the original it was shown under). Requires `manage_options`. `404` when the post does not exist, `409` when it is not a translation, is no longer its original's translation in that language, now belongs to another original than `original_id` (`moved`), or its original may not be translated, `503` when no queue accepted the job.                                                                                                                                                                  |
| `GET`       | `/activity/history`                | Finished queue jobs (`completed`/`failed`), newest first, as history entries for administrators: one entry per original for a translation round (languages queued within 60 seconds of each other), one per other job (type, state, times, error cut to 500 characters; never `payload` or `result`). Query `type`, `status` (`completed` or `failed`; `failed` keeps batches with any failed language), `page` (25 entries per page, at most 100); answers `entries`, `page`, `has_more` and `types`. Requires `manage_options`; an empty list when the queue's table is missing.                |
| `GET`       | `/notifications`                   | The caller's translation notices, newest first (`unread=1` filter, `page`). Any signed-in user.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET`       | `/notifications/count`             | `{ unread }` of the translation notices.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST`      | `/notifications/read`              | Mark translation notices read: `{ ids: [] }` (at most 200) or `{ all: true }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `POST`      | `/notifications/remove`            | Remove translation and article notices from the caller's own list: `{ ids: [] }` (1 to 200). The rows are kept, hidden and read. Answers `{ unread }`.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET`       | `/review/me`                       | Caller's council/Board membership and review permissions (`member`, `councils[]`, `can{view,discuss,vote,decide}`). Any signed-in user.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET`       | `/review/projects`                 | Submissions under council review, optional `stage` filter, paged (`page`, 200 per page; response carries `has_more`), with tally, caller's vote, unread count and `kind` (`referral` or `submission`). Council/Board members only (see [Council review](#council-review-review)).                                                                                                                                                                                                                                                                                                                 |
| `GET`       | `/review/projects/{id}`            | One submission's review workspace: fields, reviews with replies, discussion, submitter Q&A, tally, plurality, `kind`. Submitter email only for Board members.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PUT`       | `/review/projects/{id}/my-review`  | Create or update the caller's review (`vote`, `body_md`, `version`). Technical/Ecclesial council members only. On a referral the vote is `community` (Accept) or `reject` (`cdcf` → 400) and `body_md` may be empty. `409` on a stale or missing `version` (each entry's `version` is returned with it).                                                                                                                                                                                                                                                                                          |
| `POST`      | `/review/projects/{id}/entries`    | Post a `reply` (to a review, `parent_id`) or a `discussion` entry (`body_md`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `PATCH`     | `/review/entries/{id}`             | Edit the caller's own reply or discussion entry (`body_md`, `version`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST`      | `/review/entries/{id}/attachments` | Attach a file to the caller's own entry: multipart `file`, or JSON `{title, markdown}` for pasted Markdown. `.md` ≤ 512 KB, PNG/JPEG/WebP/GIF ≤ 5 MB; images MIME-sniffed, `.md` checked as UTF-8 text; max 10 per entry. Locked once decided.                                                                                                                                                                                                                                                                                                                                                    |
| `GET`       | `/review/attachments/{id}`         | Stream an attachment to council/Board members (`?download=1` for `Content-Disposition: attachment`). Sent with `nosniff`, a sandboxing CSP and `no-store`.                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `POST`      | `/review/projects/{id}/question`   | Ask the submitter (`body`, plain text, emailed verbatim). Sets stage `awaiting_submitter`, emails the submitter a fresh link, which replaces the old one once sent. `warnings: ["email_failed"]` when the email could not be sent.                                                                                                                                                                                                                                                                                                                                                                |
| `GET`       | `/review/inbox`                    | The caller's notifications, newest first, 20 per page (`unread=1` filter, `page`), with project title, actor name, `to_you` for replies to the caller's review, `kind` of the project, and the `unread` total. Council/Board members only.                                                                                                                                                                                                                                                                                                                                                        |
| `GET`       | `/review/inbox/count`              | `{ unread }` for the header bell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST`      | `/review/inbox/read`               | Mark notifications read: `{ event_ids: [] }` (at most 200) or `{ all: true }`. Opening a project's workspace (`GET /review/projects/{id}`) also marks that project's notifications read.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `POST`      | `/review/inbox/remove`             | Remove review notifications from the caller's own list: `{ event_ids: [] }` (1 to 200). The rows are kept, hidden and read, so the catch-up after a roster change does not bring them back. Answers `{ unread }`.                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST`      | `/review/projects/{id}/decision`   | Board members only. `decision` (`cdcf` · `community` · `reject`), `submitter_summary` (required, ≤ 10,000 chars), `rationale` (required when the decision differs from the councils' plurality vote, or there is none). On a referral the decision is `community` (Accept, publishes in place) or `reject`; `cdcf` → 400. Publishes, converts to a `community_project`, or moves to draft; then stage `decided`, the submitter's link expires 90 days later, and the submitter is emailed. `409 decision_in_progress` while another decision is being recorded; `403 review_locked` once decided. |
| `GET`       | `/submission-status/{id}`          | Public, token in `X-CDCF-Submission-Token`. Stage, `kind` (`referral` or `submission`), unattributed questions with answers, decision and public URL when decided. Token failures return a generic `404`, or `429` once the per-IP failure budget for that project is spent; a valid token is never rate-limited.                                                                                                                                                                                                                                                                                 |
| `POST`      | `/submission-status/{id}/answer`   | Public, token header. `question_id`, `body` (≤ 10,000 chars, plain text). One answer per question; `409` once decided.                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST`      | `/submission-status/resend-link`   | Public. `project_id`, `email`; always answers `202`; it emails a new link only when the address matches, at most 5 per hour per project.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET`       | `/push/key`                        | The VAPID public key for Web Push (`{ key }`; empty when push is off). Public.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `POST`      | `/push/subscriptions`              | Register the caller's device for push notifications (`endpoint` must be an https URL on a browser push service — FCM, Mozilla, Apple or Windows; see `CDCF_PUSH_SERVICE_HOSTS` — `p256dh`, `auth`, `lang`). Any signed-in user; `503 push_disabled` when the VAPID keys are unset.                                                                                                                                                                                                                                                                                                                |
| `DELETE`    | `/push/subscriptions`              | Remove the caller's own device by `endpoint` (`{ deleted }`). Any signed-in user.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `GET`/`PUT` | `/me/reader-language`              | The caller's notice language (`en`/`it`/`es`/`fr`/`pt`/`de`; none stored reads as `en`). `PUT` takes `lang` and `chosen` (`true` once the reader picked it; a browsing language never overwrites a chosen one). Any signed-in user.                                                                                                                                                                                                                                                                                                                                                               |
| `GET`/`PUT` | `/me/notification-settings`        | The caller's phone and email choices per kind of notification (`settings: { <kind>: { push, email } }`), only the kinds they can receive. `PUT` keeps the choice of kinds and channels left out; `400` on an unknown kind or channel or a non-boolean. Any signed-in user.                                                                                                                                                                                                                                                                                                                        |
| `GET`       | `/my-articles`                     | The caller's own articles, originals only, newest change first (`page`, 20 per page; `articles`, `has_more`, `can {publish, upload}`). Requires `edit_posts` (see [Articles written on the website](#articles-written-on-the-website)).                                                                                                                                                                                                                                                                                                                                                           |
| `POST`      | `/my-articles`                     | A new empty draft in `lang`; answers `{ id }` with `201`. Requires `edit_posts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `GET`       | `/my-articles/{id}`                | One of the caller's own articles with its text, cover and `version`. `404` when it is not theirs, `409 edit_on_substack` for a copy of a Substack post.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `PATCH`     | `/my-articles/{id}`                | Save it: `version`, `title`, `content`, `excerpt`, `cover_id`, `action` (`save`, `publish`, `schedule` with `publish_at`, `draft`), `translate`, `lossless`. `409 article_changed` on a stale `version`, `409 edit_in_wordpress` when it was last changed elsewhere and `lossless` is not set; `400 article_incomplete` or `invalid_date`. A contributor's `publish` submits it for review.                                                                                                                                                                                                       |
| `DELETE`    | `/my-articles/{id}`                | Move the caller's own draft to the trash (`version`). `409 article_not_deletable` unless it is a draft that was never public, `409 article_changed` on a stale `version`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `POST`      | `/my-articles/{id}/images`         | Upload an image for the cover or text: multipart `file` (PNG, JPEG, WebP or GIF by content, ≤ 5 MB) and `alt`. Requires `upload_files`.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET`       | `/my-events`                       | Events, originals only, newest change first (`scope`: `mine`, or `all` for editors; `page`, 20 per page; `events`, `has_more`, `can`). `403 event_forbidden` on `all` without `edit_others_posts`. Requires `edit_posts` (see [Events written on the website](#events-written-on-the-website)).                                                                                                                                                                                                                                                                                                   |
| `POST`      | `/my-events`                       | A new empty draft event in `lang`; answers `{ id }` with `201`. Requires `edit_posts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `GET`       | `/my-events/options`               | What the event form offers: countries, time zones, currencies, and the published series, co-organizers and press articles named in `lang`, each by its English version.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET`       | `/my-events/{id}`                  | One event to edit, the caller's own or anyone's for editors, with its `details`, `linked` (names of its series and organizers) and `locked`. `404` when it is not theirs, `409 not_the_original` for a translation.                                                                                                                                                                                                                                                                                                                                                                               |
| `PATCH`     | `/my-events/{id}`                  | As for `/my-articles/{id}`, with `details` (those left out stay). `change` (`correction` or `rescheduled`) says why the start of a public event changes; without it `400 event_change_needed`. `400 event_incomplete` or `invalid_event` (`data.field`), `403 event_locked` when a language version belongs to somebody else, `409 article_changed` on a stale `version`, `500 event_copies_failed` when a language version could not be written. Answers `queued` and `requeued`.                                                                                                                |
| `DELETE`    | `/my-events/{id}`                  | As for `/my-articles/{id}`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST`      | `/my-events/{id}/images`           | As for `/my-articles/{id}/images`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `GET`       | `/article-comments/{post}`         | The comments on an article as the caller sees them, by any of its versions (`comments`, `open`, `can {write, moderate}`, `name_needed`, `waiting_max`). Public. `404 article_not_found` unless it is a public article (see [Comments](#comments)).                                                                                                                                                                                                                                                                                                                                                |
| `POST`      | `/article-comments/{post}`         | Write a comment (`text`, ≤ 5,000 characters of plain text; `reply_to`). Answers with the conversation and `added`, `201`. `409 name_needed`, `403 comments_closed`, `429 too_many_waiting` or `too_fast`. Any signed-in user.                                                                                                                                                                                                                                                                                                                                                                     |
| `POST`      | `/comments/{id}/moderation`        | `action`: `approve`, `reject` (trash) or `spam`. The article's author, editors and administrators. `409 already_decided` when somebody else was first.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `DELETE`    | `/comments/{id}`                   | Erase one's own comment, or put another's in the trash as a moderator.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `PUT`       | `/me/public-name`                  | Give an account still named by its email address the `name` its comments show (2 to 60 characters). `409 name_already_set` for others.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST`      | `/donation-acknowledgment`         | Mail a donor their gift acknowledgment. Called server-to-server by the Stripe webhook handler: needs `edit_posts` **and** an `X-CDCF-Signature` HMAC-SHA256 of the raw body under `CDCF_DONATION_MAIL_SECRET` (refused when unset), and accepts only `billing.stripe.com` portal links. Owns idempotency (72h transient on the Stripe event id), the `livemode` test-mode branch, and all six locales of copy.                                                                                                                                                                                    |
| `POST`      | `/donation-portal-link`            | Mail a donor a one-time link into Stripe's Customer Portal. Same signature and `billing.stripe.com` rules as `/donation-acknowledgment`. An empty `portal_url` (no matching Stripe customer) sends nothing and still reports success, so the response cannot reveal who has donated.                                                                                                                                                                                                                                                                                                              |
| `POST`      | `/donation-cancellation`           | Mail a monthly donor a confirmation that their gift is cancelled (not when it ended after failed payments) and the Foundation (`CDCF_DONATION_NOTIFY_INBOX`, default the admin email) a notice with the gift and the portal cancellation reason. Also the Foundation-only notices when a monthly gift starts, is reactivated, paused or resumed (`kind`). Same signature rule as `/donation-acknowledgment`; one idempotency guard per email; test mode sends both to `CDCF_DONATION_TEST_INBOX`.                                                                                                 |

### Sanitization convention

Every `cdcf/v1` route declares its `sanitize_callback` per field in the `args` block of `register_rest_route()` (in `functions.php`). The handlers in `includes/handlers/` trust that the request has already been sanitized by REST dispatch and **do not re-sanitize on entry**. The REST framework runs the permission callback → type validation → each field's `sanitize_callback` → then the handler — so by the time the handler sees `$request`, every declared field is clean.

When adding a new request field, declare its `sanitize_callback` at registration (`sanitize_text_field`, `sanitize_textarea_field`, `sanitize_email`, `esc_url_raw`, `absint`, etc.) — not inside the handler body. Validation beyond sanitization (`is_email()`, allowlist checks, format guards) stays in the handler where it can return a contextual `WP_Error`.

This was settled in #111: defense-in-depth re-sanitization inside the handler body was rejected because (a) the REST framework is the canonical and only ingress path for these handlers — they're not hooked into actions/filters or called from other PHP code, (b) re-sanitization would be idempotent under the actual call path and verifiable only by bypassing REST dispatch (which production callers never do), and (c) WordPress's own sinks (`wp_insert_post`, `update_field`, `wp_mail`) apply their own downstream sanitization. The args-block declaration is the authoritative layer; PR review of registration changes is the enforcement mechanism.

### Visitor address on public endpoints

Public requests (project submission, referrals, verification codes, submission
status) reach WordPress from the Next.js server, so `REMOTE_ADDR` is the same
for every visitor. The Next.js routes forward the visitor's address — the
proxy-set `X-Real-IP` or last `X-Forwarded-For` entry, via `clientIp()` in
`lib/ip-rate-limit.ts` — in `X-CDCF-Client-IP`, with
`X-CDCF-Client-IP-Signature` set to its HMAC-SHA256 under
`CDCF_CLIENT_IP_SECRET` (`lib/forwarded-client-ip.ts`). WordPress's
`cdcf_request_client_ip()` (`includes/client-ip.php`, reading the
`CDCF_CLIENT_IP_SECRET` constant or env var) trusts the address only when the
signature holds and falls back to `REMOTE_ADDR` otherwise: with no secret on
either side, or a frontend whose secret differs, every visitor shares one
bucket. The key is deliberately not `WP_PREVIEW_SECRET`, which reaches
browsers in preview URLs; anyone holding the signing key can choose their
rate-limit bucket. Per-IP limits and the DNS blocklist check
in public handlers must use `cdcf_request_client_ip($request)`, never
`$_SERVER['REMOTE_ADDR']`.

### `POST /team-member`

Creates an English `team_member` post, translates it to all 5 languages via OpenAI, and optionally appends each translation to the appropriate relationship field. For `team_members`, `ecclesial_council`, and `technical_council`, members are linked to the About page's council field. For `academic_council`, members are linked to the academic collaboration post's `collab_governance` field (requires `collab_post_id`). When `council` is omitted, the member is created with translations but not linked to any page — use this for project-only members (e.g. project leads) who should then be added to the project's `project_leads` field separately via `update-relationship`.

**Parameters:** `title` (required), `content` (required), `council` (optional — one of `team_members`, `ecclesial_council`, `technical_council`, `academic_council`; omit for project-only members), `member_title` (subheader shown under the name on the bio card — position/affiliation, e.g. "Professor of Theology, University of Notre Dame"; NOT an honorific like "Dr."/"Rev."), `member_role` (currently unused — not displayed anywhere; omit), `member_linkedin_url`, `member_github_url`, `featured_image_id`, `collab_post_id` (required for `academic_council` — the English academic collaboration post ID)

**Returns:** `{ success, en_post_id, translations: { en, it, es, fr, pt, de }, council, errors[] }`

### `POST /community-channel`

Creates an English `community_channel` post, translates it to all 5 languages via OpenAI, and appends each translation to the matching language version of the Community page's `channels` relationship field.

**Parameters:** `title` (required), `channel_description` (required), `channel_url` (required), `channel_icon` (optional — e.g. "discord", "slack", "vinly")

**Returns:** `{ success, en_post_id, translations: { en, it, es, fr, pt, de }, errors[] }`

### `POST /local-group`

Creates an English `local_group` post, translates it to all 5 languages via OpenAI, and appends each translation to the matching language version of the Community page's `local_groups` relationship field.

**Parameters:** `title` (required), `group_description` (required), `group_url` (required), `group_location` (optional — city/region name)

**Returns:** `{ success, en_post_id, translations: { en, it, es, fr, pt, de }, errors[] }`

### `POST /academic-collaboration`

Creates an English `academic_collaboration` post, translates it to all 5 languages via OpenAI, and appends each translation to the matching language version of the Community page's `academic_collaborations` relationship field.

**Parameters:** `title` (required), `collab_description` (required), `collab_university` (required), `collab_department` (optional), `collab_location` (optional — e.g. "Washington D.C., USA"), `collab_website_url` (optional)

**Returns:** `{ success, en_post_id, translations: { en, it, es, fr, pt, de }, errors[] }`

### `POST /create-user`

Provisions a single low-privilege WordPress user (e.g. a blog author) with a server-generated password, then sends the standard WordPress "set your password" email so the human controls the credential. The agent never supplies or receives a password.

Unlike every other `cdcf/v1` endpoint (which sit at the `edit_posts` editor baseline), this one gates on a **custom capability** `cdcf_create_limited_users`, granted (`includes/admin/limited-user-provisioning.php`) to: (1) any user who already holds native `create_users` — i.e. administrators, who can already create users of any role via core, so it just lets them call this endpoint from their own account; and (2) a non-admin account (e.g. an editor bot) opted in via the `cdcf_can_create_users` user-meta flag, set by an administrator through the "Limited user provisioning" checkbox on that account's user-edit screen. Native `create_users` is deliberately **never** granted to a non-admin bot, so core's `POST /wp/v2/users` (which accepts any role, including administrator) stays `403` for it.

Two independent guards prevent privilege escalation: (1) the capability gate above, and (2) a hard-coded role allowlist in the handler — only `author`, `contributor`, `subscriber` are accepted; `editor`, `administrator`, and anything else are rejected with a 400 regardless of caller capability.

**Parameters:** `username` (required), `email` (required), `role` (required — one of `author`, `contributor`, `subscriber`), `display_name` (optional — defaults to username), `first_name` (optional), `last_name` (optional), `team_member_id` (optional — link the new author to a `team_member` bio card in one call; best-effort, see below)

**Returns:** `{ success, user_id, username, email, role, team_member_id, linked, link_errors[] }` (never the password). `linked` is `true` only when a `team_member_id` was supplied and the link succeeded; a link failure is non-fatal (the user + set-password email already exist) and is reported in `link_errors[]`.

### `POST /author-team-member`

Links a WordPress user to their `team_member` bio card by writing the `author_team_member` ACF relationship field on the **user** object (ACF target `user_{id}`). Author pages reuse the linked team_member's translated bio, photo, role, and social links.

This needs a dedicated endpoint because neither generic path works for a user-located ACF field: `/relationship` is post-only (it `absint()`s `post_id` and guards with `get_post()`), and **ACF 6.x free does not expose user field groups via the core REST `acf` property** — a `PUT /wp/v2/users/{id}` with `{"acf":{…}}` is silently dropped (value reads back as `[]`, even when set via wp-admin). The handler uses the canonical `update_field('author_team_member', […], "user_{id}")`. Gated on `cdcf_create_limited_users` (same as `create-user`). Idempotent: re-linking the same id is a no-op (`updated: false`).

**Parameters:** `user_id` (required), `team_member_id` (required — a published `team_member` post ID, or `0` to clear the link)

**Returns:** `{ success, user_id, team_member_id, value: [id]|[], updated }`

### `GET /my-team-member`

Discovery endpoint for the **authenticated** user's own bio. Resolves the caller's `author_team_member` ACF link → loads the full Polylang translation group → returns the post id plus a list of available language versions. Used by the Next.js bio editor on page load to populate the language selector and decide which version to open.

Authorization: the caller must be authenticated (cookie / Application Password / Zitadel bearer all work) AND must have a populated `author_team_member` link. No additional capability is required beyond authentication — the ownership signal IS the link itself, since the link is admin-managed.

**Parameters:** none.

**Returns:** `{ team_member_id, available_languages: [{ slug, post_id, title, status }, …] }`. Posts whose `post_type` doesn't equal `team_member` are filtered out (defensive against polluted Polylang groups).

**Status codes:** `200` on success, `401` when unauthenticated, `403` when authenticated but no `author_team_member` link is set.

### `PATCH /my-team-member/{lang}`

Edit the `{lang}` version of the caller's bio and queue re-translation to the other 5 languages from the just-saved source. `{lang}` is a 2-letter Polylang slug (`en`/`it`/`es`/`fr`/`pt`/`de`).

**Authorization invariant:** the caller's `author_team_member` link must point at a post that is in the **same Polylang translation group** as the `{lang}` target post. The handler walks `pll_get_post_translations()` from the linked post, looks up the `{lang}` entry, and confirms the linked post id appears somewhere in that group — defending against stale links across moved Polylang groups. The user can edit ANY language version (not just the one their link directly references) — a German author whose admin set their link at the English post can still edit the German sibling.

**Source-of-truth model:** whichever language the caller saves becomes the new source for that edit cycle. The handler hands the just-updated post to `cdcf_enqueue_post_translation()` once per OTHER language in the group, reusing the existing redis queue + Polylang link layer. The OpenAI prompt reads the source language from the source post (since PR #171), so editing in any locale produces correct translations in the other 5.

**Parameters** (all optional — a partial PATCH only writes what's supplied):

- `content` — bio HTML (sanitized by `wp_kses_post`)
- `member_title` — subheader text (`sanitize_text_field`)
- `member_linkedin_url` — must point at `linkedin.com` (or subdomain) or be empty
- `member_github_url` — must point at `github.com` (or subdomain) or be empty
- `translate` — boolean, default `true`. `false` saves this language only and queues nothing; the bio editor's checkbox sets it

URLs are sanitized via `esc_url_raw` at args time and then host-checked in the handler body (`esc_url_raw` can't constrain the hostname). Empty string clears the field.

**Returns:** `{ post_id, queued: [lang, lang, …], errors: [string, …] }`. `queued` lists the languages whose re-translation jobs were enqueued; `errors` lists per-sibling enqueue failures (the endpoint does NOT abort on a single failed enqueue — the just-saved source-language post is already persisted at that point).

**Status codes:** `200` on success, `401` unauthenticated, `403` link missing OR ownership invariant violated, `404` when no `{lang}` translation exists in the caller's Polylang group, `400` on URL host-allowlist violation, `500` on `wp_update_post` failure.

### `POST /translate-all`

Atomic counterpart to `POST /translate`. Where the per-language `/translate` endpoint races against itself when 5 callers fire concurrently against the same source (the meta-box "Translate All" fan-out lost-updated the Polylang translation group and orphaned 2-3 of 5 languages — observed on media 1385 and 1409), this endpoint creates-or-reuses ALL non-source target-language drafts and links them into the source's Polylang group in **one** `pll_save_post_translations()` call. The Polylang link-state is then race-free by construction. Each newly-created draft is enqueued for the worker the same way `/translate` enqueues a single one. Capability gate: `edit_posts`.

**Parameters:** `source_id` (required — integer; the source post id).

**Returns:** `{ source_id, source_lang, post_ids: { lang: post_id, ... }, queued: [lang, ...], queue: "redis" | "wp-cron", message, errors: [string, ...] }`. `post_ids` excludes the source language. `errors` carries non-fatal warnings (e.g. a language no queue accepted, which is then missing from `queued`; an individual language draft failed to create — the other survivors are still linked + queued; or attachment plumbing copy failed but the post itself exists). On unrecoverable failure (`pll_save_post_translations` returns `false`) every newly-created draft is force-deleted before the error is returned, so a failed call leaves no orphans behind.

**Status codes:** `202` on success (translations queued, worker will run them), `400` on missing/zero `source_id` or when only the source language is configured (`no_targets`), `403` (`rest_forbidden`, nothing created or queued) when the caller may not edit the source or one of its existing translations, or, for a published or scheduled source, publish posts of its type (a translation takes its source's status, and a published article is announced to its readers; `POST /translate` and the meta-box's admin-ajax handlers check the same), `404` when the source post doesn't exist, `409` when the source is an article that is itself a translation (`not_the_original`), `500` when Polylang is missing, when the source has no language and no Polylang default is set, when every per-language create fails (`all_creates_failed`), or when the single atomic `pll_save_post_translations()` call fails (`link_failed` — drafts rolled back).

### `GET /translation-status`

Read the lifecycle of a queued AI translation. `cdcf_enqueue_post_translation()` writes `enqueued` to the target post's meta the moment the job is accepted by Redis (or the WP-Cron fallback); `cdcf_process_translation()` flips it through `processing` → `completed`/`failed` as the worker drains the queue. This endpoint surfaces that meta so the Languages → AI Translation meta-box JS can poll for completion instead of leaving the "⏳ Queued" badge stuck until the user reloads (the regression PR #156 introduced when it moved the meta-box from synchronous OpenAI calls to enqueue-and-return).

**Parameters:** `post_id` (required) — the target translation post id, NOT the source. The post must exist; missing/zero ids return `400`, non-existent post ids return `404`.

**Returns:** `{ post_id, status, completed_at, error }`.

- `status` is one of `enqueued`, `processing`, `completed`, `failed`, or `unknown`. `unknown` is returned when the post has no status meta — either because it predates this feature or because it was never enqueued through `cdcf_enqueue_post_translation()`. The meta-box JS treats `unknown` the same as `completed` (no spinner) so legacy posts don't poll forever.
- `completed_at` is a Unix timestamp set on success; `0` when the worker hasn't finished yet.
- `error` is a short message (≤500 chars) recorded on the `failed` path, empty otherwise.

**Status codes:** `200` on success, `400` when `post_id` is missing or zero, `404` when the post doesn't exist.

### Council review (`/review/*`)

Public project submissions enter council review (`_cdcf_review_stage = in_review`)
instead of waiting for an administrator. Reviews, votes and discussion are stored
in custom tables (`{prefix}cdcf_review_*`, created by `cdcf_review_maybe_upgrade()`),
never in comments or posts, so nothing exposes them publicly. Design:
`docs/superpowers/specs/2026-10-15-project-review-design.md`.

Access is derived, not granted: a signed-in user is a member when their
`author_team_member` bio (any language) is listed in the English About page's
`technical_council`, `ecclesial_council` or `team_members` (Board) field.
Technical and Ecclesial members vote; Board members decide; everyone discusses.
Administrators who are not members have no access. **Projects → Review access** in
wp-admin lists every seat and whether a WordPress user is linked to it.

Attachments are stored under `CDCF_REVIEW_STORAGE_DIR` (define it in
`wp-config.php`, outside the web root) or, when unset, under
`wp-content/uploads/cdcf-review/` behind deny-all guard files; the web server
must also deny that path, and **Projects → Review access** shows a warning
while the fallback is in use. Uploads need the web server and PHP to accept
bodies of at least 8 MB (`client_max_body_size`, `upload_max_filesize` 6M,
`post_max_size` 8M); the local Docker stack sets these.

The frontend lives at `/[lang]/review` (list) and `/[lang]/review/[id]`
(workspace), backed by `lib/review-api.ts` (server-only) and the
`app/api/review/*` route handlers. All review Markdown is rendered through
`components/review/MarkdownView.tsx` (no raw HTML, no remote images).
Entries are written in `components/review/ReviewEditor.tsx`: a visual
TipTap editor with a toolbar (default) or a Markdown textarea with preview,
chosen per browser. Both store Markdown; text the visual editor cannot hold
without changing what readers see (tables, images, footnotes) stays in the
Markdown editor.

Community project referrals enter the same
review as submissions (`kind = referral`). Councils vote Accept or Reject and a
Board member decides; the outcome is stored as `community` or `reject`, and a
review body is optional for a referral (required for a submission). Emails to
the referrer say "the project you referred" and the status page uses referral
wording (`statusHeadingKeys()` in `lib/submission-status-ui.ts`). Migration v4
backfills referrals already pending into review; a backfill that loses its lock
leaves the schema version unset, so the next request retries it. The new-referral
admin email and the dashboard widget point to the review workspace. `kind` is
exposed on `/review/projects`, `/review/projects/{id}`, `/review/inbox` and
`/submission-status/{id}`. Design:
`docs/superpowers/specs/2026-10-21-community-referral-review-design.md`.

Submitters follow their review at `/[lang]/submission-status/[id]` with no
account. Every submitter email (`includes/review/email-strings.php`, six
languages) carries a new random token, stored only as a SHA-256 hash, which
replaces the previous one only once the email has actually been sent (so a
failed email leaves the working link in place). The link points to
`/api/submission-status/{id}/open`, which moves the token into an
`httpOnly` cookie (`cdcf_status_{id}`) and redirects to the clean page.
The emailed `/api/submission-status/{id}/open?t=…` URL (token included) appears
in the frontend's web-server access log and in browser history; this is
inherent to an emailed link and bounded by rotation (every submitter email
issues a new token).
A Board member decides in the workspace. `includes/review/decision.php` applies the outcome first and records the decision only if that succeeds. A community-project conversion keeps the post id, maps the fields to the `community_project` field group, and rolls back if publishing fails. An administrator who publishes a submission still under review in wp-admin records an `admin_override` decision (no submitter email). The edit screen shows a notice pointing to the workspace.
Review emails go through the Redis queue (`cdcf_review_email` job) when
the queue plugin is active, otherwise inline — never WP-Cron. The queue
plugin keeps job records in MySQL, so a queued submitter email stores only
the project id, template and variables; the address, link and token are
worked out when the job runs.

Phone notifications are a per-device switch at the bottom of the bell
(`components/review/PushToggle.tsx`, `lib/push-client.ts`). Turning it on
registers `public/sw.js` (no `fetch` handler; clicks open same-origin URLs only)
and saves the browser's Web Push subscription through `/api/push/*`, which
reaches the `cdcf/v1/push` routes in the table above. WordPress sends only when
both VAPID constants are set; unset, `/api/push/key` returns an empty key and
the switch is hidden. Signing out removes the device's subscription first.
iPhone delivers only to a site added to the Home Screen. See
[docs/push-notifications.md](docs/push-notifications.md).

Members see every event in the header bell (`components/review/NotificationBell.tsx`,
which polls `/api/review/inbox/count` every 55 seconds while the tab is visible, just inside
the 60-second bearer-token cache, and again on navigation) and on
`/[lang]/review/inbox`. Notifications are written for the members of the
moment, so someone who joins later (a new council seat, or a bio linked to an
account created afterwards) is caught up on their first bell, inbox or list
request after the roster changes: `cdcf_review_catch_up_notifications()` adds
the events of projects still under review that they lack, without email.
Which events are also pushed or emailed is each user's choice on
`/[lang]/notifications/settings` (`includes/notices/preferences.php`): by default
every event is pushed, and a new submission, a submitter's answer, a decision, an
administrator override and a reply to one's own review are emailed. The member
who acted gets neither. A new event type needs a kind in
`cdcf_notification_kind()`, otherwise only the bell shows it.
Member emails are in the member's WordPress locale, carry no review content, and are
queued holding only the user and event ids; the migration's backfilled overrides are
never emailed. Without the queue plugin they are sent inline, and a mailer error is
logged without failing the request.

### Articles from Substack

`POST /import-substack` (`includes/substack/`) brings the Foundation's Substack
posts into WordPress so that they can be translated. Design:
`docs/superpowers/specs/2026-12-17-substack-translations-design.md`.

- A post is stored once, as an ordinary article with its Substack address in
  the `substack_url` field (GraphQL `postSettings.substackUrl`), which its
  translations also carry. The original is the one without `translated_from`.
  It also keeps Substack's number for the post (`_cdcf_substack_id`) and is
  found by it first, so a post whose address changes is followed: the new
  address is written to the original and its translations.
- Its author is the WordPress user with the byline's Substack handle. Without
  one the post waits, so that nothing appears under the wrong name.
- Publishing makes the author's account public. An account made by website
  sign-in has its email address in its nicename, so the import first replaces
  that with one made from the display name. The avatar of such an account, whose
  address is a hash of the email, is shown only to administrators
  (`includes/private-avatar.php`).
- The fingerprint of the text (`_cdcf_substack_fingerprint`) is stored last: a
  post without it was interrupted, and the next run completes it.
- The 25 newest posts are read again on each run. When the text has changed,
  it is translated again, except where `translation_reviewed` is ticked. A
  translation that failed, or that no worker finished within six hours, is
  queued again and listed under `retried` with the reason.
- To withdraw an article or one translation, set it to draft. The import then
  leaves it alone. One that is deleted, by hand or by the trash after 30 days,
  is remembered in the `cdcf_substack_deleted` option (by number and by
  address) and not brought back.
- An embedded tweet becomes a quotation of its text with its author and a
  "View on X" link; an embedded Substack post, a link under its title.
- At most 10 new posts are stored per run; the rest follow on the next.
- `.github/workflows/import-substack.yml` calls the endpoint once a day, and can
  be started by hand. It warns about posts that wait and fails on errors.
- On the website, our copy of the original names Substack as its canonical
  address and is left out of lists and the sitemap. It exists so that the
  language switch on a translation leads somewhere. Translations are ordinary
  articles, and their note links to the original on Substack.

The translation job sets `<pre>` blocks with a `<code>` aside, so code never
reaches the AI (a job whose code cannot be set aside fails); other preformatted text, such as a poem, is translated. An
answer with a text missing fails the job, and nothing of it is saved. A new
translation of a published article takes its original's date.

### Articles written on the website

`/[lang]/my-articles` (list) and `/[lang]/my-articles/[id]` (editor) let anyone
WordPress lets write articles do so without wp-admin. WordPress decides
everything (`includes/handlers/my-articles.php`); the account menu shows the
link after `/api/my-articles/check`.

- Only the caller's own originals are listed. One last written elsewhere opens
  only when the editor gives its text back unchanged (`lib/keeps-whole-text.ts`),
  so that footnotes, captions and blocks are never flattened; the save says so
  with `lossless`. One imported from Substack is edited on Substack.
- A scheduled article or event (`future`), wherever it was scheduled, is
  published by a delayed queue job (`CDCF_Publish_Job`,
  `includes/scheduled-publish.php`), with WP-Cron as fallback. The job publishes
  only what is still scheduled and due, under the lock the editor saves with, so
  moving or cancelling needs no cleanup.
- Translations start when the article goes public, not when it is scheduled
  (`_cdcf_translate_on_publish`). Whoever schedules or publishes it must have the
  right to translate it, or the request is dropped. A job two minutes after
  publication queues again the languages that no queue had accepted.
- Unsaved changes are kept in local storage, per author (`lib/article-backup.ts`),
  and restored on the next visit; only a successful save of them or the author
  clears them. When they cannot be kept, leaving the page asks first.
  When the article was saved elsewhere since, the author chooses.
- An author can delete a draft that was never public (`_cdcf_was_public`: `0`
  for one begun on the website, `1` from publication on; without it, only a draft
  that WordPress never dated). It goes to WordPress's trash, where an administrator can restore it.
- Preview (`/api/my-articles/{id}/preview`) turns on draft mode after WordPress
  confirmed that the article is the caller's. The cookie naming the previewed
  post is signed with `AUTH_SECRET` (`lib/wordpress/preview.ts`), or an author
  could change it to read any draft. It lasts an hour, or until sign-out.

### Events written on the website

`/[lang]/my-events` (list) and `/[lang]/my-events/[id]` (editor) do the same for
events, in any language. Design:
`docs/superpowers/specs/2026-12-26-events-editor-design.md`; for authors:
[docs/events.md](docs/events.md#writing-an-event-on-the-website).

- Saving, scheduling, previewing, deleting and kept changes are the articles'
  code (`includes/handlers/my-articles.php` takes the post type,
  `lib/writing-routes.ts`, `components/articles/useEditorSession.ts`), so its
  errors keep their `article_*` codes. `includes/handlers/my-events.php` adds the
  details and `includes/event-details.php` reads, checks and writes them.
- The website reads the shared details from the English version when it is
  public, else from the version of the page. A save therefore writes them to
  **every** version, under the lock that creating the versions also takes, and
  `version` covers them all, so a change made in wp-admin is never overwritten.
  Someone who may not edit every version gets the event read-only (`locked`).
- Venue and city are texts: when they change, every version gets the new wording
  at once and is translated again.
- Text changed while an older one is being translated is always translated again
  (`requeued`), or the old text would come back.
- When the start of an event that is public in any language changes, `change`
  says why: `correction`, or `rescheduled`, for which WordPress sets the status
  and the previous start (the one shown until now). Without it the save is refused (`event_change_needed`).
- Highlights and write-up are stored in the original alone and reach the other
  versions by translation; emptied, they are emptied in all. The write-up has its
  own hash (`_cdcf_web_writeup`) for whether the editor keeps it whole, and one
  from wp-admin is sent with its paragraphs, which ACF stores without.
- A version that is not public is no `translation` to visitors in GraphQL
  (`cdcf_hide_unpublished_event_version()`); otherwise each of its details would
  be an error, and the website would show neither the event nor the list.
- ACF removes slashes when it stores: pass texts through `wp_slash()`.

### Comments

Comments on articles are WordPress's own, written and moderated on the website.
Design: `docs/superpowers/specs/2026-12-26-article-comments-design.md`.

- They belong to the original of an article, so all versions share one
  conversation (`cdcf_commented_article()`). Each keeps the language of the page
  it was written on (`_cdcf_comment_lang`).
- The rules are in `includes/comments/comments.php`. A comment waits for approval
  when its writer has none approved, had one marked as spam since the last
  approval, or sends more links than `comment_max_links`. The article's author,
  editors and administrators moderate, and do not wait there themselves.
- Threads have one level. An answer keeps its thread in `_cdcf_thread`, because
  WordPress moves answers up when the comment above them is erased.
- Neither names nor email or network addresses are stored with a comment. Names
  are read from the account; without one it is by a former member.
- Every comment is stored as waiting. `cdcf_publish_comment()` then makes it public
  in one statement, if it still waits and its writer is still trusted; an approval
  uses it too. Whatever fails, the comment waits: never insert one as approved.
- Create comments with `wp_insert_comment()` only. Every other way is refused
  (`includes/comments/lockdown.php`, `403 comments_on_website`): the form, REST
  and GraphQL mutations, XML-RPC, pingbacks and replies on wp-admin's Comments
  screen. A comment's text is changed by moderators in wp-admin only. WordPress's own comment lists are for users with `moderate_comments`,
  and there are no comment feeds.
- Decisions on wp-admin's Comments screen have the same effects, as notices hang
  on `transition_comment_status` (`includes/comments/notices.php`). A decision
  marks the notice read for the other moderators. Notices hold the comment's
  number, never a name or its text.
- Spam and rejected comments on articles are erased 30 days after the decision. This and the
  clean-up after deleted accounts run on `cdcf_daily`, which the queue worker's
  daily request fires (`/update-disposable-domains`), and on visits to wp-admin.
- An article behind a password has no comments.
- The article page renders `components/comments/Comments.tsx`, which loads the
  conversation in the browser (`/api/article-comments/{id}`), so the page itself
  is the same for everyone. A preview has none. The text is shown as
  typed, never as HTML; its links are `ugc nofollow`.
- A text not posted yet is kept in the browser tab per account
  (`lib/comment-drafts.ts`), so that the next person to sign in does not find it.
- Every change names the account whose view it was made from (`X-CDCF-Account`,
  `asAccount()`). `signedIn()` refuses it with `409 account_changed` when another
  account has signed in since, or it would be done in that one's name.
- In the browser, changes are made one after the other and loading waits for them
  (`useConversation.ts`), so that the form in which a change was made is still
  there when its answer comes. A request is given up after 30 seconds.
- A notice links to `#comment-{id}`, which `useCommentTarget.ts` brings into
  view, also on the page that is already open.

### Translation activity

Signed-in authors, bio owners, editors and administrators see their
translations run in the navbar (`components/activity/`, beside the bell).
Design: `docs/superpowers/specs/2026-12-18-translation-activity-design.md`;
setup: [docs/translation-activity.md](docs/translation-activity.md).

- Scope is decided by WordPress (`cdcf_activity_role()`, `includes/handlers/activity.php`)
  and enforced by the website server, never the browser: administrators see every
  translation and the queue's other jobs (state only), editors every article
  and event, authors their own, bio owners their own bio.
- `cdcf_process_translation()` records its progress on the target post
  (`_cdcf_translation_step`, `_steps`, `_step_at`). A translation round (the
  languages queued together for one original) is kept in `_cdcf_translation_round`
  on the original (`includes/activity/rounds.php`).
- Every status change, step and notice is published to the Redis channel
  `cdcf:activity` (`includes/activity/publish.php`), best-effort: a Redis outage
  never fails a job, and after one failed publish the request publishes no
  more, so a lost connection is not retried on every event. The event never carries email addresses or job payloads.
- The website subscribes once per process (`lib/redis.ts`, `REDIS_URL`) and
  streams to browsers as Server-Sent Events at `/api/activity/stream`. The
  indicator falls back to `/api/activity` once a minute when the stream is lost.
- Notices are rows of `{prefix}cdcf_notifications` (bell, push for devices that turned notifications on, and email for users who asked for it in their notification settings).
  A failure is noticed only after the last automatic retry has failed.
  A `new_article` notice (`data` `{title, lang, link}`; `link` is the article, or
  its Substack address for a Substack original) goes to every signed-in reader
  whose reader language is the article's, when it is first published, except its
  author and its original's author. The launch cutoff (option
  `cdcf_new_article_notices_since`) is compared with the original's publication
  date, so translations of older articles stay silent. The announcement is
  claimed once, under a lock, and given up when the job finds the article
  unpublished or without a reader language, or writes nothing.
  `/deploy-translation` publishes a new translation only after its language,
  links and origin are set (a translation whose origin cannot be stored stays a
  draft), refuses a source that is itself a translation, and answers `403`,
  changing nothing, to a caller who may not edit the source and the existing
  translation or, for a published or scheduled source, publish that post type.
  Deployed text counts as an automatic translation, and any earlier review is
  cleared, unless `reviewed` is `true`: a person wrote or checked it.
  Every signed-in user has the
  bell and the phone switch. The queued notice job (`CDCF_Notice_Job`) is never
  retried, so a broadcast cannot write its notices twice; after one failed
  enqueue the rest of the request delivers inline without trying again, and an
  inline error is logged and never breaks publishing. A phone notice opens the
  website only when its link is on the website's own host; any other link opens
  `/notifications`. A user keeps at most 10 devices (the oldest are removed; a
  failed removal fails the save). Another account's device moves only with its
  keys (else `409`), and inline pushes stop after 5 seconds.
  Review notices keep their own tables.
- Deleting an account deletes its devices and its notices, those of the review
  included (`includes/account-deletion.php`). A new table with rows that belong
  to one user goes into `cdcf_account_tables()`.

### Zitadel bearer authentication

`wordpress/themes/cdcf-headless/includes/auth/zitadel-bearer.php` hooks `determine_current_user` at priority 20 and accepts `Authorization: Bearer <access_token>` headers issued by the umbrella Zitadel at `https://auth.catholicdigitalcommons.org`. The Next.js frontend uses this on user-initiated REST writes (e.g. the upcoming bio self-edit flow) so the user's WP REST capability check enforces the same authorization the WP admin UI would. Behaviour:

- **Audience verification first** (before any network round-trip). The token must be a JWT (configured via `OIDC_TOKEN_TYPE_JWT` in cdcf-infra) and its `aud` claim must contain at least one entry from a **comma-separated allow-list** in the `CDCF_ZITADEL_EXPECTED_AUD` constant in `wp-config.php`. The shared WP backend serves both production (`catholicdigitalcommons.org`) and non-production (`staging.catholicdigitalcommons.org` + `localhost:3000` dev) frontends, each registered as its own Zitadel client and minting tokens with a different `aud` — so the constant typically holds two client IDs, e.g. `define('CDCF_ZITADEL_EXPECTED_AUD', '<prod_client_id>,<nonprod_client_id>')`. Without this check, a token validly issued by Zitadel for a sibling property (LitCal/OntoKit/BibleGet) would otherwise pass the email-based WP user lookup, because umbrella login names are emails globally (`UserEmailAsUsername=true`). `CDCF_ZITADEL_EXPECTED_AUD` defaults to `''`, and an empty / whitespace-only / all-comma value parses to `[]` and fails every audience check closed — no Bearer token is accepted at all until the constant is set. The constant's value comes from the handoff produced by `cdcf-infra/auth/setup-zitadel.sh --provision-cdcf-website` (which emits both client IDs).
- **Userinfo round-trip** validates the token's signature, expiry, and revocation status against `/oidc/v1/userinfo`; accepts only when `email_verified=true` AND a `sub` claim is present. The `sub` claim is the immutable cross-system identity primary key — without it the validator refuses to resolve or auto-provision.
- **User resolution + auto-provisioning** (Phase 5, supersedes prior "no auto-provisioning" stance for the Subscriber path):
  1. Look up by Zitadel `sub` claim, stored as WP user meta `cdcf_zitadel_sub`. If found and the claim's email differs from `wp_users.user_email`, update the WP email so the two stay in sync — **never create a second WP user**. This is the email-drift sync that lets a Zitadel user change their email without losing their WP identity.
  2. Fallback: look up by email (one-time migration for WP users created before the sub binding existed). On match, write `cdcf_zitadel_sub` user-meta so future requests take the fast path.
  3. Auto-provision a Subscriber if both lookups miss. WP `user_login` = full email (immutable per WP, matches the umbrella Zitadel `UserEmailAsUsername=true` invariant at creation time); `user_pass` is randomly generated and never surfaced — sign-in must always flow through Zitadel. The Zitadel `name` claim seeds `display_name`, falling back to the email. Creation runs under a MySQL advisory lock per `sub` and looks the user up again first: the header sends several requests at once after a first sign-in, and `wp_insert_user()` alone lets each create an account with the same email. If several accounts carry one `sub`, the oldest is used.
- **Transient cache** of accepted `(sha256(token) → user_id)` pairs for 60 seconds — raw tokens never land in the WP options table.
- **Fails closed on every unhappy path** (opaque non-JWT token, wrong audience, non-200 userinfo, malformed JSON, `email_verified !== true`, missing `sub` claim, auto-provision failure): returns the previous filter's `$user_id` unchanged so Application Passwords + auth cookies + other auth methods keep working untouched. "No WP user match" is **not** a fail-closed case anymore — see the user-resolution + auto-provisioning bullet above.
- Tunable knobs are class-level constants: `CDCF_ZITADEL_USERINFO_URL`, `CDCF_ZITADEL_BEARER_CACHE_TTL`, `CDCF_ZITADEL_USERINFO_TIMEOUT`, `CDCF_ZITADEL_EXPECTED_AUD`.

The Python CLI (`scripts/cdcf_api.py`) continues to use Application Password auth — it has no Zitadel access token to present.

## Adding a New Language

1. Add locale to `src/i18n/routing.ts` → `locales` array
2. Create `messages/<locale>.json`
3. Add label in `components/LanguageSwitcher.tsx` → `localeLabels`
4. Add mapping in `lib/wordpress/api.ts` → `LOCALE_MAP`
5. Add language in WordPress Polylang settings

## Python API Client (`scripts/cdcf_api.py`)

A Python client library and CLI that wraps all `cdcf/v1` REST endpoints and WPGraphQL queries. It reads credentials from env files internally so secrets are never exposed. Credential loading is target-aware:

- Default / `--target local` — merges `.env` then `.env.local` (localhost docker-compose stack)
- `--target staging` — merges `.env` then `.env.staging` (staging frontend; today shares the production WP backend)
- `--target production` — merges `.env` then `.env.production` (live `cms.catholicdigitalcommons.org`)

Default is `local`. Pass `--target production` (or `--target staging`) to act against the live or staging sites — for example to revalidate a path or fix a content typo. The override files are gitignored; the example templates are `.env.<target>.example`.

**IMPORTANT: NEVER read, cat, or access `.env.local`, `.env.staging`, or `.env.production` directly.** They contain secrets (API keys, passwords). Always use the Python client instead, which loads credentials internally.

**Always use the CLI interface** (`scripts/.venv/bin/python scripts/cdcf_api.py <command>`) — never try to import `cdcf_api` directly in inline Python (`python -c`), as the module is not on `PYTHONPATH` and will fail with `ModuleNotFoundError`. If you need programmatic access beyond what the CLI offers, run: `scripts/.venv/bin/python -c "import sys; sys.path.insert(0, 'scripts'); from cdcf_api import CdcfClient; ..."`

### Setup

```bash
uv venv scripts/.venv
uv pip install -r scripts/requirements.txt --python scripts/.venv/bin/python
```

### CLI Usage

```bash
# Post meta / ACF fields
scripts/.venv/bin/python scripts/cdcf_api.py get-post --post-id 702 --post-type team_member
scripts/.venv/bin/python scripts/cdcf_api.py get-meta --post-id 702 --post-type team_member --field member_title
scripts/.venv/bin/python scripts/cdcf_api.py update-meta --post-id 702 --post-type team_member --fields '{"member_title": "AI Specialist"}'

# REST API calls
scripts/.venv/bin/python scripts/cdcf_api.py get-relationship --post-id 5 --field team_members
scripts/.venv/bin/python scripts/cdcf_api.py create-team-member --title "Name" --content "<p>Bio</p>" --council technical_council
scripts/.venv/bin/python scripts/cdcf_api.py create-team-member --title "Name" --content "<p>Bio</p>"  # project-only member, no council
scripts/.venv/bin/python scripts/cdcf_api.py create-academic-collaboration --title "University Name" --collab-description "Description" --collab-university "University"
scripts/.venv/bin/python scripts/cdcf_api.py translate-post --source-id 255 --target-lang it

# GraphQL queries
scripts/.venv/bin/python scripts/cdcf_api.py get-translation-ids --post-id 5
scripts/.venv/bin/python scripts/cdcf_api.py get-post-language --post-id 12 --post-type project
scripts/.venv/bin/python scripts/cdcf_api.py graphql --query '{ pages(first: 5) { nodes { databaseId title } } }'

# Generic REST calls (any endpoint)
scripts/.venv/bin/python scripts/cdcf_api.py rest-post cdcf/v1/update-disposable-domains
scripts/.venv/bin/python scripts/cdcf_api.py rest-post cdcf/v1/flush-opcache
scripts/.venv/bin/python scripts/cdcf_api.py rest-get wp/v2/posts --params '{"per_page": 5}'

# Cache revalidation (local stack)
scripts/.venv/bin/python scripts/cdcf_api.py revalidate --path /about

# Cache revalidation against the live production site
scripts/.venv/bin/python scripts/cdcf_api.py --target production revalidate --path /it/simbolismo-del-logo

# Pause/resume the queue worker (used by the deploy workflow)
scripts/.venv/bin/python scripts/cdcf_api.py maintenance --action begin --duration 300
scripts/.venv/bin/python scripts/cdcf_api.py maintenance --action end
```

See `docs/python-api-client.md` for full documentation of all commands and library usage.

## Environment Variables

**NEVER read `.env.local` directly — it contains secrets.** Use the Python API client (`scripts/cdcf_api.py`) to interact with the CMS, which loads credentials internally.

Required in `.env.local` (Next.js) or `.env` (Docker Compose):

- `WP_GRAPHQL_URL` — GraphQL endpoint, host-perspective (e.g. `http://localhost:8000/graphql` in dev). The dockerized `nextjs` service in `docker-compose.yml` overrides this to `http://wordpress/graphql` for its own runtime when `--profile production` is active.
- `WP_REST_URL` — WordPress REST base URL, same host-perspective convention as above (used by `npm run dev` on the host and by `scripts/cdcf_api.py`)
- `WP_APP_USERNAME`, `WP_APP_PASSWORD` — WordPress Application Password (used by the Python client)
- `WP_PREVIEW_SECRET` — Shared secret for preview + revalidation
- `CDCF_CLIENT_IP_SECRET` — Signs the visitor address forwarded to WordPress on public requests (see [Visitor address on public endpoints](#visitor-address-on-public-endpoints)); WordPress needs the same value as a `wp-config.php` constant or env var
- `WP_DB_ROOT_PASSWORD`, `WP_DB_NAME`, `WP_DB_USER`, `WP_DB_PASSWORD` — Database config
- `AUTH_ZITADEL_ID`, `AUTH_ZITADEL_SECRET`, `AUTH_ZITADEL_ISSUER`, `AUTH_ZITADEL_ORG_ID`, `AUTH_SECRET` — Auth.js v5 OIDC client config (see `lib/auth.ts`). The client_id/secret come from cdcf-infra's `setup-zitadel.sh --provision-cdcf-website` handoff. The issuer is environment-dependent: deployed environments (staging/production) use `https://auth.catholicdigitalcommons.org`; LOCAL development uses `http://localhost:8090`, the Zitadel in this repo's own compose stack — see the README's "Local Identity Provider (Zitadel)" section. `AUTH_ZITADEL_ORG_ID` is the CDCF Org ID (read by `lib/auth.ts:69`). It is **optional**: unset, `buildOrgScope()` contributes no scope and Zitadel authorizes any instance-wide user, so CDCF Org members still sign in. Set it to scope authentication to the CDCF Org — that routes registrations into it and rejects sign-ins from sibling-property Orgs and from the umbrella IAM admin. A value from the wrong instance (the production Org ID against a local Zitadel, say) does fail sign-in, in a way that looks like a credentials problem. `AUTH_SECRET` is generated per-env via `openssl rand -base64 32`. Each frontend (prod vs non-prod) pins **its own** `AUTH_ZITADEL_ID` (the one its sign-in flow uses). On the **shared** WordPress backend, `wp-config.php` must define `CDCF_ZITADEL_EXPECTED_AUD` as a **comma-separated allow-list of BOTH client IDs** — see [Zitadel bearer authentication](#zitadel-bearer-authentication) above for the full shape. Setting only one client ID there would 403 tokens minted by the other frontend.
- `REDIS_URL` — Redis ACL user that may only subscribe to `cdcf:activity`, for the live translation activity stream. Set it only in the deployed frontend's environment, never with a `NEXT_PUBLIC_` prefix; unset turns the stream off and the indicator refreshes once a minute. See [docs/translation-activity.md](docs/translation-activity.md)
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CDCF_DONATION_MAIL_SECRET`, `NEXT_PUBLIC_SITE_URL` — donations (`/donate`). `CDCF_DONATION_MAIL_SECRET` signs the calls to the WordPress donation mail endpoints and must equal the `wp-config.php` constant of the same name; staging and production share it because they share the WordPress backend. WordPress also takes `CDCF_FOUNDATION_EIN`, `CDCF_FOUNDATION_ADDRESS`, `CDCF_DONATION_TEST_INBOX` and `CDCF_DONATION_NOTIFY_INBOX`. See `docs/donations.md`
- Docker Compose reads `.env` not `.env.local` for variable substitution

## Deployment

Deploys via GitHub Actions (`deploy.yml`, SSH tar + scp). A published GitHub **release** always deploys to **production**. A manual `workflow_dispatch` takes an `environment` input (`production` or `staging`) that **defaults to `staging`**.

**The target controls what ships:**

- **`production`** — ships **both** the Next.js frontend **and** the WordPress backend (theme + plugin tarballs, plugin activation, OPcache flush). Use this for any change under `wordpress/themes/**` or `wordpress/plugins/**` — `functions.php`, REST handlers/routes, CPT/ACF registration, etc.
- **`staging`** — ships **only** the Next.js frontend. All WordPress theme/plugin steps are gated on `env.ENVIRONMENT == 'production'` and are **skipped** on staging (staging shares the production WP backend, so it must never push theme/plugin from a staging deploy).

> ⚠️ A bare `gh workflow run deploy.yml` runs as **staging**, so backend changes are **not** deployed — yet the run still succeeds (the frontend ships and smoke tests pass). Symptom: a new `cdcf/v1` route 404s or theme behaviour is unchanged after a "green" deploy. Always pass `-f environment=production` for backend changes.

```bash
# Deploy frontend + backend (theme/plugin changes) — after pushing to main:
gh workflow run deploy.yml -f environment=production

# Deploy frontend only (Next.js):
gh workflow run deploy.yml -f environment=staging   # or just: gh workflow run deploy.yml

# Confirm the WP theme/plugin steps actually ran (must be `success`, not `skipped`):
gh run view <run-id> --json jobs \
  -q '.jobs[].steps[] | select(.name|test("WP theme|OPcache|plugins")) | "\(.conclusion)\t\(.name)"'
```

The scp upload step occasionally fails transiently with `kex_exchange_identification: read: Connection reset by peer` (VPS SSH rate-limit after back-to-back deploys) — just re-run.

<!--
  Everything below is written and re-added by `next dev` (see
  node_modules/next/dist/server/lib/generate-agent-files.js). It opens with its
  own H1, which trips MD025/single-title in a file that already has one, so
  `npm run lint:md` fails on every tree where the dev server has run — and on
  CLAUDE.md / GEMINI.md too, since both are symlinks to this file.

  The rule is disabled from here to EOF rather than repo-wide, so MD025 still
  protects every other document. The directive sits ABOVE the BEGIN marker on
  purpose: the generator rewrites only the span between its markers, preserving
  content before and after, so this comment survives regeneration.
-->
<!-- markdownlint-disable MD025 -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
