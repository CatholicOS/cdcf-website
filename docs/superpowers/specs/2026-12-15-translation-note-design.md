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
- The AI translation fills it in when it finishes, so translating again
  restores it. A translation of a translation names the true original.
- An editor who has reviewed or rewritten a translation clears the setting,
  and the note disappears.
- The 25 existing translations are marked as translated from English
  (confirmed by the owner on 2026-12-15).

## Non-goals

- Projects, events, bios and pages.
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
