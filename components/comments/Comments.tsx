'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { signIn } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import {
  type Gathered,
  gatherDrafts,
  keepNew,
  readDraft,
  writeDraft,
} from '@/lib/comment-drafts'
import { type ArticleComment, asAccount, threadsOf } from '@/lib/comments'
import { jsonInit } from '@/lib/review-client'
import { CommentActions, type CommentChange } from './CommentActions'
import {
  CommentError,
  type CommentErrorKey,
  commentErrorKey,
} from './CommentError'
import { CommentForm, type PostResult } from './CommentForm'
import { CommentItem } from './CommentItem'
import { NameForm } from './NameForm'
import { useCommentTarget } from './useCommentTarget'
import { useConversation } from './useConversation'

const HEADING = 'comments'
const textId = (replyTo: number) => `write-comment-${replyTo}`
const replyId = (id: number) => `answer-comment-${id}`

/**
 * The comments on an article, the same under all its versions. Loaded in the
 * browser, so that the article's page stays the same for everyone.
 */
export default function Comments({ postId }: { postId: number }) {
  const t = useTranslations('Comments')
  const { data, failed, load, run } = useConversation(postId)
  /** The comment chosen to be answered; 0 while none is. */
  const [chosen, setReplyTo] = useState(0)
  const [posting, setPosting] = useState(false)
  // One that has gone meanwhile can't be answered: its text moves to the form
  // for a new comment, unless it is being sent.
  const answerable = (data?.comments ?? [])
    .filter((c) => !c.deleted && !c.waiting)
    .map((c) => c.id)
  const replyTo = posting || answerable.includes(chosen) ? chosen : 0
  /** What is said, and to whom if to one account only. */
  const [said, setSaid] = useState({ text: '', to: '' })
  const setMessage = useCallback(
    (text: string, to = '') => setSaid({ text, to }),
    []
  )
  const [problem, setProblem] = useState<{
    id: number
    error: CommentErrorKey
  } | null>(null)
  /** The element to focus after the next render, else the heading. */
  const [focus, setFocusTo] = useState<{ id: string } | null>(null)
  const setFocus = (id: string) => setFocusTo({ id })
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => void load(), [load])
  useEffect(() => {
    if (focus) (document.getElementById(focus.id) ?? heading.current)?.focus()
  }, [focus])
  // A visitor isn't shown what waits for approval.
  const visitor = data?.account === ''
  const onArrival = useCallback(
    (found: boolean) =>
      setMessage(found ? '' : visitor ? t('notPublic') : t('gone')),
    [t, visitor, setMessage]
  )
  useCommentTarget(data !== null && !failed, load, onArrival)

  const account = data?.account ?? ''
  const message = said.to && account && said.to !== account ? '' : said.text
  const drafts = { account, post: postId }
  /** The answers in the form for a new comment that are also kept apart. */
  const gathered = useRef<Gathered>(new Map())
  const startText = () => {
    if (replyTo) return readDraft(drafts, replyTo)
    const start = gatherDrafts(drafts, answerable)
    gathered.current = start.gathered
    return start.text
  }
  const keep = (text: string) => {
    if (replyTo) writeDraft(drafts, replyTo, text)
    else keepNew(drafts, text, gathered.current)
  }
  const send = (url: string, init: RequestInit) =>
    run(url, asAccount(account, init))
  const answer = (id: number) => {
    setMessage('')
    setReplyTo(id)
    setFocus(textId(id))
  }
  const stopAnswering = () => {
    if (posting) return
    setReplyTo(0)
    setFocus(replyId(replyTo))
  }

  /** Nothing was done; what the other account wrote is kept for it. */
  const accountChanged = async () => {
    setReplyTo(0)
    setMessage(t('errors.account_changed'))
    await load()
    setFocus(HEADING)
  }

  const post = async (text: string): Promise<PostResult> => {
    setMessage('')
    setPosting(true)
    const result = await send(
      `/api/article-comments/${postId}`,
      jsonInit('POST', { text, reply_to: replyTo })
    )
    setPosting(false)
    if (result.ok) {
      keep('')
      const added = result.data.comments.find((c) => c.id === result.data.added)
      setMessage(
        added?.waiting ? t('sentForApproval') : t('published'),
        account
      )
      setFocus(`comment-${result.data.added}`)
      setReplyTo(0)
    } else if (result.code === 'account_changed') {
      await accountChanged()
    } else if (
      result.code === 'comments_closed' ||
      result.code === 'comment_not_found' ||
      result.code === 'name_needed'
    ) {
      // The form gives way to what is now the case; its text is kept.
      if (result.code !== 'name_needed') setMessage(t(`errors.${result.code}`))
      await load()
    }
    return result
  }

  const change = async (comment: ArticleComment, what: CommentChange) => {
    setMessage('')
    setProblem(null)
    const result =
      what === 'delete'
        ? await send(`/api/comments/${comment.id}`, { method: 'DELETE' })
        : await send(
            `/api/comments/${comment.id}/moderation`,
            jsonInit('POST', { action: what })
          )
    if (result.ok) {
      setMessage(t(`done.${what}`), account)
    } else if (result.code === 'account_changed') {
      return accountChanged()
    } else {
      const error = commentErrorKey(result.status, result.code)
      if (error !== 'already_decided' && error !== 'comment_not_found') {
        setProblem({ id: comment.id, error })
        return
      }
      setMessage(t(`errors.${error}`))
      await load()
    }
    setFocus(`comment-${comment.id}`)
  }

  const nameSaved = async () => {
    await load()
    setMessage(t('nameSaved'))
    setFocus(textId(replyTo))
  }

  const form = (label: string) =>
    data?.name_needed ? (
      <NameForm
        key={account}
        account={account}
        onSaved={() => void nameSaved()}
        onAccountChanged={() => void accountChanged()}
      />
    ) : (
      <CommentForm
        key={`${account}-${replyTo}`}
        startText={startText}
        onKeep={keep}
        textId={textId(replyTo)}
        label={label}
        hint={data?.can.moderate ? undefined : t('hint')}
        waitingMax={data?.waiting_max ?? 0}
        posting={posting}
        onPost={post}
        onCancel={replyTo ? stopAnswering : undefined}
      />
    )

  const item = (comment: ArticleComment) => {
    const name = comment.name || t('formerMember')
    if (comment.deleted) return <CommentItem comment={comment} />
    return (
      <CommentItem comment={comment}>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {data?.can.write && !comment.waiting && (
            <button
              id={replyId(comment.id)}
              type="button"
              aria-expanded={replyTo === comment.id}
              aria-label={t('replyTo', { name })}
              disabled={posting}
              onClick={() => answer(comment.id)}
              className="underline"
            >
              {t('reply')}
            </button>
          )}
          <CommentActions
            comment={comment}
            moderator={data?.can.moderate ?? false}
            onChange={(what) => change(comment, what)}
          />
        </div>
        {problem?.id === comment.id && <CommentError error={problem.error} />}
        {replyTo === comment.id && form(t('replyTo', { name }))}
      </CommentItem>
    )
  }

  const count = data?.comments.filter((c) => !c.deleted).length ?? 0
  return (
    <section aria-labelledby={HEADING} className="mt-12">
      <h2
        id={HEADING}
        ref={heading}
        tabIndex={-1}
        className="cdcf-heading text-xl"
      >
        {count > 0 ? t('titleCount', { count: String(count) }) : t('title')}
      </h2>
      <div className="cdcf-divider" />
      <p role="status" className={message ? 'mb-4 font-medium' : undefined}>
        {message}
      </p>
      {failed && (
        <p role="alert">
          {t('loadFailed')}{' '}
          <button
            type="button"
            onClick={() => void load()}
            className="underline"
          >
            {t('tryAgain')}
          </button>
        </p>
      )}
      {!data && !failed && <p className="text-gray-500">{t('loading')}</p>}
      {data && (
        <>
          {data.comments.length === 0 && (
            <p className="text-gray-500">{t('empty')}</p>
          )}
          <ol className="flex flex-col gap-6">
            {threadsOf(data.comments).map(({ first, answers }) => (
              <li key={first.id}>
                {item(first)}
                {answers.length > 0 && (
                  <ol className="mt-4 flex flex-col gap-4 border-l-2 border-gray-200 pl-4">
                    {answers.map((comment) => (
                      <li key={comment.id}>{item(comment)}</li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
          {!data.open && <p className="mt-6">{t('closed')}</p>}
          {data.open && !data.can.write && (
            <button
              type="button"
              onClick={() => void signIn('zitadel')}
              className="cdcf-btn-primary mt-6"
            >
              {t('signIn')}
            </button>
          )}
          {data.can.write && replyTo === 0 && (
            <div className="mt-6">{form(t('write'))}</div>
          )}
        </>
      )}
    </section>
  )
}
