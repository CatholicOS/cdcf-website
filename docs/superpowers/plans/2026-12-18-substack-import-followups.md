# Substack Import Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close four gaps in the Substack import and article translation: code
always set aside, renamed posts followed, embeds kept as links, "reviewed"
locked while a translation is in progress.

**Architecture:** All changes are in the WordPress theme
(`wordpress/themes/cdcf-headless/`): `includes/translation.php` (code),
`includes/substack/source.php` and `import.php` (ids, embeds),
`includes/translation-origin.php` plus `functions.php` hooks (reviewed lock).
No website change.

**Tech Stack:** PHP 8.3, ACF, Polylang; PHPUnit + Brain Monkey
(`composer test --working-dir=wordpress/themes/cdcf-headless`).

**Spec:** `docs/superpowers/specs/2026-12-18-substack-import-followups-design.md`

## Global Constraints

- One pull request, theme only; it ships with a production deploy
  (`-f environment=production`).
- Code never reaches the AI: "If setting the code aside fails for any reason,
  the job fails with an error and nothing is sent to the AI."
- A `<pre>` without `<code>` (a poem) is still translated.
- Note text in the editor: "Translation in progress".
- Tweet link text: "View on X".
- Comment style follows the surrounding files: plain sentences, no jargon.

## Review Focus

1. A text over 1 MB with one huge code block: held and restored byte for byte
   (Task 1 test).
2. An archive entry without an `id` (or `id` 0): matched by address exactly as
   today, never by id 0 (Task 2 test).
3. A renamed post whose translation was deleted: the deleted translation stays
   deleted after the rename (Task 2 test).
4. An embed whose `data-attrs` is missing or not JSON: falls back to the first
   `https` link inside it, else today's behaviour (Task 3 test).
5. A translation stuck past `CDCF_TRANSLATION_LOST_AFTER` (6 h): counts as not
   in progress, so it can be ticked (Task 4 test).

---

### Task 1: Code blocks are always set aside

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/translation.php:88-110`
  (`cdcf_hold_code_blocks`) and its caller near line 216
- Test: `wordpress/themes/cdcf-headless/tests/ProcessTranslationTest.php`

**Interfaces:**

- Produces: `cdcf_hold_code_blocks(string $html): ?array` — `[held, blocks]`
  as now, or `null` when a `<pre>` opening has no closing `</pre>`.

- [ ] **Step 1: Write the failing tests**

```php
public function test_a_code_block_over_a_megabyte_is_held(): void
{
    $code = '<pre><code>' . str_repeat("x = 1\n", 400000) . '</code></pre>';
    [$held, $blocks] = cdcf_hold_code_blocks('<p>a</p>' . $code);
    $this->assertSame('<p>a</p><pre>CDCF_CODE_0</pre>', $held);
    $this->assertSame([$code], $blocks);
}

public function test_an_unclosed_code_block_cannot_be_held(): void
{
    $this->assertNull(cdcf_hold_code_blocks('<p>a</p><pre><code>x'));
}

public function test_a_job_whose_code_cannot_be_held_sends_nothing(): void
{
    // Source content '<p>a</p><pre><code>x'; the OpenAI stub must not be called;
    // result is WP_Error 'code_not_held'; status set to failed with
    // 'A code block could not be set aside.'
}
```

Also keep `<PRE>`/attributes cases: `<pre class="x">` and upper case are held.

- [ ] **Step 2: Run** `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter ProcessTranslationTest`
      Expected: the megabyte test FAILS (code returned unheld), the unclosed test FAILS (array returned).

- [ ] **Step 3: Implement** a scan with `stripos` for `<pre` followed by `>`
      or whitespace, then `stripos` for `</pre>`; no backtracking regex. A block is
      held only if it contains `<code` (case-insensitive). Caller: on `null`,
      `cdcf_translation_status_set_failed($post_id, 'A code block could not be set aside.')`,
      `error_log`, return `new WP_Error('code_not_held', …)` before any string is
      collected for the AI.

- [ ] **Step 4: Run** the same command. Expected: all ProcessTranslationTest tests PASS.

- [ ] **Step 5: Commit** `fix: set code aside whatever the length of the article`

### Task 2: Follow a changed Substack address

**Files:**

- Modify: `includes/substack/source.php` (`cdcf_substack_entry`),
  `includes/substack/import.php` (`cdcf_import_substack_posts`,
  `cdcf_substack_article_id`, `cdcf_store_substack_article`,
  `cdcf_remember_deleted_substack_article`, `cdcf_queue_substack_translations`)
- Test: `tests/SubstackSourceTest.php`, `tests/SubstackImportTest.php`

**Interfaces:**

- Produces: entry key `'id' => int` (0 when absent or not a positive integer).
- Produces: `const CDCF_SUBSTACK_ID_META = '_cdcf_substack_id';`
- Produces: `cdcf_substack_article_id(string $url, int $substack_id = 0): int`
  — by `_cdcf_substack_id` first when `$substack_id > 0`, then by address.
- Produces: `cdcf_substack_deletion_name(string $url, int $substack_id): string`
  — `"substack:{id}"` when the id is known, else the address. Deleted entries
  for translations are `"{name} ({lang})"` as now. Lookups check both the
  id name and the address name, so entries written before this change still
  count.
- Produces: `cdcf_follow_substack_address(int $post_id, string $url): void` —
  writes `$url` to `substack_url` on the original and every Polylang sibling
  whose value differs.

- [ ] **Step 1: Write the failing tests**
  - `SubstackSourceTest::test_an_entry_carries_substacks_number` — `'id' => 42`
    from `['id' => 42, …]`; `0` for a missing or non-numeric id.
  - `SubstackImportTest::test_a_renamed_post_is_followed_not_imported_again` —
    stored article with id 42 at `/p/old`; run with id 42 at `/p/new`: no new
    post inserted, `substack_url` of the original and its translations is
    `/p/new`.
  - `test_an_article_imported_before_learns_its_number` — stored by address,
    no id meta; after a run, `_cdcf_substack_id` is 42.
  - `test_an_entry_without_a_number_is_matched_by_address` — `'id' => 0` never
    matches an article whose meta is empty or 0.
  - `test_a_deleted_article_stays_deleted_after_a_rename` and
    `test_a_deleted_translation_stays_deleted_after_a_rename`.
  - Existing deletion tests keep passing (address entries still honoured).

- [ ] **Step 2: Run** `composer test … -- --filter 'Substack(Source|Import)Test'`.
      Expected: the new tests FAIL.

- [ ] **Step 3: Implement.** Store the id in `meta_input` when storing; in the
      loop, find by id then address, backfill missing id meta, and call
      `cdcf_follow_substack_address()` when the stored address differs. Extend
      the `get_posts` stub in the test if it needs a second meta key.

- [ ] **Step 4: Run** the same command. Expected: PASS, whole suite green.

- [ ] **Step 5: Commit** `fix: follow a Substack post whose address changed`

### Task 3: Embedded tweets and Substack posts keep a link

**Files:**

- Modify: `includes/substack/source.php` (`cdcf_clean_substack_html`, new helper)
- Test: `tests/SubstackSourceTest.php`

**Interfaces:**

- Produces: `cdcf_replace_substack_embed(DOMDocument $document, DOMElement $embed): void`
  — called for each `//div[@data-attrs]` whose class contains `tweet` or
  `embedded-post`, **before** the `//div` unwrapping and attribute stripping.

Output, with `url` from `data-attrs` (only `https://`):

- Tweet: `<blockquote><p>{full_text}</p><p>— {name} (@{username}) · <a href="{url}">View on X</a></p></blockquote>`;
  missing name/username parts are left out; without `full_text`, the
  element's own text.
- Embedded post: `<p><a href="{url}">{title}</a></p>`; without a title, the
  address as text.
- `data-attrs` missing or not JSON: a paragraph linking the first `https`
  `<a href>` inside; none: removed, as today.

- [ ] **Step 1: Write the failing tests**
      `test_a_tweet_becomes_a_quotation_with_a_link`,
      `test_an_embedded_post_becomes_a_link_with_its_title`,
      `test_an_embed_without_readable_attributes_keeps_its_first_link`, using
      markup in the fixtures' style:
      `<div class="tweet" data-attrs="{&quot;url&quot;:&quot;https://x.com/a/status/1&quot;,&quot;full_text&quot;:&quot;Hello&quot;,&quot;username&quot;:&quot;a&quot;,&quot;name&quot;:&quot;A&quot;}">…</div>`
      and `<div class="embedded-post-wrap" data-attrs="{&quot;url&quot;:&quot;https://x.substack.com/p/y&quot;,&quot;title&quot;:&quot;Y&quot;}">…</div>`.
      Assert on the cleaned HTML exactly.

- [ ] **Step 2: Run** `… --filter SubstackSourceTest`. Expected: new tests FAIL.

- [ ] **Step 3: Implement** the helper and its call.

- [ ] **Step 4: Run.** Expected: PASS, including `test_a_real_post_keeps_its_text_and_loses_the_widgets`.

- [ ] **Step 5: Check against a real post** with a tweet and an embedded post
      (ask the user for one, or for permission to read one from Substack's
      API); adjust the keys if they differ, adding the real markup as a fixture.

- [ ] **Step 6: Commit** `fix: keep embedded tweets and Substack posts as links`

### Task 4: "Reviewed" locked while a translation is in progress

**Files:**

- Modify: `includes/translation-origin.php`, `functions.php` (hook lines
  next to the other `acf/prepare_field` filters, ~line 535)
- Test: `tests/TranslationOriginTest.php`

**Interfaces:**

- Produces: `cdcf_translation_in_progress(int $post_id): bool` — status
  `enqueued` or `processing` and not `cdcf_translation_is_lost()`.
- Produces: `cdcf_lock_review_while_translating(array $field): array` for
  `acf/prepare_field/key=field_translation_reviewed` — sets
  `$field['disabled'] = 1` and appends " Translation in progress." to
  `instructions` when in progress (post id from `acf_get_form_data('post_id')`
  or the global `$post`).
- Produces: `cdcf_refuse_review_while_translating(mixed $value, int|string $post_id, array $field, mixed $original): mixed`
  for `acf/update_value/key=field_translation_reviewed` — when `$value` is
  truthy, in progress, and the stored value is falsy, returns the stored value
  (unticked). Unticking is always allowed, so `cdcf_record_translation_origin()`
  keeps working.
- Produces: `cdcf_validate_review_while_translating($valid, $value, $field, $input)`
  for `acf/validate_value/key=field_translation_reviewed` — returns
  `'Translation in progress'` in the same case, so the editor sees why.

- [ ] **Step 1: Write the failing tests**
  - `test_review_is_disabled_while_a_translation_is_queued` (and `processing`)
  - `test_review_is_enabled_once_the_translation_finished_or_failed`
  - `test_review_is_enabled_when_the_translation_was_lost`
  - `test_a_tick_while_translating_is_refused_on_save` (update_value returns 0)
  - `test_unticking_is_always_allowed`

- [ ] **Step 2: Run** `… --filter TranslationOriginTest`. Expected: FAIL (functions undefined).

- [ ] **Step 3: Implement** and register the three filters in `functions.php`.

- [ ] **Step 4: Run** the whole theme suite. Expected: PASS.

- [ ] **Step 5: Commit** `fix: no review while a translation is in progress`

### Task 5: Docs and checks

- [ ] Update the "Articles from Substack" section of `AGENTS.md`: the post's
      number (`_cdcf_substack_id`) identifies it, a changed address is followed,
      deleted posts are remembered by number, embeds become links; and the
      translated-articles bullet: "reviewed" cannot be ticked while a translation
      is in progress.
- [ ] Run `composer test --working-dir=wordpress/themes/cdcf-headless`,
      `php -l` on changed files, `npm run lint:md`, `npm run format:md`.
      Expected: all pass.
- [ ] Commit `docs: describe the Substack import follow-ups`, push, open the PR.
