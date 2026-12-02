'use client'

import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import clsx from 'clsx'

/**
 * Fired on window, with a tab panel's element id as detail, to open that
 * tab: TargetHighlight sends it when a link targets an entry in a tab that
 * is not showing.
 */
export const SHOW_TAB_EVENT = 'cdcf:show-tab'

export type WorkspaceTab = {
  key: string
  label: string
  count: number
  panel: ReactNode
}

/**
 * The workspace's discussion, questions and reviews as tabs (WAI-ARIA tabs
 * pattern, automatic activation). The first tab shows by default. Every
 * panel stays rendered, only hidden, so entry anchors always resolve and a
 * half-written post survives switching tabs.
 */
export function WorkspaceTabs({ tabs }: { tabs: WorkspaceTab[] }) {
  const base = useId()
  const [active, setActive] = useState(tabs[0]?.key)
  const tabRefs = useRef(new Map<string, HTMLButtonElement>())
  const tabId = (key: string) => `${base}-tab-${key}`
  const panelId = (key: string) => `${base}-panel-${key}`

  useEffect(() => {
    const onShow = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      const tab = tabs.find((t) => `${base}-panel-${t.key}` === id)
      if (tab) setActive(tab.key)
    }
    window.addEventListener(SHOW_TAB_EVENT, onShow)
    return () => window.removeEventListener(SHOW_TAB_EVENT, onShow)
  }, [tabs, base])

  const select = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length]
    setActive(tab.key)
    tabRefs.current.get(tab.key)?.focus()
  }

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: tabs.length - 1,
    }
    if (!(event.key in moves)) return
    event.preventDefault()
    select(moves[event.key])
  }

  return (
    <div>
      <div
        role="tablist"
        className="flex flex-wrap gap-1 border-b border-gray-200"
      >
        {tabs.map((tab, index) => {
          const selected = tab.key === active
          return (
            <button
              key={tab.key}
              ref={(el) => {
                if (el) tabRefs.current.set(tab.key, el)
                else tabRefs.current.delete(tab.key)
              }}
              type="button"
              role="tab"
              id={tabId(tab.key)}
              aria-selected={selected}
              aria-controls={panelId(tab.key)}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.key)}
              onKeyDown={(e) => onKeyDown(e, index)}
              className={clsx(
                '-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors',
                selected
                  ? 'border-cdcf-navy text-cdcf-navy'
                  : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900'
              )}
            >
              {tab.label}
              <span
                className={clsx(
                  'rounded-full px-2 py-0.5 text-xs',
                  selected
                    ? 'bg-cdcf-navy text-white'
                    : 'bg-gray-100 text-gray-600'
                )}
              >
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={panelId(tab.key)}
          aria-labelledby={tabId(tab.key)}
          hidden={tab.key !== active}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the WAI-ARIA tabs pattern makes a panel focusable when it may hold no focusable content.
          tabIndex={0}
          className="space-y-4 pt-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-cdcf-navy"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  )
}
