// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SHOW_TAB_EVENT,
  WorkspaceTabs,
  type WorkspaceTab,
} from './WorkspaceTabs'
import { click, renderDom } from '@/components/testing/renderDom'

const tabs: WorkspaceTab[] = [
  {
    key: 'discussion',
    label: 'General discussion',
    count: 2,
    panel: <p data-panel="discussion" />,
  },
  {
    key: 'questions',
    label: 'Questions',
    count: 1,
    panel: <p id="entry-22" />,
  },
  {
    key: 'reviews',
    label: 'Reviews',
    count: 0,
    panel: <p data-panel="reviews" />,
  },
]

let unmount = () => {}
afterEach(() => unmount())

function setup() {
  const r = renderDom(<WorkspaceTabs tabs={tabs} />)
  unmount = r.unmount
  const tab = (name: string) =>
    [...r.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (b) => b.textContent?.startsWith(name)
    ) as HTMLButtonElement
  const panelOf = (t: HTMLButtonElement) =>
    document.getElementById(
      t.getAttribute('aria-controls') ?? ''
    ) as HTMLElement
  return { ...r, tab, panelOf }
}

describe('WorkspaceTabs', () => {
  it('shows the first tab by default and keeps the others rendered', () => {
    const { tab, panelOf } = setup()
    expect(tab('General discussion').getAttribute('aria-selected')).toBe('true')
    expect(panelOf(tab('General discussion')).hidden).toBe(false)
    expect(panelOf(tab('Questions')).hidden).toBe(true)
    expect(document.getElementById('entry-22')).not.toBeNull()
    expect(tab('Questions').textContent).toContain('1')
  })

  it('switches on click and with the arrow, Home and End keys', () => {
    const { tab, panelOf } = setup()
    click(tab('Reviews'))
    expect(panelOf(tab('Reviews')).hidden).toBe(false)
    expect(panelOf(tab('General discussion')).hidden).toBe(true)

    const key = (el: HTMLElement, k: string) =>
      act(() => {
        el.dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true })
        )
      })
    key(tab('Reviews'), 'ArrowRight') // wraps to the first
    expect(tab('General discussion').getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(tab('General discussion'))
    key(tab('General discussion'), 'End')
    expect(tab('Reviews').getAttribute('aria-selected')).toBe('true')
    key(tab('Reviews'), 'ArrowLeft')
    expect(tab('Questions').getAttribute('aria-selected')).toBe('true')
    key(tab('Questions'), 'Home')
    expect(tab('General discussion').getAttribute('aria-selected')).toBe('true')
    expect(tab('Questions').tabIndex).toBe(-1)
  })

  it('opens the tab whose panel SHOW_TAB_EVENT names', () => {
    const { tab, panelOf } = setup()
    const panel = panelOf(tab('Questions'))
    act(() => {
      window.dispatchEvent(
        new CustomEvent(SHOW_TAB_EVENT, { detail: panel.id })
      )
    })
    expect(panel.hidden).toBe(false)
  })
})
