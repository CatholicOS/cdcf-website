# Translation Note Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tell readers when an article was translated by AI, and link to the original.

**Architecture:** The WordPress translation worker stores the original's language slug in a new ACF select on the translated post. The article page reads it with its own GraphQL query, separate from the article's, and renders a note.

**Tech Stack:** WordPress theme (PHP, ACF, Polylang, WPGraphQL), Next.js App Router, next-intl, Vitest, PHPUnit with Brain Monkey.

**Spec:** `docs/superpowers/specs/2026-12-15-translation-note-design.md`

## Global Constraints

- Blog articles only (`post_type === 'post'`).
- The article query (`POST_FIELDS`) must not ask for the new field: an older WordPress would reject the whole query and the article would 404.
- Locales: en, it, es, fr, pt, de.
- Read `node_modules/next/dist/docs/` before changing Next.js code.
- New PHP include files start with `defined('ABSPATH') || exit;`.

## Review Focus

- WordPress without the field (older theme): the article still renders, without a note. (Task 2)
- A translation made from another translation names the true original. (Task 1)
- The original itself is re-translated from one of its translations: the two must not name each other. (Task 1)
- The original is a draft or deleted: the note shows without a link. (Tasks 2, 3)
- A locale without its own translation shows the English fallback article: the note describes that English text. (Task 2)

---

### Task 1: WordPress records the original's language

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/translation-origin.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require it; new field in `group_post_settings`)
- Modify: `wordpress/themes/cdcf-headless/includes/translation.php` (call it in `cdcf_process_translation()` after the ACF copy loop, before auto-publish)
- Modify: `wordpress/themes/cdcf-headless/tests/bootstrap.php` (load the new file)
- Test: `wordpress/themes/cdcf-headless/tests/TranslationOriginTest.php`, `ProcessTranslationTest.php`

**Interfaces:**

- Produces: ACF select `translated_from` (key `field_translated_from`), value a locale slug or empty; GraphQL `postSettings.translatedFrom: [String]`; REST `meta.translated_from`.
- Produces: `cdcf_record_translation_origin(int $post_id, int $source_id, string $source_lang, string $target_lang): void`

- [ ] **Step 1: Write failing tests in `TranslationOriginTest.php`**, stubbing `get_field` and capturing `update_field` calls:
  - `test_records_the_source_language`: source has no mark; (99, 100, 'it', 'en') writes `['translated_from', 'it', 99]` only.
  - `test_a_translation_of_a_translation_names_the_true_original`: source 100 (en) marked `it`; (99, 100, 'en', 'de') writes `['translated_from', 'it', 99]` only.
  - `test_retranslating_the_original_makes_the_source_the_original`: source 100 (en) marked `it`; (99, 100, 'en', 'it') writes `['translated_from', 'en', 99]` and `['translated_from', '', 100]`.
- [ ] **Step 2: Add failing tests to `ProcessTranslationTest.php`**:
  - `test_records_the_original_language_on_a_translated_article`: `pll_get_post_language` returns `it`, target `en`; `update_field('translated_from', 'it', 99)` was called.
  - `test_does_not_record_an_origin_for_other_post_types`: `post_type` `project`; no `translated_from` write.
  - `test_does_not_record_an_origin_when_the_translation_fails`: `cdcf_openai_translate` returns a `WP_Error`; no `translated_from` write.
- [ ] **Step 3: Run** `composer test --working-dir=wordpress/themes/cdcf-headless`. Expected: the first four fail (function or write missing); the last two pass, as guards.
- [ ] **Step 4: Implement the function and its call**, guarded by `$source->post_type === 'post'`.
- [ ] **Step 5: Add the field** after `hide_from_blog`: type `select`, label "Automatically translated from", choices the slugs and names in `CDCF_LOCALE_NAMES`, `allow_null` 1, `default_value` empty, `show_in_graphql` and `show_in_rest` true. Instructions: "Filled in by the AI translation; readers see a note with a link to the original. Clear it once a person has reviewed or rewritten this translation."
- [ ] **Step 6: Run the suite again.** Expected: PASS.
- [ ] **Step 7: Commit** `feat: record which language an article was translated from`

### Task 2: The website reads the original

**Files:**

- Modify: `lib/wordpress/queries.ts`, `lib/wordpress/types.ts`, `lib/wordpress/api.ts`
- Test: `lib/wordpress/api.test.ts`

**Interfaces:**

- Consumes: `postSettings.translatedFrom` (Task 1), `translations { slug language { code } }`.
- Produces: `interface TranslationOrigin { locale: Locale; slug: string | null }`
- Produces: `getTranslationOrigin(slug: string, locale: string): Promise<TranslationOrigin | null>` and `getTranslationOriginPreview(id: number): Promise<TranslationOrigin | null>` (draft auth, by database id)

- [ ] **Step 1: Write failing tests** for `getTranslationOrigin('p', 'en')`:
  - `translatedFrom: ['it']` with an `IT` translation slugged `originale` → `{ locale: 'it', slug: 'originale' }`
  - `['it']` with no `IT` translation listed → `{ locale: 'it', slug: null }`
  - `null`, `[]`, `['']`, `['xx']` and `['en']` (its own language) → `null`
  - `translation: null` → the origin of the English article, as `getPostBySlug` falls back
  - the query rejects → `null`
  - Preview: queries by id with `{ draft: true }` and maps the same way.
  - `GET_POST_BY_SLUG` does not contain `translatedFrom`.
- [ ] **Step 2: Run** `npx vitest run lib/wordpress/api.test.ts`. Expected: FAIL, functions not defined (the last test passes, as a guard).
- [ ] **Step 3: Implement** two queries sharing one fragment, and one mapping function for both.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: read the original of a translated article`

### Task 3: The note on the article page

**Files:**

- Create: `components/blog/TranslationNote.tsx`
- Modify: `app/[lang]/blog/[slug]/page.tsx` (fetch in the existing `Promise.all`; render between the tags and the divider), `messages/*.json`, `AGENTS.md`
- Test: `components/blog/TranslationNote.test.tsx`, `messages` check in the same file

**Interfaces:**

- Consumes: `TranslationOrigin` (Task 2)
- Produces: `TranslationNote({ origin }: { origin: TranslationOrigin })`

Messages, next to `backToBlog` in `blog`. `translatedFrom` is an ICU `select` on `{language}` so each language keeps its grammar:

- **en:** Translated automatically from English / Italian / Spanish / French / Portuguese / German.
- **it:** Tradotto automaticamente dall'inglese / dall'italiano / dallo spagnolo / dal francese / dal portoghese / dal tedesco.
- **es:** Traducido automáticamente del inglés / del italiano / del español / del francés / del portugués / del alemán.
- **fr:** Traduit automatiquement de l'anglais / de l'italien / de l'espagnol / du français / du portugais / de l'allemand.
- **pt:** Traduzido automaticamente do inglês / do italiano / do espanhol / do francês / do português / do alemão.
- **de:** Automatisch aus dem Englischen / Italienischen / Spanischen / Französischen / Portugiesischen / Deutschen übersetzt.

`readOriginal`: Read the original · Leggi l'originale · Leer el original · Lire l'original · Ler o original · Original lesen

- [ ] **Step 1: Write failing tests** using the real message files:
  - English page, origin `it`/`originale`: text "Translated automatically from Italian." and a link "Read the original" with `href="/blog/originale"`, locale `it`, `hreflang="it"`.
  - Italian page, origin `es`: "Tradotto automaticamente dallo spagnolo."
  - French page, origin `en`: "Traduit automatiquement de l'anglais." (the apostrophe survives ICU formatting)
  - `slug: null`: the text, and no link.
  - Every locale formats all six origins without a missing branch.
- [ ] **Step 2: Run** `npx vitest run components/blog/TranslationNote.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the component (navigation `Link` with `locale={origin.locale}`) and insert the messages as text, so no other line of the message files changes.
- [ ] **Step 4: Wire the page**; in preview use `getTranslationOriginPreview(previewId)`. Extend the mocked API in `app/[lang]/preview-metadata.test.ts` if its import needs it.
- [ ] **Step 5: Document** the field and the note in `AGENTS.md` (Data Flow, one bullet).
- [ ] **Step 6: Verify:** `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run lint:biome`, `npm run format:check`, `npm run build`, `npm run lint:md`. Expected: all pass. Run the site against production content: articles render, without a note, because WordPress lacks the field.
- [ ] **Step 7: Commit** `feat: say when an article was translated automatically`

### After merging and deploying to production (needs the owner's go-ahead)

- Set `translated_from` to `en` on the translations of posts 17, 477, 1270, 1326 and 1377 (25 posts) with the CLI's `update-meta`.
- Check one article in each language, and that the English originals have no note.
