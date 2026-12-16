# A note on automatically translated articles

Status: approved 2026-12-15

## Intent

Visitors should know when the article they are reading was translated by AI,
and which language holds the author's own text. An author may write in any of
the six languages: an Italian original makes the English version a translation.

## What visitors see

On a translated article's page, under the date and author, a short note in the
page's language: "Translated automatically from Italian. Read the original",
linked to the original. The original has no note. If the original is not
publicly available, the note appears without the link. A page that falls back
to the English article shows the note when that text is itself a translation.

## How it works

- WordPress stores the original's language on each translated article, in a
  **Automatically translated from** setting on the article screen.
- The AI translation fills it in: on a new draft as soon as it is created, on
  an existing translation once its text is replaced. It stays.
- An editor who has reviewed a translation ticks **Reviewed by a person**, and
  the note disappears. Translating again unticks it.
- Only the original can be translated (added at the owner's request on
  2026-12-16). WordPress refuses any other source, whether asked by a button,
  the API or a queued job, so a translation never overwrites the author's text.
  Editing an article never starts a translation.
- The translation box on the article screen works from the original, whichever
  language that is. An article whose original is not recorded counts as a
  translation of its English version, or as the original if it has none.
- The 25 existing translations are marked as translated from English
  (confirmed by the owner on 2026-12-15).

## Non-goals

- Projects, events, bios and pages. A bio can be translated from any language:
  its owner edits it, in the language they choose.
- A note on blog cards or the All articles index: nearly every entry on the
  five other languages would carry it.

## Approaches

- **A setting filled in by the translation step (chosen).** Accurate for any
  original language, and editors can clear it.
- A WordPress tag: mixes with topic tags and is easily removed by accident.
- A sentence in the article text: gets translated itself, and shows up in
  excerpts and search.
- Working it out from existing data: not possible; the original language was
  never recorded.

## Constraint

A production deploy puts the website live before WordPress is updated, and
staging shares production's WordPress. The website must keep showing articles
when WordPress does not have the new field yet; only the note may be missing.
