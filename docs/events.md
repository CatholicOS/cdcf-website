# Events

The Events section lists the events the Foundation convenes or co-runs:
upcoming ones with a register button, past ones with a write-up and press
coverage. Design:
[`superpowers/specs/2026-12-02-events-design.md`](superpowers/specs/2026-12-02-events-design.md).

## Content types

All three sit under the **Events** menu in wp-admin.

| Type           | Slug            | Translated | What it is                                                                                    |
| -------------- | --------------- | ---------- | --------------------------------------------------------------------------------------------- |
| Events         | `event`         | Yes        | One occurrence, with a date, a place and a write-up.                                          |
| Event Series   | `event_series`  | Yes        | A recurring initiative (for example a hackathon series) that groups events.                   |
| Press Articles | `press_article` | No         | A link to coverage elsewhere: outlet, URL, language and date. One post serves every language. |

The Events page itself (`/events`) is an ordinary WordPress page that uses the
`Events` page template.

## English is the source for shared fields

An event has two kinds of field.

- **Translated fields** are edited in each language: title, content, excerpt,
  venue name, city and the highlights line.
- **Shared fields** are edited only on the **English** event, and every
  language reads them from there: start, end, time zone, attendance, street
  address, postal code, region, country, status, previous start, registration
  URL, price, currency, "has write-up", series, co-organizers and press
  coverage.

Rescheduling, adding an organizer or adding press coverage is therefore one
edit, and it shows in all six languages within a minute. The shared fields on
a non-English event are ignored; a notice on those edit screens says so
("Dates, links, organizers and press are edited on the English event.").

## Adding an event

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

1. Replace the description on the English event with the write-up of what
   happened. State only what the Foundation has confirmed; do not invent
   outcomes.
2. Optionally fill in **Highlights line** (for example "60+ participants")
   for the past-event card.
3. Run **Translate All** again. It is not automatic: until you do, the other
   languages keep the older description.
4. Tick **Write-up has replaced the description**. The past-event card then
   says "Read what happened" instead of "Event details". Tick it after the
   translations are done.

## Cancelled, postponed or rescheduled events

Never delete an event that was announced. Set **Status** on the English event:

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
