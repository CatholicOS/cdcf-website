// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TargetHighlight } from './TargetHighlight'
import { renderDom } from '@/components/testing/renderDom'
import { REVIEW_TARGET_EVENT } from '@/lib/review-inbox'

let unmount = () => {}
let entry: HTMLElement
beforeEach(() => {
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
})
