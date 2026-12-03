# Offline Gifts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Administrators record wire/check gifts in wp-admin and email the donor a receipt identical in its legal lines to the Stripe acknowledgment.

**Architecture:** The Stripe acknowledgment's body moves into a shared builder (`cdcf_donation_receipt_body()`) that both the REST handler and the new offline path call. A private, admin-only `offline_gift` post type with an ACF field group stores each gift; an `acf/save_post` hook sends the receipt when "Send receipt on save" is ticked, logs it, and unticks the box.

**Tech Stack:** WordPress theme PHP (`wordpress/themes/cdcf-headless`), ACF 6 free, Polylang, PHPUnit + Brain Monkey + Mockery.

**Spec:** `docs/superpowers/specs/2026-12-03-offline-gifts-design.md`

## Global Constraints

- Every `offline_gift` capability maps to `manage_options`; administrators only.
- `offline_gift`: `public` false, `show_in_rest` false, `show_in_graphql` false, no `custom-fields` support, excluded from Polylang (`pll_get_post_types` filter).
- Every offline-gift ACF field and the group: `show_in_rest` false, `show_in_graphql` false (the ACF REST meta bridge in `includes/acf-rest-meta.php` bridges any field with `show_in_rest`).
- The receipt's legal lines are shared, never duplicated: `Catholic Digital Commons`, `CDCF_FOUNDATION_ADDRESS`, `EIN: CDCF_FOUNDATION_EIN`, and the untranslated sentence `No goods or services were provided in exchange for this contribution.`
- Dates on receipts are ISO `Y-m-d`; amounts `$` + `number_format(cents / 100, 2)`.
- New files start with `defined('ABSPATH') || exit;` (single-line guard, for coverage).
- Copy for new labels, verbatim:

| key          | en             | it                  | es                     | fr                | pt                     | de          |
| ------------ | -------------- | ------------------- | ---------------------- | ----------------- | ---------------------- | ----------- |
| donor        | Donor          | Donatore            | Donante                | Donateur          | Doador                 | Spender     |
| address      | Address        | Indirizzo           | Dirección              | Adresse           | Endereço               | Anschrift   |
| method       | Payment method | Metodo di pagamento | Forma de pago          | Mode de paiement  | Forma de pagamento     | Zahlungsart |
| reference    | Reference      | Riferimento         | Referencia             | Référence         | Referência             | Referenz    |
| method_wire  | Wire transfer  | Bonifico bancario   | Transferencia bancaria | Virement bancaire | Transferência bancária | Überweisung |
| method_check | Check          | Assegno             | Cheque                 | Chèque            | Cheque                 | Scheck      |
| method_cash  | Cash           | Contanti            | Efectivo               | Espèces           | Dinheiro               | Bargeld     |
| method_other | Other          | Altro               | Otro                   | Autre             | Outro                  | Sonstige    |

## Review Focus

1. Saving a gift twice (e.g. "Update" after a send) must not resend: the box is unticked after a successful send.
2. A failed `wp_mail` must leave the box ticked, log nothing, and show an error notice.
3. Ticked box with no or invalid donor email: no send, error notice, box stays ticked.
4. Ticked box on a draft: no send, notice saying to publish first.
5. An editor (not administrator) cannot see or open offline gifts; no gift data in REST or GraphQL.

---

### Task 1: Shared receipt builder

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/handlers/donation-acknowledgment.php`
- Test: `wordpress/themes/cdcf-headless/tests/DonationReceiptBodyTest.php` (new); existing `DonationAcknowledgmentHandlerTest.php` must pass unchanged.

**Interfaces:**

- Produces: `cdcf_donation_receipt_body(array $gift): string`. Keys: `locale` (string), `amount_cents` (int), `date` (string `Y-m-d`), `frequency` (`once`|`monthly`), `project_title` (string, may be ''), `portal_url` (string, may be ''), and optional offline keys `donor_name`, `donor_address` (may contain newlines), `method` (`wire`|`check`|`cash`|`other`|''), `reference`. Missing optional keys = ''.
- Produces: `cdcf_donation_email_strings()` gains the keys in the Global Constraints table.
- Line order: intro, '', [Donor: name], [Address: lines joined with ", "], Amount, Date, Frequency, [Payment method: label], [Reference: ref], [Designated toward], [manage block], then the unchanged signature block. Bracketed lines appear only when their value is non-empty. With no offline keys the output is byte-identical to today's body.

- [ ] **Step 1: Write failing tests** in `DonationReceiptBodyTest`:
  - `test_stripe_shape_is_unchanged`: no offline keys → body equals the expected string built from today's lines (Amount `$50.00`, Date `2025-08-21`, `One-time gift`, `Designated toward: BibleGet`, signature, substantiation sentence).
  - `test_offline_lines_in_order`: en, donor `Jordan B Colletta`, address `"405 Sweet Apple Ln\nBuford, Georgia 30518"`, amount 250000, method `wire`, reference `20261203MMQFMPGH000206` → contains, in this order, `Donor: Jordan B Colletta`, `Address: 405 Sweet Apple Ln, Buford, Georgia 30518`, `Amount: $2,500.00`, `Date: 2026-12-03`, `Payment method: Wire transfer`, `Reference: 20261203MMQFMPGH000206`.
  - `test_offline_labels_are_localized`: locale `it`, method `check` → contains `Metodo di pagamento: Assegno` and still the English substantiation sentence.
  - `test_every_locale_has_every_new_key`: for each of en,it,es,fr,pt,de, all eight new keys are non-empty.
- [ ] **Step 2:** Run `composer test --working-dir=wordpress/themes/cdcf-headless -- --filter DonationReceiptBody` → FAIL (function undefined).
- [ ] **Step 3:** Implement `cdcf_donation_receipt_body()`; make `cdcf_rest_donation_acknowledgment()` call it with `date => wp_date('Y-m-d', occurred_at)` and its existing params; add the strings.
- [ ] **Step 4:** Run the whole theme suite → PASS, including every `DonationAcknowledgmentHandlerTest` test untouched.
- [ ] **Step 5:** Commit `refactor(donations): share the receipt body for offline gifts`.

### Task 2: The `offline_gift` post type and fields

**Files:**

- Create: `wordpress/themes/cdcf-headless/includes/offline-gifts.php`
- Modify: `wordpress/themes/cdcf-headless/functions.php` (require after the donation handlers; hooks below)
- Test: `wordpress/themes/cdcf-headless/tests/OfflineGiftsRegistrationTest.php`

**Interfaces:**

- Produces: `cdcf_offline_gift_post_type_args(): array`, `cdcf_offline_gift_field_group(): array`, `cdcf_register_offline_gifts(): void` (init: register type), `cdcf_register_offline_gift_fields(): void` (acf/init), `cdcf_offline_gift_exclude_from_polylang(array $types): array`, `cdcf_offline_gift_title(array $gift): string`.
- Field names (keys `field_offline_gift_<name>`, group key `group_offline_gift_fields`, location post_type == offline_gift): `gift_donor_name` (text, required), `gift_donor_email` (email), `gift_donor_address` (textarea, rows 3), `gift_amount` (number, min 0.01, step 0.01, required, prepend `$`), `gift_date` (date_picker, required, display and return format `Y-m-d`), `gift_method` (select: wire/check/cash/other with the English labels, default wire), `gift_reference` (text), `gift_designation` (post_object, post_type project, allow_null, return id, instructions "Empty: the general fund. Pick the English project."), `gift_locale` (select en/it/es/fr/pt/de, default en, label "Receipt language"), `gift_notes` (textarea, instructions "Internal; never emailed."), `gift_send_receipt` (true_false, ui on, label "Send receipt on save").
- Labels: menu "Offline gifts", singular "Offline gift", `menu_icon` `dashicons-money-alt`, `supports` `['title']`.
- `cdcf_offline_gift_title(['donor_name'=>'Jordan B Colletta','date'=>'2026-12-03','amount_cents'=>250000])` === `'Jordan B Colletta — 2026-12-03 — $2,500.00'`.

- [ ] **Step 1: Failing tests:**
  - `test_type_is_private_and_off_every_api`: args have `public` false, `show_ui` true, `show_in_rest` false, `show_in_graphql` false, `supports` without `custom-fields`.
  - `test_every_capability_is_manage_options`: every value of `capabilities` is `manage_options`, keys include `edit_post`, `read_post`, `delete_post`, `edit_posts`, `edit_others_posts`, `publish_posts`, `read_private_posts`, `create_posts`; `map_meta_cap` false.
  - `test_fields_are_hidden_from_rest_and_graphql`: group and every field have `show_in_rest` false and `show_in_graphql` false.
  - `test_field_order`: names in the order listed above.
  - `test_polylang_never_translates_gifts`: `cdcf_offline_gift_exclude_from_polylang(['post'=>'post','offline_gift'=>'offline_gift'])` === `['post'=>'post']`.
  - `test_title_from_donor_date_amount`: the example above.
- [ ] **Step 2:** Run with `--filter OfflineGiftsRegistration` → FAIL.
- [ ] **Step 3:** Implement; in `functions.php` add `add_action('init', 'cdcf_register_offline_gifts')`, `add_action('acf/init', 'cdcf_register_offline_gift_fields')`, `add_filter('pll_get_post_types', 'cdcf_offline_gift_exclude_from_polylang', 99)`.
- [ ] **Step 4:** Full theme suite → PASS.
- [ ] **Step 5:** Commit `feat(donations): record offline gifts in wp-admin`.

### Task 3: Send the receipt on save

**Files:**

- Modify: `wordpress/themes/cdcf-headless/includes/offline-gifts.php`, `functions.php`
- Test: `wordpress/themes/cdcf-headless/tests/OfflineGiftReceiptTest.php`

**Interfaces:**

- Consumes: `cdcf_donation_receipt_body()`, `cdcf_donation_email_strings()` (subject), `cdcf_donation_notify_inbox()` (in `donation-cancellation.php`), `cdcf_offline_gift_title()`.
- Produces:
  - `cdcf_offline_gift_from_post(int $post_id): array`: the Task 1 gift array from `get_field()` values; `amount_cents = (int) round(amount * 100)`, `frequency` `once`, `portal_url` '', `project_title` = title of `pll_get_post($designation, $locale) ?: $designation` (or '' when none).
  - `cdcf_offline_gift_after_save($post_id): void` on `acf/save_post` priority 20. Ignores other types. Always first sets the post title via `cdcf_offline_gift_title()` (`wp_update_post`, guarded against re-entry with a static flag). Then, only if `gift_send_receipt` is truthy: draft/non-`publish` → notice `Publish the gift to send its receipt.`; invalid `is_email` → notice `Add a valid donor email to send the receipt.`; else `wp_mail($email, $subject, $body, ['Bcc: ' . cdcf_donation_notify_inbox()])`. Success: `add_post_meta($id, '_cdcf_gift_receipt_log', ['sent_at' => time(), 'to' => $email])`, `update_field('gift_send_receipt', 0, $id)`, notice `Receipt sent to <email>.` (success type). Failure: notice `The receipt could not be sent; the box is still ticked, so saving again retries.` (error type), nothing logged.
  - Notices: `cdcf_offline_gift_notice(string $type, string $message): void` stores in transient `cdcf_offline_gift_notice_<user id>` (60 s); `cdcf_offline_gift_render_notice(): void` on `admin_notices` prints and deletes it (escaped).
  - `cdcf_offline_gift_receipt_label(array $field): array` on `acf/prepare_field/name=gift_send_receipt`: label `Resend receipt on save` when the log meta exists.
  - `cdcf_offline_gift_log_meta_box(WP_Post $post): void`, registered via `add_meta_boxes_offline_gift` as side box "Receipts sent": each log entry as `Y-m-d H:i` (wp_date) + address, or `None yet.`
  - List columns: `cdcf_offline_gift_columns(array $cols): array` adds `amount`, `gift_date`, `method`, `receipt` after title; `cdcf_offline_gift_column(string $col, int $id): void` prints them (`receipt`: last send date or `—`).

- [ ] **Step 1: Failing tests** (stub `get_field`, `get_post_type`, `get_post_status`, `wp_update_post`, `pll_get_post`, `get_the_title`, `get_current_user_id`, `set_transient`, `wp_date`; `wp_mail`, `add_post_meta`, `update_field` via `expect`):
  - `test_sends_receipt_with_bcc_logs_and_unticks`: published gift, box ticked → `wp_mail` once to `donor@example.org` with `Bcc: info@example.org` header and body containing `Payment method: Wire transfer`; `add_post_meta` once; `update_field('gift_send_receipt', 0, 42)` once.
  - `test_unticked_box_sends_nothing` (Review Focus 1).
  - `test_failed_mail_keeps_box_and_logs_nothing` (Review Focus 2): `wp_mail` returns false → `add_post_meta` and `update_field` never; error notice stored.
  - `test_missing_email_sends_nothing` (Review Focus 3).
  - `test_draft_sends_nothing` (Review Focus 4).
  - `test_other_post_types_are_ignored`.
  - `test_designation_uses_the_receipt_language_title`: designation 10, locale `it`, `pll_get_post(10,'it')` → 11, `get_the_title(11)` → `BibleGet IT` → body contains `Destinato a: BibleGet IT`.
  - `test_label_says_resend_after_a_send`.
- [ ] **Step 2:** `--filter OfflineGiftReceipt` → FAIL.
- [ ] **Step 3:** Implement; hooks in `functions.php`: `acf/save_post` (20), `admin_notices`, `acf/prepare_field/name=gift_send_receipt`, `add_meta_boxes_offline_gift`, `manage_offline_gift_posts_columns`, `manage_offline_gift_posts_custom_column` (10, 2).
- [ ] **Step 4:** Full theme suite → PASS; `composer test` coverage of `includes/offline-gifts.php` reasonable.
- [ ] **Step 5:** Commit `feat(donations): email a receipt for an offline gift`.

### Task 4: Docs and local check

**Files:**

- Modify: `docs/donations.md` (new "Offline gifts" section: who can use it, the fields, the send/resend box, the Bcc, that the gift is not in Stripe reports), `AGENTS.md` CPT list (add `offline_gift`, admin-only).

- [ ] **Step 1:** Write the docs; `npm run format:md` and `npm run lint:md` pass.
- [ ] **Step 2:** On the local Docker stack, as admin: create a gift with the box ticked; confirm the receipt in the local mail catcher (or `wp_mail` log), the title, the log box, the "Resend" label, list columns; confirm an editor user gets no menu and a 403 on `post.php?post=<id>&action=edit`; confirm `/wp-json/wp/v2/offline_gift` 404s.
- [ ] **Step 3:** Commit `docs(donations): offline gifts`.
