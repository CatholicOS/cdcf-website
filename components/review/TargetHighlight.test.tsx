// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const refresh = vi.fn()
vi.mock('@/src/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }))

import { TargetHighlight } from './TargetHighlight'
import { WorkspaceTabs } from './WorkspaceTabs'
import { renderDom } from '@/components/testing/renderDom'
import { REVIEW_TARGET_EVENT } from '@/lib/review-inbox'

let unmount = () => {}
let entry: HTMLElement
beforeEach(() => {
  refresh.mockReset()
  vi.useFakeTimers()
  entry = document.createElement('li')
  entry.id = 'entry-22'
  entry.scrollIntoView = vi.fn()
  document.body.append(entry)
  window.matchMedia = vi.fn().mockReturnValue({ matches: false })
})
afterEach(() => {
  unmount()
  entry.remove()
  window.location.hash = ''
  vi.useRealTimers()
})

const highlighted = () => entry.hasAttribute('data-target-highlight')

describe('TargetHighlight', () => {
  it('scrolls to the hash target on load and flashes it once the scroll ends', () => {
    window.location.hash = '#entry-22'
    unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    expect(entry.scrollIntoView).toHaveBeenCalledWith({
      block: 'start',
      behavior: 'smooth',
    })
    expect(highlighted()).toBe(false)
    act(() => {
      window.dispatchEvent(new Event('scrollend'))
    })
    expect(highlighted()).toBe(true)
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(highlighted()).toBe(false)
  })

  it('flashes without a scrollend when the target is already in view', () => {
    window.location.hash = '#entry-22'
    unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(highlighted()).toBe(true)
  })

  it('follows a bell notification for this workspace, not for another', () => {
    unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    const open = (projectId: number) =>
      act(() => {
        window.dispatchEvent(
          new CustomEvent(REVIEW_TARGET_EVENT, {
            detail: { projectId, hash: '#entry-22' },
          })
        )
        vi.advanceTimersByTime(1000)
      })
    open(41)
    expect(entry.scrollIntoView).not.toHaveBeenCalled()
    open(40)
    expect(entry.scrollIntoView).toHaveBeenCalled()
    expect(highlighted()).toBe(true)
  })

  it('ignores a hash that names nothing on the page', () => {
    window.location.hash = '#entry-99'
    unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(entry.scrollIntoView).not.toHaveBeenCalled()
  })

  it('ignores a malformed hash instead of throwing', () => {
    window.location.hash = '#%E0'
    expect(() => {
      unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    }).not.toThrow()
    expect(entry.scrollIntoView).not.toHaveBeenCalled()
  })

  it('refreshes for a bell notification whose entry is not rendered yet', async () => {
    unmount = renderDom(<TargetHighlight projectId={40} />).unmount
    act(() => {
      window.dispatchEvent(
        new CustomEvent(REVIEW_TARGET_EVENT, {
          detail: { projectId: 40, hash: '#entry-30' },
        })
      )
    })
    expect(refresh).toHaveBeenCalledTimes(1)

    // The refreshed workspace renders the new answer.
    const answer = document.createElement('div')
    answer.id = 'entry-30'
    answer.scrollIntoView = vi.fn()
    await act(async () => {
      document.body.append(answer)
      await Promise.resolve()
    })
    expect(answer.scrollIntoView).toHaveBeenCalled()
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(answer.hasAttribute('data-target-highlight')).toBe(true)
    answer.remove()
  })

  it('opens the tab holding the target before scrolling to it', async () => {
    entry.remove()
    window.location.hash = '#entry-22'
    const answer = (
      <p
        id="entry-22"
        ref={(el) => {
          if (el) el.scrollIntoView = vi.fn()
        }}
      />
    )
    const r = renderDom(
      <>
        <WorkspaceTabs
          tabs={[
            {
              key: 'discussion',
              label: 'D',
              count: 0,
              panel: <p data-panel="discussion" />,
            },
            { key: 'questions', label: 'Q', count: 1, panel: answer },
          ]}
        />
        <TargetHighlight projectId={40} />
      </>
    )
    unmount = r.unmount
    // The panel's hidden attribute changes; the observer then scrolls.
    await act(async () => {
      await Promise.resolve()
    })
    const target = document.getElementById('entry-22') as HTMLElement
    const panel = target.closest('[role="tabpanel"]') as HTMLElement
    expect(panel.hidden).toBe(false)
    expect(target.scrollIntoView).toHaveBeenCalled()
    document.body.append(entry)
  })
})
