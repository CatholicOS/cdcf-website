# Events written on the website: design

Date: 2026-12-26. Builds on the article editor (`/my-articles`,
added in #489, extended in #492 and #495) and on [the events design](2026-12-02-events-design.md).

## Why

Authors write articles on the website, but an event can only be created in
wp-admin, in English, by someone who knows the fields and remembers to run
Translate All. The Foundation wants its authors to create events and articles
right from the website, and in time not to depend on Substack.

## Goals

- An author creates, previews, schedules and publishes an event on the
  website, in any of the six languages. The other versions, English included,
  are made automatically.
- The same editor carries the event through its life: correcting details,
  cancelling, postponing, rescheduling, and the write-up afterwards.
- A date or status changed there is right in every language within a minute.
- Autosave to the browser, the cover image, previews, scheduling and deleting
  a draft work as they do for articles.

## Non-goals

- Creating series, partners, academic collaborations or press articles. The
  editor picks from published ones; new ones are made in wp-admin.
- Recurring events, registration on our own site, or messages to the people
  who registered elsewhere.
- Bell, phone or email notices about new or cancelled events.
- A "translated automatically" note on event pages. They have none today.
- Withdrawing a published event. That stays in wp-admin.

## Anti-goals

- A cancelled or moved event that still shows its old details in any language.
- A translation overwriting what the author wrote.
- Losing text or formatting of an event written in wp-admin.
- A second copy of the article editor that has to be fixed twice.

## Who may do what

WordPress's capabilities decide, as for articles.

| Role                  | Events they see and edit | Publish or schedule    |
| --------------------- | ------------------------ | ---------------------- |
| Contributor           | their own                | no: submits for review |
| Author                | their own                | yes                    |
| Editor, administrator | everyone's               | yes                    |

Contributors cannot edit an event once it is published, and only users with
`upload_files` add images: both follow from WordPress. An editor's change
does not change the event's author.

Saving writes to every language version, so the caller must be allowed to edit
all of them. Normally they are, as translations take the original's author. If
one belongs to someone else, the event opens read-only and says that an editor
can change it. Nobody gets rights that WordPress does not give them.

A draft that was never public can be deleted, by whoever may delete it in
WordPress, and goes to the trash for 30 days, as for articles. An event that
was ever public cannot be deleted here: it is cancelled.

## Approaches

The site reads an event's **shared details** (time, address, status,
registration, price, series, organizers, press) from its published English
version; without one, each language shows its own copy. The translation job
fills only empty fields. So once an Italian event has been translated, a change
made on the Italian version alone would not be shown elsewhere.

1. **The editor keeps every version up to date (chosen).** The author sees one
   form. Text is saved in their language; shared details are saved to all six
   versions. The site's queries and the rule in wp-admin ("edited on the
   English event") stay as they are. The details are stored several times, so
   the design has to say which copy counts (below).
2. The site reads the details from the original, whatever its language. One
   copy, but every event query, the structured data and the rule in wp-admin
   change, and an editor has to find out which version is the original.
3. Events are written in English only. Simplest, and ruled out: authors who do
   not write in English could not create events.

## The shared details

- **Which copy counts:** the English version's when it is published, otherwise
  the original's. The editor reads by this rule, so a change made on the
  English event in wp-admin is what the author sees next.
- **Creating a translation** copies every shared detail to it at once, before
  its text is queued. Defaults (time zone, attendance, status, currency) never
  stand in for the author's values.
- **Saving** writes every shared detail to every version that exists, also one
  in the trash, which may be taken out again, and also a detail that was
  emptied. The translation job does the same for its version before publishing
  it, so that it cannot undo a save made while it ran. Until English is published, or if
  its translation fails, the other languages are therefore right as well.
- Creating and saving use the lock the article editor uses, on the original's
  id, so that neither can miss the other's change.
- The `version` that guards against overwriting covers the details that count
  as well as the text, so a change in wp-admin meanwhile gives
  `409 article_changed` (the shared code keeps its error codes), and the author
  chooses, as for articles.
- If a copy cannot be written, the save fails with an error and says so.
  Saving again repairs it.

**Cover image:** treated as a shared detail, using each language's version of
the image when it has one. A new poster replaces the old one everywhere.

**Venue and city** are text, translated in each language ("Roma", "Rome"). When
they change, the new wording is written to every version as typed, so that no
page pairs the new street with the old venue, and "Translate again" is ticked.

**Text the author empties** (summary, venue, city, highlights, write-up) is
emptied in every version by the save itself, since the translation job skips
empty text. The job itself does not change for articles.

**A translation under way** when text is saved could bring the old text back,
so such a save always queues the translations again, and says so.

## Which version is the original

Translations of events get the `translated_from` mark that articles have, so:

- only the original is listed and edited on the website, and only it can be a
  source for translation (`409 not_the_original`), in wp-admin as well;
- in a group without any mark, the English version is the original, or the
  event itself when there is no English one. The versions of the one event
  that is live today are marked right after the deploy, as was done for pages.

## The form

One page, `/[lang]/my-events/[id]`, in this order:

1. Title.
2. When: start, end (optional), time zone. Times are those at the venue. A new
   event starts with the browser's time zone when it is one we offer, else
   Europe/Rome.
3. Where: in person, online or hybrid. Venue, address and country are hidden
   for an online event; what was typed stays until saved, then is cleared.
4. Registration link, price and currency.
5. Series and co-organizers, picked from published ones and shown in the
   page's language. The fields are left out when there is nothing to pick.
6. Cover image, with the hint that 1920 px wide looks best.
7. Summary and description, with the article editor's toolbar.
8. For a published event, a section **Changes and follow-up**: status, press
   coverage, highlights and write-up.

Drafts may be saved with anything missing. Publishing, scheduling or
submitting needs a title, a description, a start, and a country unless the
event is online; what is missing is shown beside its field. Always refused:
an end before the start, a malformed date, a registration link that is not
`http(s)`, a negative price, or a choice that is not on our lists. An event in
the past can be published, after a reminder that it will show as past.

Preview needs a start, as the event page cannot be drawn without one; the
button says so.

## Changing a published event

| Choice      | What happens                                                                         |
| ----------- | ------------------------------------------------------------------------------------ |
| Correction  | The details change; nothing is announced as changed.                                 |
| Rescheduled | Asked for when the start changes. The start shown until now becomes the previous one |
| Postponed   | The date stays; no register button.                                                  |
| Cancelled   | The page stays, marked cancelled; no register button. Confirmed before saving.       |

A cancelled or postponed event can be set back to scheduled. When an event is
rescheduled more than once, the previous start is the last one shown.

**Write-up:** a second text field. It appears in the other languages only once
translated.

**Translate again** is ticked when any text changed, and can be unticked. Its
hint says that corrections made by hand to translations are lost. For changes
to shared details alone it stays unticked, as none is needed.

## Pages and routes

- `/[lang]/my-events`: the list, newest change first, 20 per page, with **New
  event**. Editors get **Mine** and **Everyone's**, with the author's name.
  The account menu shows it wherever it shows My articles.
- `GET`/`POST /cdcf/v1/my-events`, `GET`/`PATCH`/`DELETE
/cdcf/v1/my-events/{id}`, `POST /cdcf/v1/my-events/{id}/images`: as for
  articles, with an event's fields and `scope=all` on the list for editors.
- `GET /cdcf/v1/my-events/options?lang=`: series, organizers, press articles,
  time zones, countries and currencies to pick from.
- `/api/my-events/*` on the website, with preview turning on draft mode for an
  event that WordPress confirmed the caller may edit.

A new event never gets the slug `series`, which is the address of the series
pages, in any language.

## Shared with articles

The save, lock, version, scheduling, deletion, image and local-storage code is
used by both, moved into shared functions, hooks and components where it now
says "article". Articles behave exactly as before, and their tests stay.
Two differences matter:

- Unsaved changes are kept per signed-in user, not per author, because an
  editor may open someone else's event.
- The check that the editor keeps the whole text covers the description and
  the write-up. When either would lose something, the event opens in wp-admin
  instead, from a link.

The translation activity menu and its notices cover events as they cover
articles: authors see those of their own events, editors those of all, and
administrators everything.

## Delivery

1. **Write and publish:** the list, the form up to the description, preview,
   scheduling, deleting, translations and the shared details.
2. **Changes and follow-up:** status, press coverage, highlights and write-up.

Both are finished before a production deploy, so that no one can publish an
event here and then not cancel it. That deploy needs the user's approval.

`docs/events.md` and `AGENTS.md` are updated with each. The privacy policy's
line about unsaved articles kept in the browser is to mention events.

## Testing

- Automated: every version after create, save, a new cover, a new venue,
  emptying a detail or a text, and a change in wp-admin; a save while
  translations are being created or under way; who sees and
  edits what; each refusal; the form's rules; the article editor unchanged.
- On the local WordPress with a real database: an event written in Italian,
  published, translated, moved and then cancelled, checked in Italian, English
  and German, with its structured data.
- Texts in all six languages.

## Left to the builder

File and function names, how the shared code is split, the look of the form
within the site's existing styles, and the wording of texts.
