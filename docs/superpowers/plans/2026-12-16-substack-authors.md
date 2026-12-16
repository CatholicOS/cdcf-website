# Substack Authors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show an author's Substack articles beside their WordPress articles on their author page, and link bylines to it.

**Architecture:** An administrator-only ACF field stores a Substack handle on the WordPress user. The theme publishes a `substackAuthors` GraphQL list with a few chosen fields. The website reads it in its own query, matches it to the handles in Substack's archive, and uses one author directory for author pages, the authors list, the sitemap and bylines.

**Tech Stack:** WordPress theme (PHP, ACF, WPGraphQL), Next.js App Router, next-intl, Vitest, PHPUnit with Brain Monkey.

**Spec:** `docs/superpowers/specs/2026-12-15-blog-navigation-design.md` ("Authors", "Constraints")

## Global Constraints

- Match on handle only, never on name.
- Only administrators (`manage_options`) can see or write the handle.
- `substackAuthors` never returns a login, nicename, nickname, email or avatar (its address is a hash of the email).
- `substackAuthors` is a query of its own; when it fails, every page renders as today.
- A Substack outage never hides WordPress articles or an author page.
- Public author URLs use `deriveAuthorSlug()`.
- New PHP include files start with `defined('ABSPATH') || exit;`.
- Read `node_modules/next/dist/docs/` before changing Next.js code.

## Review Focus

- A user whose display name is an email address must not be listed. (Task 2)
- A handle typed as `@Name` or as a profile URL must still match. (Task 1)
- Someone with both WordPress articles and a handle appears once. (Task 3)
- The RSS fallback has no handles: bylines are plain text, nothing breaks. (Tasks 3, 5)
- A post by two people, one linked: one link, one plain name. (Task 5)

---

### Task 1: The handle field

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/admin/substack-handle.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require, filters, field in `group_author_profile`), `tests/bootstrap.php`
- Test: `wordpress/themes/cdcf-headless/tests/SubstackHandleTest.php`

**Interfaces:**

- Produces: user meta `substack_handle` (field key `field_substack_handle`), lowercase, no `@`.
- Produces: `cdcf_normalize_substack_handle(string $value): string`, empty when not a handle.
- Produces: `cdcf_guard_substack_handle_field($field)`, `cdcf_guard_substack_handle_update($check, $value, $post_id, $field)`, `cdcf_validate_substack_handle($valid, $value, $field, $input)`.

- [x] **Step 1: Write failing tests**
  - `test_normalizes_a_handle`: `johnrdorazio`, `@JohnRDorazio`, `https://substack.com/@johnrdorazio/` all give `johnrdorazio`; `John D'Orazio` and an empty string give `''`.
  - `test_only_administrators_see_the_field`: with `manage_options` the field array is returned, without it `false`.
  - `test_refuses_a_write_by_anyone_else`: without `manage_options` returns `false`; an earlier non-null `$check` and any other field key pass through.
  - `test_rejects_a_value_that_is_not_a_handle` and `test_rejects_a_handle_another_user_has`: a message string; an empty value and the user's own handle return `$valid`.
- [x] **Step 2: Run** `composer test --working-dir=wordpress/themes/cdcf-headless`. Expected: the new tests fail, functions undefined.
- [x] **Step 3: Implement**, following `author-profile-guard.php`. Register `acf/prepare_field/key=`, the bare `acf/pre_update_value` (it has no `/key=` form), `acf/validate_value/key=`, and `acf/update_value/key=` for normalizing.
- [x] **Step 4: Add the field**: type `text`, label "Substack handle", `show_in_graphql` and `show_in_rest` false, instructions "The name after @ on this person's Substack profile. Their Substack articles then appear on their author page, which becomes public."
- [x] **Step 5: Run the suite.** Expected: PASS.
- [x] **Step 6: Commit** `feat: store an author's Substack handle`

### Task 2: The public list

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/substack-authors.php`
- Modify: `functions.php` (`graphql_register_types`), `tests/bootstrap.php`
- Test: `wordpress/themes/cdcf-headless/tests/SubstackAuthorsTest.php`

**Interfaces:**

- Produces: `cdcf_substack_authors(): array`, rows with `databaseId`, `handle`, `name`, `firstName`, `lastName`, `description`, `url`, `teamMemberId` (0 becomes null).
- Produces: GraphQL type `SubstackAuthor` with those fields and root field `substackAuthors: [SubstackAuthor]`.

- [x] **Step 1: Write failing tests**
  - `test_lists_users_with_a_handle`: one row with exactly the eight keys above.
  - `test_never_lists_a_name_that_is_an_email_address`: display name `a@example.org` is left out.
  - `test_links_the_bio`: `author_team_member` `['702']` gives `teamMemberId` 702.
- [x] **Step 2: Run the suite.** Expected: the three fail.
- [x] **Step 3: Implement** with `get_users()` on non-empty `substack_handle`, ordered by ID.
- [x] **Step 4: Run the suite.** Expected: PASS.
- [x] **Step 5: Check on local WordPress**, signed out: give a subscriber a handle; `substackAuthors` lists them; `users` still does not; `user(id:)` for them is still null. Remove the handle.
- [x] **Step 6: Commit** `feat: list Substack authors for the website`

### Task 3: One author directory

**Files:**

- Create: `lib/author-directory.ts`, `lib/author-directory.test.ts`
- Modify: `lib/substack.ts`, `lib/wordpress/{queries,types,api}.ts`, and their tests

**Interfaces:**

- Produces: `SubstackPost.authors: { name: string; handle: string | null }[]`, replacing `author: string`. Handles are lowercase; RSS gives `handle: null`.
- Produces: `getSubstackAuthors(): Promise<WPSubstackAuthor[]>`, `[]` on any error.
- Produces: `DirectoryAuthor = { author: WPAuthor; nicename: Nicename | null; handle: string | null }`; `WPAuthor` gains `databaseId`.
- Produces: `getAuthorDirectory(): Promise<DirectoryAuthor[]>`, `findAuthor(directory, slug)`, and `postsByHandle(posts: SubstackPost[], handle: string | null): SubstackPost[]`.

- [x] **Step 1: Write failing tests**
  - Archive: bylines give names and lowercase handles, in order; a byline without a handle gives null.
  - RSS: the creator becomes one author with a null handle.
  - Directory: a user in both lists appears once, with nicename and handle; a Substack-only author has a null nicename; a failed `substackAuthors` leaves today's authors.
  - `findAuthor` matches the derived slug first, then the nicename.
  - `postsByHandle` returns co-written posts, and nothing for a null handle.
- [x] **Step 2: Run** `npm test`. Expected: the new tests fail.
- [x] **Step 3: Implement.** Join on `databaseId`. Replace `getAuthorByDerivedSlug` with `findAuthor`.
- [x] **Step 4: Run** `npm test` and `npx tsc --noEmit`. Expected: PASS once callers use `authors`.
- [x] **Step 5: Commit** `feat: match Substack bylines to authors`

### Task 4: Author pages, authors list, sitemap

**Files:**

- Modify: `app/[lang]/blog/authors/[slug]/page.tsx`, `app/[lang]/blog/authors/page.tsx`, `app/api/sitemap/[lang]/route.ts`
- Test: `app/[lang]/blog/authors/[slug]/page.test.ts`

**Interfaces:**

- Consumes: Task 3's directory functions; `mergeFeed()` from `lib/blog-list.ts`.

- [x] **Step 1: Write failing tests**
  - Both kinds of article are listed, newest first.
  - A Substack-only author's page renders without a WordPress posts query.
  - With no Substack posts, the WordPress articles remain.
  - An unknown slug is still a 404.
- [x] **Step 2: Run** `npm test`. Expected: the first two fail.
- [x] **Step 3: Implement**, passing `entries` and `substackLabels` to `BlogFeed` as the Blog page does.
- [x] **Step 4: Run** `npm test`. Expected: PASS.
- [x] **Step 5: Commit** `feat: show Substack articles on author pages`

### Task 5: Linked bylines

**Files:**

- Create: `components/blog/Byline.tsx`, `components/blog/Byline.test.tsx`
- Modify: `components/sections/BlogFeed.tsx`, `components/blog/ArticleIndex.tsx`, `lib/blog-list.ts`, and their tests

**Interfaces:**

- Produces: `FeedEntry` gains `byline: { name: string; href: string | null }[]`, filled by `mergeFeed(posts, substack, directory)`.
- Produces: `<Byline people={entry.byline} />`.

- [x] **Step 1: Write failing tests**
  - A linked Substack author shows the site name and links to the author page.
  - An unlinked one shows the Substack name as plain text.
  - Two authors, one linked: one link, one plain name, separated by a comma.
  - A WordPress article's byline links to its author page.
- [x] **Step 2: Run** `npm test`. Expected: the new tests fail.
- [x] **Step 3: Implement.** The whole card is covered by the title's link, so byline links need `relative z-10`.
- [x] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run format:check`, `npm run build`. Expected: all pass.
- [x] **Step 5: Commit** `feat: link bylines to author pages`

### Task 6: Check in a browser and document

- [x] **Step 1:** With handles on local users, view the Blog page, the index, the authors list and both kinds of author page, in English and Italian, at 375px and 1280px. Click a byline and a card title.
- [x] **Step 2:** Add the field, the list and the directory to `AGENTS.md`.
- [x] **Step 3: Commit** `docs: describe Substack authors`, then push and open the pull request.

## After the deploy

An administrator fills in **Substack handle** on three user profiles in WordPress: `johnrdorazio` (John R. D'Orazio), `creatednotcoded` (Stephanie Quesnelle) and `marcodelpin71` (Marco Del Pin, who already has an account). Until then nothing changes for readers.
