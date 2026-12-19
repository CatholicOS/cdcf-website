// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { LocalTime } from './LocalTime'
import { renderDom } from '@/components/testing/renderDom'

describe('LocalTime', () => {
  it('renders a <time> with the ISO instant and formatted text', () => {
    const c = renderDom(
      <LocalTime seconds={1_800_000_000} locale="en" />
    ).container
    const time = c.querySelector('time')
    expect(time?.getAttribute('datetime')).toBe(
      new Date(1_800_000_000 * 1000).toISOString()
    )
    expect(time?.textContent).toMatch(/2027/)
  })
})
