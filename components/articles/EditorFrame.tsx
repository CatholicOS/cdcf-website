import type { ReactNode } from 'react'
import { ArticleActions } from '@/components/articles/ArticleActions'
import {
  ArticleStatusLine,
  SaveOutcome,
} from '@/components/articles/ArticleStatusLine'
import { Retranslate } from '@/components/articles/fields'
import { FoundChanges } from '@/components/articles/FoundChanges'
import { PublishPanel } from '@/components/articles/PublishPanel'
import type { EditorSession } from '@/components/articles/useEditorSession'

/** What is around the fields: status, unsaved changes, publishing, buttons. */
export function EditorFrame({
  session,
  retranslate,
  onRetranslate,
  ready = () => true,
  confirmed = () => true,
  problems,
  previewNeeds,
  publishNote,
  children,
}: {
  session: EditorSession
  retranslate: boolean
  onRetranslate: (checked: boolean) => void
  /** Whether the fields allow it; otherwise it shows what is wrong. */
  ready?: (toBePublic: boolean) => boolean
  /** Asked last, right before it is saved: whether the author means it. */
  confirmed?: () => boolean
  /** Shown beside the buttons while something is wrong. */
  problems?: string
  /** What is missing for a preview. */
  previewNeeds?: string
  /** A reminder before publishing. */
  publishNote?: string
  children: ReactNode
}) {
  const { article, unsaved, open, setOpen, save, saving } = session
  const waiting = article.status === 'future' || article.status === 'pending'
  const maySave = (toBePublic: boolean) => ready(toBePublic) && confirmed()
  return (
    // Nothing can be written that the deletion under way would take with it.
    <div className="space-y-6" inert={session.removing}>
      {unsaved.found && (
        <FoundChanges
          found={unsaved.found}
          busy={saving}
          onUse={() => {
            unsaved.use()
            session.clear()
          }}
          onDiscard={unsaved.discard}
        />
      )}
      <ArticleStatusLine article={article} />

      {children}

      {article.status === 'publish' && (
        <Retranslate checked={retranslate} onChange={onRetranslate} />
      )}

      {open === 'publish' && (
        <PublishPanel
          canPublish={article.can.publish}
          scheduledAt={article.publish_at}
          translate={waiting ? article.translate : true}
          note={publishNote}
          busy={saving}
          onConfirm={(choice) => {
            if (maySave(true)) void save(choice)
          }}
          onCancel={() => {
            setOpen(null)
            session.publishButton.current?.focus()
          }}
        />
      )}

      <SaveOutcome
        status={session.status}
        isDraft={article.status === 'draft'}
        kept={unsaved.dirty && unsaved.kept}
      />

      {problems && (
        <p role="alert" className="text-sm text-red-700">
          {problems}
        </p>
      )}

      <ArticleActions
        article={article}
        changed={unsaved.dirty || retranslate}
        saving={saving}
        publishing={open === 'publish'}
        publishRef={session.publishButton}
        previewNeeds={previewNeeds}
        onKeep={() => {
          if (maySave(article.status !== 'draft')) {
            void session.keep(retranslate)
          }
        }}
        onPreview={() => {
          if (!unsaved.dirty || maySave(article.status !== 'draft')) {
            void session.preview()
          }
        }}
        onWithdraw={() => {
          if (maySave(false)) {
            void save({ action: 'draft', publish_at: '', translate: false })
          }
        }}
        onPublish={() => {
          if (open === 'publish') setOpen(null)
          else if (ready(true)) setOpen('publish')
        }}
        onDelete={session.remove}
      />
    </div>
  )
}
