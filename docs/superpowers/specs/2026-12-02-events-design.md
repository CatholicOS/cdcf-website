# Events section — design

Date: 2026-12-02. Status: draft for approval.

## Why

The Foundation convenes and co-runs events. On 7 November 2026 it held the
"CDCF + EvLab Hackathon @ BAIF: From Roadmap to Practice" at the Pontifical
University of the Holy Cross in Rome. About 60 people attended, more than 15
projects were started, and at least six outlets covered it. The site has no
record of it. Its blog has only the default "Uncategorized" category, and the
frontend does not filter posts by category.

The Events section has two jobs:

1. **Announce** upcoming events and send people to register on whatever
   platform the organizers chose: Luma this time, perhaps Eventbrite or a
   diocese's own page next time.
2. **Archive** what happened. The same entry, once the event has ended,
   carries a write-up and the press coverage, so the site builds up a history
   of what the Foundation has convened.

The first archived entry is the Rome hackathon. The first announcements are
likely to be the V2S (Virtual-to-Sacramental) Hackathons: four, one in each
of four US dioceses, in early 2027. CDCF runs these with Evangelization Lab
and the Leonum Institute.

## Goals

- Events CDCF convenes **or co-runs** appear, with their co-organizers
  named. CDCF is working jointly with BAIF (Builders Artificial Intelligence Forum), Evangelization
  Lab and the Leonum Institute. An event reads "convened by CDCF with …", not
  as if CDCF were the sole host.
- An event can belong to a **series** (e.g. "V2S Hackathons"). The series
  has its own page describing the initiative and listing its events.
- Upcoming events show in three places:
  - **The Events page.**
  - **The home page:** a strip right after the hero.
  - **The articles page** (`/blog`): the same strip, above the article list.

  The News menu gains an Events link.

- An event moves from upcoming to past **by itself** when its end time
  passes. No one edits it.
- Everything a reader sees is available in all six locales.

## Non-goals

- Ticketing, RSVPs, attendee lists, payments: registration happens on the
  organizer's chosen platform.
- Reading events from Luma or any other platform automatically. Luma's API
  needs a paid plan and covers only Luma events.
- Calendar feeds (`.ics`), "add to calendar" buttons, embedded maps.
- Events CDCF only attends without co-running them.
- A REST creation endpoint with auto-translation, like `POST /team-member`.
  Events are entered in wp-admin, or through `wp/v2` plus
  `POST /cdcf/v1/translate-all`. One can be added later if events become
  frequent.

## Anti-goals

These would make it a failure even if it technically works:

- **No empty states in public view.** The home page and the articles page
  never show "No upcoming events". The strip disappears when there are none.
- **No register button after an event has ended.** Not on any page, and not
  in the structured data.
- **No outcomes the Foundation didn't state.** A write-up never claims
  outcomes the Foundation has not supplied or approved. Press coverage is
  cited as coverage, not restated as the Foundation's own claim.
- **No partner duplicated just to show it on an event.** The Leonum Institute
  is already on the site as the Catholic University of America academic
  collaboration (department "Leonum Institute", link leonum.catholic.edu). It
  must not be duplicated as a Partner.

## Constraints

- **Stack:** headless WordPress with WPGraphQL, ACF **free** (6.x), Polylang,
  and Next.js 15 (App Router) with next-intl. See `AGENTS.md`.
- **No repeaters.** ACF free has no repeater field, so variable-length lists
  (co-organizers, press articles) must be relationship fields pointing at
  posts.
- **`has_archive => false`.** New content types must set it, so they don't
  hijack page URIs (`AGENTS.md`, WPGraphQL gotchas).
- **One shared WordPress backend.** Staging and production share it. The
  frontend's new GraphQL fields must exist before either frontend queries
  them. Ship with `deploy.yml -f environment=production` (frontend and
  backend together), then deploy staging.
- **Coverage.** New `handlers/` or `includes/` files use
  `defined('ABSPATH') || exit;` (Codecov patch coverage).
- **Partners row on the home page.** It already renders whenever any
  `partner` exists. Adding Evangelization Lab and BAIF as Partners makes the
  row appear. This is **approved**.

## Approaches considered

1. **Two new content types, "Event" and "Event Series", plus a small
   "Press article" type. Chosen.** This matches every other content type on
   the site (projects, academic collaborations). Each gets its own wp-admin
   screen and fields, and the existing AI translation queue covers it. Date
   ordering and the upcoming/past split are simple. It is the most new code,
   and it needs a production deploy.
2. **Blog posts in an "Events" category, with event fields added to posts.**
   Less code, and announcements would appear in the article feed. But every
   post's editor would carry event fields. Ordering by event date rather than
   publish date is awkward. A series would be a tag with no page of its own,
   and announcements would be mixed with articles. Rejected.
3. **Read events from Luma automatically.** Paid API, Luma only, and
   write-ups, press and translations would still need WordPress. Rejected.

The owner chose approach 1.

## Decided design

### Content model (WordPress theme)

**`event`** (Polylang-translated; `has_archive => false`; rewrite slug
`events`; `show_in_graphql`, single `event`, plural `events`; supports title,
editor, excerpt, thumbnail):

| Field                    | Type                                             | Translated                              | Notes                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| title                    | core                                             | yes                                     | Event name.                                                                                                                                                                                                                                 |
| content                  | core                                             | yes                                     | The announcement. It stays as published after the event (owner's decision, 2026-12-03); results go in `event_writeup`.                                                                                                                      |
| excerpt                  | core                                             | yes                                     | One or two sentences for cards.                                                                                                                                                                                                             |
| featured image           | core                                             | —                                       | Cover image on cards and the event page.                                                                                                                                                                                                    |
| `event_start`            | date_time_picker                                 | no                                      | Wall-clock time **at the venue**. Required.                                                                                                                                                                                                 |
| `event_end`              | date_time_picker                                 | no                                      | Wall-clock time at the venue. Optional; defaults to the start.                                                                                                                                                                              |
| `event_timezone`         | select (IANA names)                              | no                                      | Required, e.g. `Europe/Rome`, `America/Denver`. Turns the wall-clock times into an instant.                                                                                                                                                 |
| `event_attendance`       | select                                           | no                                      | `in_person` (default), `online`, `hybrid`. `online` hides the venue; `hybrid` shows the venue plus "Also online".                                                                                                                           |
| `event_venue_name`       | text                                             | yes                                     | e.g. "Pontifical University of the Holy Cross".                                                                                                                                                                                             |
| `event_street_address`   | text                                             | no                                      | e.g. "Piazza di Sant'Apollinare 49".                                                                                                                                                                                                        |
| `event_postal_code`      | text                                             | no                                      | e.g. "00186".                                                                                                                                                                                                                               |
| `event_city`             | text                                             | yes                                     | e.g. "Rome" / "Roma". Shown on cards, and `addressLocality` in JSON-LD.                                                                                                                                                                     |
| `event_region`           | text                                             | no                                      | Optional, e.g. "RM", "CO".                                                                                                                                                                                                                  |
| `event_country`          | select (ISO 3166-1 alpha-2)                      | no                                      | Required unless online, e.g. `IT`, `US`. Displayed as the localized country name.                                                                                                                                                           |
| `event_status`           | select                                           | no                                      | `scheduled` (default), `cancelled`, `postponed`, `rescheduled`.                                                                                                                                                                             |
| `event_previous_start`   | date_time_picker                                 | no                                      | Only with `rescheduled`: the original start, in the same zone.                                                                                                                                                                              |
| `event_registration_url` | url                                              | no                                      | Shown only while the event is upcoming and not cancelled or postponed.                                                                                                                                                                      |
| `event_price`            | number                                           | no                                      | Lowest price; `0` (default) for free. Used only in JSON-LD `offers`.                                                                                                                                                                        |
| `event_price_currency`   | select (ISO 4217)                                | no                                      | Default `USD`; `EUR` etc.                                                                                                                                                                                                                   |
| `event_highlights`       | text                                             | yes                                     | Optional short line for past-event cards, e.g. "60+ participants · 15+ projects".                                                                                                                                                           |
| `event_writeup`          | wysiwyg                                          | yes                                     | Optional, added after the event: a short summary of the turnout and results, shown below the announcement under "What happened". When the page-language post has one, past-event cards say "Read what happened", otherwise "Event details". |
| `event_series`           | relationship → `event_series`, max 1             | no (points at the same-language series) | Optional.                                                                                                                                                                                                                                   |
| `event_organizers`       | relationship → `partner`, `acad_collab`; ordered | no (points at same-language siblings)   | Co-organizers besides CDCF.                                                                                                                                                                                                                 |
| `event_press`            | relationship → `press_article`; ordered          | no (same ids in every language)         | Press coverage.                                                                                                                                                                                                                             |

**`event_series`** (Polylang-translated; `has_archive => false`; rewrite slug
`events/series`; GraphQL single `eventSeries`, plural `eventSeriesItems`):
title, content (what the initiative is), excerpt, featured image, and
`series_organizers` (relationship → `partner`, `acad_collab`, ordered).

**`press_article`** (**not** registered with Polylang: language-neutral, one
post per article; not public on its own; `show_in_graphql`). It has these
fields:

- **title:** the headline, in its original language.
- **`press_outlet`:** text, e.g. "EWTN News".
- **`press_url`:** url.
- **`press_language`:** select, an ISO 639-1 code, e.g. `en`, `it`, `pt`, `es`.
- **`press_date`:** date picker.

Press articles are not translated. Each is listed in its own language, with
only the surrounding labels localized. They are outside Polylang, so one set
of ids serves every language.

**Translation: English is the single source for shared fields.** Register
`event` and `event_series` in `pll_get_post_types`. Each event has two kinds
of field, and each is read from a different post:

- **Translated fields** (title, content, excerpt, `event_venue_name`,
  `event_city`, `event_highlights`) are read from the page-language post.
  - **How they're translated:** the existing AI queue translates them, since
    it picks fields by ACF type (`CDCF_TRANSLATABLE_ACF_TYPES`).
  - **Missing translation:** an event with no translation in a language
    returns 404 at that language's URL and is absent from that language's
    listing, as projects and academic collaborations do: `getEvent` asks for
    the `translation(language:)` of the slug and gets `null`, and the
    listings query by language. There is no fallback to the English post.
- **Shared fields** are read **only from the English post**, whatever
  language the page is in. They are:
  - the start, end, time zone and attendance mode;
  - the street address, postal code, region and country;
  - the status and the previous start;
  - the registration URL, price and currency;
  - the series, the organizers and the press articles.

  The frontend asks GraphQL for the English sibling (`translation(language:
EN)`, a pattern `lib/wordpress/queries.ts` already uses). Related posts
  (series, organizers) are resolved to the page language the same way, with
  `translation(language: $language)` on each node.

  This means:
  - **One place to edit.** Rescheduling, adding an organizer or adding press
    coverage is a single edit to the English event. It shows in all six
    languages within a minute.
  - **No drift.** Languages can't disagree about whether an event is
    upcoming, so the register-button anti-goal holds in every language.
  - **No new PHP to keep fields in step.**

  The copies the translation queue leaves on the other language posts are
  ignored. Their wp-admin field group shows a notice: "Dates, links,
  organizers and press are edited on the English event." Hiding those fields
  there is optional; it's the builder's call.

- **Re-translating a new write-up is manual.** When the write-up is added to
  the English event, the editor runs **Translate All** (the existing
  meta-box). Until then, other languages show no write-up and their cards say
  "Event details".

**Previews and links.** Add `event` and `event_series` to
`CDCF_FRONTEND_ROUTABLE_TYPES` and `CDCF_FRONTEND_PREVIEWABLE_TYPES`
(`includes/frontend-permalinks.php`). wp-admin's "View" and "Preview" then
open the Next.js routes, as they already do for `acad_collab`.

**Cache refresh.** Add `event` and `event_series` to the
`transition_post_status` revalidation hook's types (it revalidates the
`sitemap` tag). Page data otherwise refreshes through the existing 60-second
ISR.

### Partners

Create **Evangelization Lab** and **BAIF (Builders Artificial Intelligence Forum)** as `partner`
posts, translated, each with its URL and logo. The **Leonum Institute** is
referenced through the existing Catholic University of America academic
collaboration (post 601).

On an event or series page, the two kinds of co-organizer behave
differently:

- **A Partner** shows its logo and links to its own website.
- **An academic collaboration** shows "{department}, {university}" (e.g.
  "Leonum Institute, Catholic University of America") and links to its page
  on this site.

### Frontend (Next.js)

**Routes:**

- **`/[lang]/events` (the listing).** A WordPress page with a new **Events**
  page template, in all six languages, rendered by the catch-all through
  `PageRenderer`, like Blog and Donate. Its order is Hero → editor's intro
  (page content) → **Upcoming** → **Past** → CTA.
  - **Upcoming:** ascending by start, each with a register button. When
    there are none, the page (and only this page) says so in one line.
  - **Past:** descending by start, each with "Read what happened" or "Event details" (see `event_writeup`). Show 12
    at a time; pagination or "show more" is the builder's call.
- **`/[lang]/events/[slug]` (one event).** Cover image, title, date and time,
  venue ("Online" for online events; venue plus "Also online" for hybrid ones), series link, co-organizers, then a register button
  while upcoming. Below that come the content, then "Press coverage":
  outlet · headline (linked, `hreflang` set) · language name · date, newest
  first.
- **`/[lang]/events/series/[slug]` (a series).** Description, co-organizers,
  then the series events, upcoming then past, as on the listing. `series` is
  therefore a reserved event slug.

**Strips.** `UpcomingEventsStrip`:

- **Contents:** up to three of the soonest upcoming events (title, date,
  city, register button) and a "See all events →" link.
- **Where it renders:** right after the hero in `renderHome`, and above
  `BlogFeed` in `renderBlog`.
- **Empty state:** it renders nothing when there are no upcoming events.

**Navigation.** The News dropdown in `components/Header.tsx` becomes Latest
Articles, **Events**, Our Authors. The footer gains an Events link beside
the blog link.

**Upcoming versus past** is decided at render time. An event is upcoming
while `now < end` (end defaults to start). The instant comes from the
wall-clock value plus `event_timezone`. ISR keeps this within about a minute.

**Dates** are shown in the **event's** time zone, formatted for the page
locale, with the zone's abbreviation, e.g. "Sat 7 Nov 2026 · 9:00–17:00
CET". Use `Intl.DateTimeFormat` with `timeZone`; no new date library is
expected.

**Register button label.** Derived from the registration URL's host:

- `luma.com` / `lu.ma` → "Register on Luma".
- `eventbrite.*` → "Register on Eventbrite".
- Anything else → "Register".

All three are next-intl strings, with the platform name interpolated.

**Status on the page.** For a cancelled, postponed or rescheduled event, the
page and its cards show a badge ("Cancelled", "Postponed", "Rescheduled —
was {previous date}"). A cancelled or postponed event shows no register
button. A cancelled event stays where its date puts it, upcoming or past. A
postponed event stays at its original date until it is rescheduled.

**SEO.**

- Per-page metadata, as on the academic-collaboration page.
- Sitemap entries for events and series.

### Structured data (JSON-LD)

This follows Google's
[Event structured data](https://developers.google.com/search/docs/appearance/structured-data/event)
guidance, read on 2026-12-02.

**Where.** One `schema.org/Event` object, in a
`<script type="application/ld+json">`, on **each event page** only. Google
supports only pages that focus on a single event, each at a unique URL. The
listing page, the strips and the series pages carry none. The builder may
add `schema.org/EventSeries` on series pages, but no rich result is expected
there.

**Language.** The JSON-LD is in the page's language: the translated `name`,
`description` and `location.name`, plus `inLanguage` set to the locale. Each
translation is its own page with its own markup.

**Properties** (Google's required properties come first):

| Property              | Source                                                                                                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`                | Title only, with no venue, price or "register" wording.                                                                                                                                                            |
| `startDate`           | `event_start` + `event_timezone` as ISO 8601 **with offset**, e.g. `2026-11-07T09:00:00+01:00`.                                                                                                                    |
| `location`            | `Place`: `name` = `event_venue_name`; `address` = `PostalAddress` with `streetAddress`, `postalCode`, `addressLocality` (`event_city`), `addressRegion` (if set) and `addressCountry` (ISO code).                  |
| `endDate`             | `event_end` (or start) with offset.                                                                                                                                                                                |
| `eventStatus`         | `https://schema.org/EventScheduled`, `…EventCancelled`, `…EventPostponed` or `…EventRescheduled`, from `event_status`.                                                                                             |
| `previousStartDate`   | Only when rescheduled, from `event_previous_start`.                                                                                                                                                                |
| `eventAttendanceMode` | `https://schema.org/OfflineEventAttendanceMode`, `…OnlineEventAttendanceMode` or `…MixedEventAttendanceMode`, from `event_attendance`. For `hybrid`, `location` is an array: the `Place` plus a `VirtualLocation`. |
| `description`         | The excerpt (plain text).                                                                                                                                                                                          |
| `image`               | Featured image, absolute URL.                                                                                                                                                                                      |
| `organizer`           | An array: CDCF as an `Organization` (name, site URL), then each co-organizer (`Organization`, name, url: the Partner's URL or the academic collaboration's website URL).                                           |
| `offers`              | **Only while upcoming, not cancelled or postponed, and with a registration URL:** `Offer` with `url` = registration URL, `price` = `event_price`, `priceCurrency`, `availability` = `https://schema.org/InStock`.  |

**Rules from Google's guidance:**

- On a status change, keep `startDate` and the other properties, and change
  only `eventStatus`. A rescheduled event takes the new dates, plus
  `previousStartDate`.
- Use the date without a time only when the hour is unknown. Never write
  midnight as a placeholder. Every event here has a time, because
  `event_start` is a date-time.
- Google does not show online-only events as rich results; its guidance
  requires a physical location. An online-only event still gets markup, with
  `location` as a `VirtualLocation` whose `url` is the registration URL.
  This is valid schema.org for other consumers.
- Past events keep their markup, without `offers`. Google's page is silent
  on removing it, and the markup stays accurate.
- The cover image should be at least 1920 px wide (minimum 720 px). The
  featured-image instructions in wp-admin say so.

**Testing.**

- **Unit tests:** the JSON-LD builder, as a pure function from event data to
  an object. Cover:
  - the offset across a DST boundary;
  - no `offers` once past, cancelled or postponed;
  - `previousStartDate` only when rescheduled;
  - `VirtualLocation` for online events and `Place` plus `VirtualLocation` for hybrid ones;
  - organizers in order.
- **After the production deploy:** run the Rome hackathon page through the
  [Rich Results Test](https://search.google.com/test/rich-results) and fix
  any critical errors.

**UI strings.** New keys in all six `messages/*.json` (an `events`
namespace, plus the `nav` key for the menu).

### First content

- **Partners: both added on 2026-12-02, each translated into the other five
  languages.**
  - **BAIF:** English partner post 1701, logo media 1700, link
    `https://www.baif.ai/`.
  - **Evangelization Lab:** English partner post 1708, logo media 1707, link
    `https://evangelizationlab.com/`. Its logo was rebuilt from the footer of
    its site: the SVG mark plus "Evangelization" (#111111) and "Lab"
    (#EF642E) in Zilla Slab Bold, with the text converted to outlines.
- **Rome hackathon event.** Start 7 Nov 2026 09:00, end 17:00, `Europe/Rome`.
  - **Venue:** Pontifical University of the Holy Cross. Street "Piazza di
    Sant'Apollinare 49", postcode `00186`, city Rome/Roma, region `RM`,
    country `IT`. Status `scheduled`. Price `0`, currency `EUR`.
  - **Organizers:** Evangelization Lab, Leonum Institute (CUA), BAIF.
  - **Registration URL:** `https://luma.com/rerimg61`, kept for the record.
    It is not shown, since the event is past.
  - **Highlights:** "60+ participants · 15+ projects".
  - **Description:** the announcement, written as before the event and
    approved by the owner (published 2026-12-03).
  - **Write-up** (`event_writeup`): drafted from the outcomes the published
    coverage reports: 60+ participants, 15+ projects, the projects the
    articles name, and the V2S Hackathons that follow. Each claim is
    attributed to the coverage where it is the coverage's own. The owner
    approves the draft before publishing, then it is translated.
- **Press articles for the hackathon:**

| Outlet                | Headline                                                                                             | Lang | Date       | URL                                                                                                                                             |
| --------------------- | ---------------------------------------------------------------------------------------------------- | ---- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| EWTN News             | From the virtual to the sacramental: Hackathon in Rome reimagines parish life in age of AI           | en   | 2026-11-11 | <https://www.ewtnnews.com/vatican/from-the-virtual-to-the-sacramental-hackathon-in-rome-reimagines-parish-life-in-age-of-ai>                    |
| Catholic World Report | From the virtual to the sacramental: Hackathon in Rome reimagines parish life in age of AI           | en   | 2026-11-11 | <https://www.catholicworldreport.com/2026/11/11/from-the-virtual-to-the-sacramental-hackathon-in-rome-reimagines-parish-life-in-age-of-ai/>     |
| Gaudium Press         | Rome Hackathon Explores How Artificial Intelligence Could Transform Parish Life                      | en   | 2026-11-11 | <https://www.gaudiumpress.ca/rome-hackathon-explores-how-artificial-intelligence-could-transform-parish-life/>                                  |
| Gazeta do Povo        | Padres e programadores criam 15 projetos digitais em hackathon inspirado por encíclica do Papa       | pt   | 2026-11-11 | <https://www.gazetadopovo.com.br/mundo/padres-e-programadores-criam-15-projetos-digitais-em-hackathon-inspirado-por-enciclica-do-papa/>         |
| Infovaticana          | Un hackathon a Roma, ispirato a «Magnifica humanitas», propone l'uso dell'IA nella vita parrocchiale | it   | 2026-11-15 | <https://infovaticana.com/it/2026/11/15/un-hackathon-a-roma-ispirato-a-magnifica-humanitas-propone-di-usare-lia-nella-vita-parrocchiale/>       |
| Religión en Libertad  | ¿Evangelizar «sin personas»?... crean una IA donde «la última palabra sea siempre humana»            | es   | 2026-11-15 | <https://www.religionenlibertad.com/usa-edicion-hispana/261115/persona-siempre-ultima-palabra-catolicos-ia-servicio-evangelizacion_120962.html> |

The CWR page refused automated reading (HTTP 403). Its headline and date are
inferred from its URL, which matches the EWTN piece, and must be checked by
hand before entry.

### Testing

- **Vitest:**
  - Instant computation from wall-clock time plus zone, including a DST
    boundary.
  - The upcoming/past split at the boundary, and end defaulting to start.
  - The register label for each host.
  - Date formatting per locale.
  - The new `lib/wordpress` helpers.
  - The strip renders nothing when empty.
  - The register button and `offers` are absent once past.
- **PHPUnit:** whatever new PHP has logic beyond registration (e.g.
  relationship sibling resolution, if new code is needed).

## Left to the builder

- Card and page visual design, within the existing `cdcf-` utilities and
  section patterns.
- Past-events pagination versus "show more".
- Whether the strip and the listing share one card component.
- The IANA list in the time-zone select: a curated short list is fine, as
  long as it includes Europe/Rome and the US zones.
- How the GraphQL queries are shaped and split, and whether date filtering
  happens in GraphQL or in the data layer. The volume is small: tens of
  events.
