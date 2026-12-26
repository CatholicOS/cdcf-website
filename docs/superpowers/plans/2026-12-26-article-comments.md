# Article comments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Readers talk under an article, in one conversation for all languages, and a newcomer's comment is public only after a person approved it.

**Architecture:** Comments are WordPress's own, attached to the original article. One PHP module holds the rules, one the notices, one the REST handlers. Every other way to create a comment is refused by one filter. The website loads the conversation in the browser after the article, through its own server.

**Tech Stack:** WordPress theme (PHP 8; PHPUnit, Brain Monkey), Next.js App Router, next-intl, Vitest with happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-26-article-comments-design.md`

## Global Constraints

- Three PRs: **A** (`fix/close-wordpress-comments`, task 1) may merge and deploy at once. **B** (`feat/article-comments`, tasks 2–5) and **C** (`feat/article-comments-website`, tasks 6–9, stacked on B) are not merged before the privacy policy with its section on comments is published. Every merge and production deploy needs the user's approval.
- Comments are created with `wp_insert_comment()` only. `wp_new_comment()` copies email and network addresses and sends WordPress's own emails.
- `comment_author_email`, `comment_author_IP`, `comment_author_url` and `comment_agent` are always `''`.
- No name is stored in a notice. No push or email carries the text of a comment or the name of its writer.
- At most 5,000 characters; at most 3 waiting per person; at most 5 in 10 minutes; more than `comment_max_links` links waits.
- Request fields get their `sanitize_callback` at route registration, not in the handler. New PHP files start with `defined('ABSPATH') || exit;`.
- Every text exists in en, it, es, fr, pt, de.
- Checks for every task: the whole theme suite, or vitest, `tsc`, ESLint, Biome and `format:check`, as in `AGENTS.md`.
- Commits end with the session's two attribution lines. `.serena/`, `.codacy/`, `.semgrep/` are not committed.

## Review Focus

1. A request repeated after a lost answer: the same text by the same person in the same thread within 10 minutes gives the first comment back, not a second one (Task 2).
2. Text with `<b>`, `&amp;` or `List<String>`: shown exactly as typed on the website, and harmless in wp-admin (Task 2).
3. Two moderators decide at once: the second gets `409 already_decided` with the current state, and notices go out once (Task 3).
4. A thread whose first comment was trashed, marked as spam or erased: the answers stay, under "Comment deleted" (Task 2).
5. A comment restored from the trash or approved a second time: nobody is told again (Task 4).

---

## PR A: close WordPress's own ways in

### Task 1: Only the website creates comments

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/comments/lockdown.php` (required from `functions.php` after `includes/private-avatar.php`)
- Test: `tests/CommentLockdownTest.php`

**Interfaces:**

- Produces: `cdcf_refuse_wp_comment(): WP_Error` on `pre_comment_approved`; `cdcf_guard_comment_routes(mixed $result, WP_REST_Server $server, WP_REST_Request $request): mixed` on `rest_pre_dispatch`.

- [ ] **Step 1: Failing tests**
  - `test_a_comment_made_the_wordpress_way_is_refused`: the error has code `comments_on_website`, status 403.
  - `test_the_comment_list_is_for_moderators`: for `/wp/v2/comments` and `/wp/v2/comments/5`, without `moderate_comments`, an error `rest_forbidden`, status 401 signed out and 403 signed in; with it, `$result` unchanged; `/wp/v2/posts` and `/wp/v2/comments-x` unchanged.
- [ ] **Step 2:** `vendor/bin/phpunit --filter CommentLockdownTest`. Expected: FAIL.
- [ ] **Step 3: Implement.** `pre_comment_approved` runs in `wp_allow_comment()`, which the form, REST, XML-RPC, wp-admin replies, GraphQL and pingbacks all pass, and `wp_insert_comment()` does not. Also: `pings_open` false, `pingback.ping` removed from `xmlrpc_methods`, the `X-Pingback` header removed, `notify_post_author` and `notify_moderator` false. In GraphQL, `graphql_connection_should_execute` is false for a comment connection without `moderate_comments`, and `graphql_data_is_private` is true for a comment.
- [ ] **Step 4:** Whole theme suite. Expected: OK.
- [ ] **Step 5: On a real local WordPress**, as a visitor and as an administrator: POST to `wp-comments-post.php`, `wp/v2/comments`, XML-RPC `wp.newComment` and `pingback.ping`, GraphQL `createComment`, and a reply on wp-admin's Comments screen. Expected: each refused, `wp_comments` has no new row. A visitor's GraphQL `{ comments { nodes { id } } }` and `{ posts { nodes { comments { nodes { id } } } } }` answer nothing. If one gets through, stop it by its own hook and add its test.
- [ ] **Step 6:** Commit `fix: accept no comments through WordPress itself`; push; PR to `main`.

## PR B: rules, routes and notices

### Task 2: The rules of a conversation

**Files:**

- Create: `includes/comments/comments.php`
- Test: `tests/CommentsTest.php`

**Interfaces:**

- Consumes: `cdcf_new_article_original_id(int): int`, `pll_get_post_language()`.
- Produces:
  - `const CDCF_COMMENT_MAX = 5000`, `CDCF_COMMENT_WAITING_MAX = 3`, `CDCF_COMMENT_BURST = 5`, `CDCF_COMMENT_BURST_SECONDS = 600`; meta `_cdcf_comment_lang`, `_cdcf_answers` (id of the comment a reply answers), `_cdcf_comment_announced`
  - `cdcf_commented_article(int $post_id): int` (the original of a published article, 0 for anything else)
  - `cdcf_comments_open(int $original_id): bool` (`comment_status` is `open`)
  - `cdcf_can_moderate_comments(int $user_id, int $original_id): bool` (`edit_others_posts`, or its author)
  - `cdcf_public_name(int $user_id): string` (`''` when the display name is empty or contains `@`)
  - `cdcf_sanitize_comment_text(mixed $text): string`; `cdcf_comment_plain(WP_Comment $c): string`
  - `cdcf_comment_must_wait(int $user_id, int $original_id, string $text): bool`
  - `cdcf_add_comment(int $user_id, int $original_id, string $text, int $reply_to, string $lang): WP_Comment|WP_Error`
  - `cdcf_conversation(int $original_id, int $viewer): list<array>`

- [ ] **Step 1: Failing tests**
  - `test_a_first_comment_waits`, `test_an_approved_person_does_not_wait`, `test_a_moderator_does_not_wait_on_their_article`, `test_after_spam_a_person_waits_until_approved_again` (approved, then spam: waits; approved later than the spam: does not), `test_more_links_than_wordpress_allows_wait` (2 links no, 3 yes).
  - `test_stores_no_addresses`: the row given to `wp_insert_comment` has `''` for email, IP, URL and agent, `user_id` set, `comment_post_ID` the original for a comment on a translation, `_cdcf_comment_lang` the translation's language.
  - `test_refusals`, as a data set: empty text 400 `empty_comment`; 5,001 characters 400 `comment_too_long`; closed article 403 `comments_closed`; no public name 409 `name_needed`; a fourth waiting 429 `too_many_waiting`; a sixth in 10 minutes 429 `too_fast`; `reply_to` on another article or not approved 404 `comment_not_found`.
  - `test_an_answer_to_an_answer_joins_the_thread`: `comment_parent` is the thread's first comment, `_cdcf_answers` the one answered.
  - `test_the_same_comment_sent_twice_is_one`.
  - `test_text_comes_back_as_typed`: `a <b> & "q" 'x' &amp; List<String>` and line breaks are the same through sanitize, store and `cdcf_comment_plain()`; what is stored contains no `<`.
  - `test_who_sees_what`: a visitor sees approved ones; the writer also their own waiting ones; a moderator every waiting one; nobody spam or trash.
  - `test_a_thread_outlives_its_first_comment`: first comment trashed, spam or erased with an approved answer: an entry `deleted: true` with no name and text, holding the answer; without answers, no entry.
- [ ] **Step 2:** `--filter CommentsTest`. Expected: FAIL.
- [ ] **Step 3: Implement.** The text is stored through `esc_html()` and `wp_slash()`, and read with tags stripped and entities decoded, because wp-admin prints it as HTML. Counting and inserting happen under a MySQL lock per user, `cdcf_comment_{user}`. An entry is `{ id, thread, name, is_author, mine, waiting, deleted, lang, date, text, answers: string }`, `answers` being the name of the person answered, `''` for the thread's first comment; the list is flat, threads oldest first and each followed by its replies, oldest first. The query passes `post_id`, `type => 'comment'` and `lang => ''`, or Polylang may filter it.
- [ ] **Step 4:** Whole theme suite. Expected: OK.
- [ ] **Step 5:** Commit `feat: rules for comments on articles`.

### Task 3: Moderating, deleting and names

**Files:**

- Modify: `includes/comments/comments.php`, `includes/account-deletion.php`
- Test: `tests/CommentsTest.php`, `tests/AccountDeletionTest.php`

**Interfaces:**

- Produces: `cdcf_moderate_comment(int $user_id, int $comment_id, string $action): true|WP_Error` (`approve`, `reject`, `spam`); `cdcf_remove_comment(int $user_id, int $comment_id): true|WP_Error`; `cdcf_set_public_name(int $user_id, string $name): string|WP_Error`; `cdcf_erase_old_spam(): void` on `admin_init`, once a day; `cdcf_anonymise_comments(int $user_id): void`, called by `cdcf_delete_account_data()`.

- [ ] **Step 1: Failing tests**
  - `test_decisions`: approve → `approve`, reject → `trash`, spam → `spam`; spam also works on an approved comment; by a stranger 403 `comment_forbidden`; approve or reject on one no longer waiting 409 `already_decided`.
  - `test_a_writer_erases_their_own`: without answers `wp_delete_comment($id, true)`; with approved answers the row stays with empty text, name and `user_id` 0 and no meta of ours.
  - `test_a_moderator_removes_to_the_trash`; `test_a_stranger_removes_nothing` (403).
  - `test_public_name`: 2 to 60 characters; refused with 400 `invalid_name` when shorter, longer, or containing `@` or `://`; 409 `name_already_set` when the person has a public name.
  - `test_a_deleted_account_leaves_no_name`: its comments get `user_id` 0 and `comment_author` `''`; their text stays.
  - `test_spam_is_erased_after_30_days`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.** A decision re-reads the comment under the lock `cdcf_comment_decision_{id}`. An entry with `user_id` 0 has the name `''`, which the website shows as "Former member".
- [ ] **Step 4:** Whole theme suite. Expected: OK.
- [ ] **Step 5:** Commit `feat: moderate and delete comments`.

### Task 4: Notices

**Files:**

- Create: `includes/comments/notices.php`
- Modify: `includes/notices/preferences.php`, `includes/notices/notice-emails.php`, `includes/push/strings.php`, `includes/push/send.php` (`cdcf_push_notice_kinds()`, `cdcf_push_notice_payload()`), `includes/handlers/notifications.php`
- Test: `tests/CommentNoticesTest.php`; add to `NotificationPreferencesTest.php`, `NoticeEmailsTest.php`, `PushSendTest.php`

**Interfaces:**

- Consumes: `cdcf_notify()`, `cdcf_can_moderate_comments()`, `cdcf_reader_language()`.
- Produces: notice types `comment_waiting`, `comment_posted`, `comment_reply`, `comment_approved`, with `data` starting with `{"comment":ID,` then `title`, `link`; settings kinds `comments_waiting` (push on, email on), `comments` (push on, email off), `comment_replies` (push on, email on; both `comment_reply` and `comment_approved`); `cdcf_comment_added(WP_Comment $c): void`; `cdcf_comment_on_transition(string $new, string $old, WP_Comment $c): void` on `transition_comment_status`; `cdcf_comment_notice_still_true(string $type, int $comment_id): bool`.

- [ ] **Step 1: Failing tests**
  - `test_a_waiting_comment_reaches_every_moderator`: the author and all with `edit_others_posts`, each once, not its writer, nobody else.
  - `test_a_published_comment_reaches_the_author_and_the_person_answered`: the author gets one notice, `comment_reply`, when they are the person answered.
  - `test_approving_tells_the_writer_and_the_person_answered`: not the moderator who approved; the article's author gets no `comment_posted`, having had `comment_waiting`.
  - `test_a_decision_marks_the_notice_read_for_everyone`, also when made in wp-admin or when the writer erases the comment; notices of comment 12 stay unread when comment 1 is decided.
  - `test_rejecting_tells_nobody`; `test_nobody_is_told_twice` (approve, trash, restore, approve).
  - `test_the_link_is_in_the_readers_language`: the published version in their language, else the original, ending in `#comment-5`.
  - `test_no_name_or_text_in_push_and_email`; `test_a_late_push_or_email_about_a_decided_comment_is_skipped`.
  - `test_the_list_adds_the_writers_present_name`: `data.name` is worked out when the list is read; `''` after the account is gone.
  - Settings: `comments_waiting` and `comments` are offered to people with `edit_posts`, `comment_replies` to everyone.
- [ ] **Step 2:** Run the four files. Expected: FAIL.
- [ ] **Step 3: Implement.** Recipients are grouped by reader language, one `cdcf_notify()` per group. Reading for everyone matches `kind`, `post_id` and `data LIKE '{"comment":ID,%'`. A failure is logged with a fixed message and never fails the comment. Push title is the type's label, its body the article's title. Texts in six languages, English:
  - push: "A comment waits for your approval", "New comment on your article", "New answer to your comment", "Your comment was published"
  - email bodies: "A comment on \"{title}\" waits for your approval.", "There is a new comment on \"{title}\".", "Someone answered your comment on \"{title}\".", "Your comment on \"{title}\" was approved and is now public.", each followed by the link.
- [ ] **Step 4:** Whole theme suite. Expected: OK.
- [ ] **Step 5:** Commit `feat: notices about comments`.

### Task 5: Routes and the check on a real WordPress

**Files:**

- Create: `includes/handlers/comments.php`
- Modify: `functions.php`, `AGENTS.md` (routes table, a section "Comments on articles", kinds of notices), `docs/`
- Test: `tests/CommentsHandlerTest.php`

**Interfaces:**

- Produces the routes the website uses:
  - `GET /article-comments/{post}` → `{ comments, open, can: { write, moderate }, name_needed, waiting_max }`; public; 404 `article_not_found`
  - `POST /article-comments/{post}` `{ text, reply_to }` → the same, with `added: id`, 201; signed-in. The language is the post's own, not sent
  - `POST /comments/{id}/moderation` `{ action }` and `DELETE /comments/{id}` → the conversation; signed-in
  - `PUT /me/public-name` `{ name }` → `{ name }`; signed-in

- [ ] **Step 1: Failing tests:** `test_a_visitor_reads_but_does_not_write` (`can.write` false; permission callback of the other routes false), `test_a_translation_shows_its_originals_conversation`, `test_a_draft_or_page_has_none` (404), `test_every_change_answers_with_the_conversation`, `test_answers_are_not_cached` (`Cache-Control: no-store`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement**, with `sanitize_callback` for each field in the registration.
- [ ] **Step 4:** Whole theme suite. Expected: OK.
- [ ] **Step 5: On a real local WordPress** with Polylang and the queue: newcomer writes on the Italian version, it waits; approve in wp-admin; answer as author; mark as spam; erase; delete the account. Expected: the same notices as through the routes, no email from WordPress itself, no address in `wp_comments`, all six versions answer the same conversation.
- [ ] **Step 6:** Update the spec's route table (`lang` is not sent). Commit `feat: routes for comments on articles`; push; draft PR that says what it waits for.

## PR C: the website

### Task 6: Types, server calls and route handlers

**Files:**

- Create: `lib/comments.ts`, `lib/comments-api.ts`, `app/api/article-comments/[id]/route.ts`, `app/api/comments/[id]/route.ts`, `app/api/comments/[id]/moderation/route.ts`, `app/api/me/public-name/route.ts`
- Modify: `lib/notification-settings.ts`
- Test: `lib/comments.test.ts`, `app/api/article-comments/routes.test.ts`

**Interfaces:**

- Produces: `interface ArticleComment` and `interface Conversation` as Task 5 answers; `commentParts(text: string): { text: string; href?: string }[]`; `threadsOf(comments: ArticleComment[]): { first: ArticleComment; answers: ArticleComment[] }[]`.

- [ ] **Step 1: Failing tests**
  - `commentParts('see https://a.org/x_(y), ok.')`: the link is `https://a.org/x_(y)`; the comma is text. `javascript:alert(1)` and `www.a.org` are text.
  - Routes: GET works signed out; the others answer 401 signed out; an `action` other than the three 400; text above 5,000 characters 400; WordPress's code and status pass through.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** with the helpers of `lib/review-route.ts` and `wpRequest()`. Bodies are limited to 32 KB. Kinds `comments_waiting`, `comments`, `comment_replies` go first in `NOTIFICATION_KINDS`.
- [ ] **Step 4:** All website checks. Expected: OK.
- [ ] **Step 5:** Commit `feat: website routes for comments`.

### Task 7: Reading and writing

**Files:**

- Create: `components/comments/{Comments,CommentThread,CommentItem,CommentForm,NameForm}.tsx`, `components/comments/useConversation.ts`
- Modify: `app/[lang]/blog/[slug]/page.tsx` (replaces "coming soon"; not in a preview of a draft), `messages/*.json` (namespace `Comments`; `blog.commentsComingSoon` removed)
- Test: `components/comments/Comments.test.tsx`

**Interfaces:**

- Consumes: Task 6; `reviewFetch()`, `jsonInit()`, `SignInAgain`.
- Produces: `<Comments postId={number} />`; elements with id `comment-{id}`.

- [ ] **Step 1: Failing tests**
  - Threads in order, "Author" and "Former member" labels, "Comment deleted", the language only when it differs from the page's, line breaks and links with `rel="ugc nofollow noopener"`.
  - Signed out: a sign-in button and no form. Closed: a sentence and no form, comments still shown.
  - Posting adds the comment, says "Waiting for approval" or "Published" in a `role="status"`, and moves the focus to it. Posting twice at once sends one request.
  - Failing or an ended session keeps the text, also after a reload (`sessionStorage`, `cdcf_comment_{original}_{reply_to}`); it goes once posted.
  - With `name_needed`, the form asks for a public name first, and says it will be shown.
  - Loading fails: a notice with "Try again"; the article is untouched.
  - Text above 5,000 characters is refused before sending, with the count shown from 4,500.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** One form is open at a time; "Reply" opens it under the comment and Escape closes it.
- [ ] **Step 4:** All website checks. Expected: OK.
- [ ] **Step 5:** Commit `feat: comments under articles`.

### Task 8: Moderating, deleting and arriving from a notice

**Files:**

- Create: `components/comments/CommentActions.tsx`
- Modify: `components/comments/useConversation.ts`, `components/notifications/NoticeItem.tsx`, `messages/*.json`, the settings form's labels
- Test: `components/comments/Comments.test.tsx`, `components/notifications/NoticeItem.test.tsx`

- [ ] **Step 1: Failing tests**
  - Approve, Reject and Spam appear on waiting comments for moderators only; Delete on one's own, and Delete and Spam on approved ones for moderators. Delete asks first, in the page, not with a browser dialog.
  - `already_decided` shows the current conversation and says someone else decided.
  - After a decision the focus goes to the comment, or to the heading when it is gone.
  - Opening `#comment-5`, or following a notice on the same page, scrolls to it once loaded, reloading when it is not there; a comment that no longer exists says so.
  - The bell's sentences for the four types, with the name, or "Someone" without one.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** The scroll and flash come out of `TargetHighlight.tsx` into a function both use.
- [ ] **Step 4:** All website checks. Expected: OK.
- [ ] **Step 5:** Commit `feat: moderate comments on the website`.

### Task 9: Whole check and the policy

- [ ] **Step 1:** In a browser on the local stack, with a newcomer, an author and an editor: write, wait, approve from the bell, answer, spam, delete, public name; by keyboard alone; at 375 px without sideways scrolling; in German.
- [ ] **Step 2:** `npm run build`. Expected: compiled; article pages still cached (revalidated), not dynamic.
- [ ] **Step 3:** Fresh review of the whole branch; fix what matters, test first.
- [ ] **Step 4:** Update `AGENTS.md` and the docs. Commit, push, draft PR stacked on B.
- [ ] **Step 5:** Propose the policy's section on comments to the user (what is stored, for how long, who sees it, how to delete it). Add it to foundation-docs #107 only once they agree.
