// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { SubmissionCard } from './SubmissionCard'
import { renderDom } from '@/components/testing/renderDom'
import type { ReviewKind, ReviewProject } from '@/lib/review-types'

let unmount = () => {}
afterEach(() => unmount())

function project(kind: ReviewKind): ReviewProject {
  return {
    id: 7,
    title: 'Foo',
    content: 'Body',
    post_type: 'community_project',
    post_status: 'pending',
    stage: 'in_review',
    kind,
    language: 'en',
    submitted_at: '2026-03-04 10:00:00',
    fields: { url: '', category: '', repo_urls: [], tags: [] },
    submitter: { name: 'Ann', email: null },
  } as unknown as ReviewProject
}

function text(kind: ReviewKind) {
  const r = renderDom(<SubmissionCard project={project(kind)} />)
  unmount = r.unmount
  return r.container.textContent ?? ''
}

describe('SubmissionCard date line', () => {
  it('says Referred for a referral', () => {
    const t = text('referral')
    expect(t).toContain('Referred March 4, 2026')
    expect(t).not.toContain('Submitted')
  })

  it('shows the translation into the reader’s language, and the original', () => {
    const r = renderDom(
      <SubmissionCard
        project={{
          ...project('submission'),
          title: 'Progetto',
          content: 'Testo',
          language: 'it',
          translations: { en: { title: 'Project', content: 'Text' } },
        }}
      />
    )
    unmount = r.unmount
    expect(r.container.querySelector('h1')?.textContent).toBe('Project')
    const details = r.container.querySelector('details')
    expect(details?.querySelector('summary')?.textContent).toBe(
      'Translated automatically from Italian. Show the original'
    )
    expect(details?.querySelector('[lang=it]')?.textContent).toBe(
      'ProgettoTesto'
    )
  })

  it('shows the original alone when there is no translation to show', () => {
    const r = renderDom(
      <SubmissionCard
        project={{ ...project('submission'), language: 'it', translations: {} }}
      />
    )
    unmount = r.unmount
    expect(r.container.querySelector('h1')?.textContent).toBe('Foo')
    expect(r.container.querySelector('details')).toBeNull()
  })

  it('says Submitted for a submission', () => {
    expect(text('submission')).toContain('Submitted March 4, 2026')
  })
})
