# Events

The Events section lists the events the Foundation convenes or co-runs:
upcoming ones with a register button, past ones with their announcement, an
optional write-up and press coverage. Design:
[`superpowers/specs/2026-12-02-events-design.md`](superpowers/specs/2026-12-02-events-design.md).

## Content types

All three sit under the **Events** menu in wp-admin.

| Type           | Slug            | Translated | What it is                                                                                    |
| -------------- | --------------- | ---------- | --------------------------------------------------------------------------------------------- |
| Events         | `event`         | Yes        | One occurrence, with a date, a place, its announcement and an optional write-up.              |
| Event Series   | `event_series`  | Yes        | A recurring initiative (for example a hackathon series) that groups events.                   |
| Press Articles | `press_article` | No         | A link to coverage elsewhere: outlet, URL, language and date. One post serves every language. |

The Events page itself (`/events`) is an ordinary WordPress page that uses the
`Events` page template.

## English is the source for shared fields

An event has two kinds of field.

- **Translated fields** are edited in each language: title, content, excerpt,
  venue name, city, the highlights line and the write-up.
- **Shared fields** are edited in wp-admin only on the **English** event, and
  every language reads them from there: start, end, time zone, attendance, street
  address, postal code, region, country, status, previous start, registration
  URL, price, currency, series, co-organizers and press coverage.

Rescheduling, adding an organizer or adding press coverage is therefore one
edit, and it shows in all six languages within a minute. The shared fields on
a non-English event are ignored; a notice on those edit screens says so
("Dates, links, organizers and press are edited on the English event.").

While the English version is not public, or there is none yet, each language
shows its own copy of the shared fields. The website's editor keeps the copies
equal; wp-admin does not.

## Writing an event on the website

Anyone who may write articles finds **My events** in the account menu. An event
can be written in any of the six languages; the language it is written in is the
original, and the others are translated from it.

- A new event is a draft, seen only by its author and the site's editors.
  Editors also see everyone's events.
- To publish or schedule it, it needs a title, a description, a start and,
  unless it is online, a country. Times are those of the venue.
- With "Translate it into the other languages" ticked, the translations start
  when it is published, and each appears when it is ready.
- A saved change of the date, place, price, link, series or co-organizers shows
  in every language at once, without a new translation. Changed text, venue or
  city needs one: tick the box when saving.
- When one of the language versions belongs to somebody else, the event can only
  be read there; an editor can change it.
- Once it is published, **Changes and follow-up** holds its status, the press
  coverage, the highlights line and the write-up: see
  [After the event](#after-the-event-the-write-up) and
  [Cancelled, postponed or rescheduled events](#cancelled-postponed-or-rescheduled-events).
  New press articles are created in wp-admin.

## Adding an event in wp-admin

1. Create the event in English. Fill in the title, description, excerpt, a
   cover image and the fields in **Event Fields**. Do not give an event the
   slug `series`: `/events/series` is reserved for series pages.
2. Set the start and end as the wall-clock time at the venue, and pick the
   **Time zone** of the venue. Do not convert to your own zone. The end is
   optional but cannot be before the start: WordPress refuses to save it.
3. Choose **Attendance**: in person, online or hybrid. Online events hide the
   venue. The **Country** is required unless the event is online.
4. Add the **Series** (optional), the **Co-organizers** (partners and academic
   collaborations) and any **Press coverage** (create Press Articles first).
5. Publish, then run **Translate All** from the AI Translation box under
   Languages. Wait for the badges to leave "Queued".
6. Check the translated titles. AI translation sometimes translates proper
   nouns, so reset any name that should stay as it is.

Events written through the REST API (scripts, `cdcf_api.py`) get the same
checks as the editor: dates in `meta` or `acf` must be `YYYY-MM-DD HH:MM:SS`,
the end cannot be before the start, and a write that sets the attendance or
country cannot leave an event that is not online without a country. A
refused write returns HTTP 400.

### Cover image

Use an image at least **1920 px wide** (Google's minimum is 720 px, but wide
images look sharper on the page and are preferred for rich results).

### Registration

The register button shows only while the event is upcoming, is not cancelled
or postponed, and has an `http` or `https` registration URL. Anything else
(an empty field, a relative link, `javascript:`) shows no button. The label
depends on the host:

| Registration URL host | Button label           |
| --------------------- | ---------------------- |
| `luma.com`, `lu.ma`   | Register on Luma       |
| `eventbrite.*`        | Register on Eventbrite |
| anything else         | Register               |

Once the event has ended no register button appears, whatever the status.

## After the event: the write-up

The description is the announcement, and it stays as it was published: do not
rewrite it in the past tense or replace it once the event is over. Results
go in two optional places instead:

1. **Highlights line**, for example "60+ participants · 15+ projects", shown
   on the past-event card.
2. **Write-up**, a short summary of the turnout and the results. The event
   page shows it below the announcement under "What happened", and the
   past-event card then says "Read what happened" instead of "Event details".
   State only what the Foundation has confirmed or the coverage reports, and
   attribute figures to their source.

On the website, write both under **Changes and follow-up**, in the event's own
language; "Translate this version into the other languages" is then ticked by
itself. Emptying one empties it in every language.

In wp-admin, write both on the event's original (the English one, unless it was
written in another language on the website), then run **Translate All** there
again; it is not automatic. Until they are translated the other languages show
no write-up. The translation re-translates the whole event, so check the translations afterwards and
re-apply any corrections made by hand (a venue name or title, say).

## Cancelled, postponed or rescheduled events

Never delete an event that was announced.

On the website, change the **Status** under **Changes and follow-up**. When the
start of a published event changes, the form asks why: a correction announces
nothing, and a moved event becomes **Rescheduled**, with the date shown until
now as its earlier one. Setting a cancelled or postponed event back to "Taking
place as planned" removes the earlier date. All of it shows in every language at
once.

In wp-admin, set **Status** on the English event:

- **Cancelled** or **Postponed**: the register button disappears and search
  engines are told the event status changed.
- **Rescheduled**: change the start and end to the new time and put the
  original start in **Previous start**.

## Where upcoming events appear

The Home page and the News page each show a strip of up to **three** upcoming
events, soonest first. When there are none the strip is not rendered at all,
with no empty message. An event moves from upcoming to past by itself when its
end time passes.

## Checking an event page

Each event page carries structured data (JSON-LD); series pages carry none.
After publishing a new event, test its public URL with Google's
[Rich Results Test](https://search.google.com/test/rich-results) and fix any
errors it reports, for example a missing address on an in-person event.
Online-only events are valid but Google does not show them as rich results.
