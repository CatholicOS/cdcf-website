# Comments on articles: design

Date: 2026-12-26. Status: approved 2026-12-26.

## Why

Articles have said "Comments are coming soon" since the site opened. Disqus was
removed in #496 because it brought third-party cookies and kept the readers'
words on someone else's servers. The Foundation wants readers and authors to
talk under an article, on its own site.

## Goals

- Anyone reads comments; anyone signed in writes them.
- One conversation per article, the same in all six languages.
- Threads: an author can answer a reader, and readers each other.
- Nothing from a newcomer is public before a person has approved it.
- Approving, rejecting and marking as spam takes one click on the website.
- No third-party cookies, and nothing sent to an outside service.

## Non-goals

- Comments on events, projects or pages.
- Translating comments. A "Translate" button may follow later.
- Anonymous comments, likes, images, formatting, or editing a comment.
- An automatic spam filter (see [Spam](#spam)).
- Synchronising with the comments on Substack.

## Anti-goals

- An email address, or a hash of one, visible to the public.
- A second way in that skips approval.
- Comments that wait because nobody was told.

## Approaches

1. **One conversation for all languages** (chosen by the user). Everyone sees
   every comment, so some are in a language they do not read.
2. **One per language.** Easier to read, but splits a small readership into six
   nearly empty threads.
3. **One conversation, translated on request.** Sends people's words to the
   translation provider and costs money. It can be added to 1 later.

Comments are kept as WordPress's own, not in a table of ours: its statuses
(waiting, approved, spam, trash), its Comments screen and its backups then work
without further code.

## What readers see

```text
Comments (3)

Maria B. · 26 December · Italiano
Grazie, molto utile!
Reply
  │ John D. · Author · 26 December
  │ Thank you, Maria.
  │ Reply

Peter K. · 27 December            [only Peter and moderators see this]
Waiting for approval
Does this work on a Mac?
Approve · Reject · Spam           [moderators only]

[ Write a comment…                         ]  [ Post ]
Signed out: "Sign in to comment"
```

- Threads oldest first, and the replies under each oldest first.
- Threads have one level. A reply to a reply joins the same thread and names the
  person it answers, so that it stays readable on a phone.
- The article's author has an "Author" label.
- A comment carries the language of the page it was written on, shown when it
  is not the language of the page being read.
- Plain text of at most 5,000 characters. Line breaks are kept, web addresses
  become links with `rel="ugc nofollow"`.
- The heading, buttons and messages are in all six languages.

## Who may do what

| Who                   | Read | Write | Delete own | Moderate          |
| --------------------- | ---- | ----- | ---------- | ----------------- |
| Visitor               | yes  | no    | no         | no                |
| Signed-in user        | yes  | yes   | yes        | no                |
| The article's author  | yes  | yes   | yes        | their own article |
| Editor, administrator | yes  | yes   | yes        | every article     |

Moderators may approve, reject, mark as spam, and delete an approved comment.
Their own comments need no approval on articles they moderate.

A comment waits for approval when any of these holds:

- its writer has no approved comment yet;
- a comment of theirs was marked as spam, and none was approved since;
- it has more than two links (WordPress's own setting, 2 today).

Limits: at most three comments waiting per person, and five in ten minutes.

Deleting a comment that has replies leaves "Comment deleted" in its place, so
the replies keep their sense. A rejected comment goes to WordPress's trash, where
it can be restored for 30 days.

Comments can be closed on one article with WordPress's own "Allow comments" box
on the original: existing ones stay readable.

## Notices

| What happened                     | Who is told                                    | Phone | Email |
| --------------------------------- | ---------------------------------------------- | ----- | ----- |
| A comment waits for approval      | the author, and every editor and administrator | on    | on    |
| A comment was published           | the article's author                           | on    | off   |
| Someone answered you              | the person answered                            | on    | on    |
| Your waiting comment was approved | its writer                                     | on    | on    |

- Phone and email are the defaults of three new kinds in the notification
  settings: comments to approve, comments on my articles, and answers to my
  comments (which includes the approval). The bell always shows them all.
- Nobody is told about their own action, nor twice about one comment. An answer
  that waits for approval reaches the person answered when it is approved.
- A notice opens the article at the comment, where the buttons are.
- When one moderator has decided, the notice is marked read for the others.
- A rejected comment sends no notice. Emails never contain the comment's text.

## Spam

"Spam" uses WordPress's own spam status, so the comment appears under Spam on
WordPress's Comments screen and can be restored there. Its writer's next
comments wait for approval again. Spam is deleted after 30 days.

Decisions made on WordPress's screen have the same effects as those made on the
website, because both go through WordPress's change of status.

No automatic filter is used. Akismet, the usual one, would send every comment
and details of its writer to an outside company, and with sign-in and approval of
newcomers there is little left for it to catch. WordPress's spam status is what
it works with, so it can be added if spam becomes a burden.

## Names and personal data

- A comment shows the account's display name. Accounts made by website sign-in
  can have the email address as their name: such a person is asked for a public
  name before the first comment, and it becomes their display name.
- With the comment are kept its text, time, language and the account's number.
  The email and network addresses that WordPress normally copies into each
  comment are left empty.
- No profile pictures: their address is made from the email address.
- When an account is deleted, its comments stay without the name ("Former
  member"), so that conversations keep their sense. Anyone who wants them gone
  deletes them first. Notices naming the person lose the name too. This comes
  with the comments themselves (PR B), not with closing WordPress's own ways:
  the account's number is removed directly in the database, so that it does not
  depend on who deletes the account.
- The privacy policy (foundation-docs #107) needs a section on comments before
  this goes live.

## Closing the other ways in

Today every article is open to comments in WordPress itself. Only the new
routes will create comments. WordPress's comment form, its REST and GraphQL
comment writes, XML-RPC's comment methods and pingbacks are refused, for
moderators too: they change a comment's text in wp-admin only. The public REST and
GraphQL comment lists are limited to people who may moderate, since they show
addresses derived from the email.

## How it is built

- **Where:** a comment belongs to the original article, whichever version it was
  written on; `cdcf_new_article_original_id()` finds it. An article from Substack
  uses our stored copy of the original.
- **Routes** under `cdcf/v1`, reached through the website's server as for
  `/my-articles`:

  | Method   | Route                       | What                                               |
  | -------- | --------------------------- | -------------------------------------------------- |
  | `GET`    | `/article-comments/{post}`  | The conversation; own waiting ones; `can`. Public. |
  | `POST`   | `/article-comments/{post}`  | Write: `text`, `reply_to`, `lang`. Signed-in.      |
  | `POST`   | `/comments/{id}/moderation` | `approve`, `reject` or `spam`. Moderators.         |
  | `DELETE` | `/comments/{id}`            | One's own, or as a moderator.                      |
  | `PUT`    | `/me/public-name`           | The name shown. Signed-in.                         |

- The browser loads the comments after the article, so article pages stay cached
  and the same for everyone. An error shows a notice with "Try again" and never
  affects the article.
- What someone typed is kept when they have to sign in again or posting fails.
- Notices use `cdcf_notify()` through the queue, as those of new articles do.

## Checks before it goes live

- Unit tests for every rule in "Who may do what", "Notices" and "Names".
- On a real local WordPress: each closed way in is refused, and approving on
  WordPress's own screen sends the same notices.
- In a browser: write, wait, approve, answer, spam and delete, by keyboard and
  at phone width.
