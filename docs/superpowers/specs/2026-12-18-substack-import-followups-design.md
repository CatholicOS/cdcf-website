# Substack import follow-ups — design

Four small fixes to the Substack import and the article translation, approved
2026-12-18. They ship together in one pull request.

## Why

The import (`includes/substack/`) and the translation job
(`includes/translation.php`) shipped in #467 and #468. Four gaps were found
afterwards: code can reach the AI after all, a renamed Substack post is
imported twice, embedded tweets and Substack posts vanish, and a person's
"reviewed" tick can be overwritten by a translation already queued.

## 1. Code blocks are always set aside

- Today `cdcf_hold_code_blocks()` finds `<pre>` blocks with one regular
  expression. On a very long text PCRE gives up (backtracking limit), the
  function returns the HTML unchanged, and the code is translated.
- Find the blocks without a backtracking expression, so length does not
  matter. A `<pre>` with a `<code>` is set aside; one without (a poem) is still
  translated, as now.
- If setting the code aside fails for any reason, the job fails with an error
  and nothing is sent to the AI.

## 2. A changed Substack address is followed, not imported again

- Substack gives every post a numeric `id` that never changes. Store it on our
  copy of the original (`_cdcf_substack_id`).
- Look an article up by that id first, then by address. When the address has
  changed, write the new one to `substack_url` on the original and every
  translation.
- Articles imported before this change have no id; the next run finds them by
  address and stores it.
- Deleted articles are remembered by id as well as by address, so a deleted
  post that is renamed does not come back.

## 3. Embeds keep a link

- An embedded tweet becomes a quotation of its text with the author and a
  "View on X" link to it. The text is translated with the article.
- An embedded Substack post becomes a link with its title.
- Other embeds keep today's behaviour (an iframe becomes a link to its
  address).

## 4. "Reviewed" cannot be ticked while a translation is in progress

- While the translation status is `enqueued` or `processing`, the
  "Reviewed by a person" checkbox is disabled in the editor, with the note
  "Translation in progress".
- WordPress also refuses the tick on save while a translation is in progress
  (an editor page opened earlier, or the REST API), with that message.
- A failed or finished translation enables it again.

## Approaches

Each fix had one sensible way. For 4, disabling the checkbox alone was
rejected: a page opened before the job was queued, or a REST call, would still
tick it, so the server refuses too.

## Not in scope

Quotations from Magisterial documents taken from official translations: a
separate design.
