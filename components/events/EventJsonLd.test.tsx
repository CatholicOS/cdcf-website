// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import EventJsonLd from './EventJsonLd'
import { renderDom } from '@/components/testing/renderDom'

let unmount = () => {}
afterEach(() => unmount())

describe('EventJsonLd', () => {
  it('escapes a closing script tag in the json-ld', () => {
    const name = 'a</script><script>x'
    const r = renderDom(<EventJsonLd data={{ '@type': 'Event', name }} />)
    unmount = r.unmount
    const script = r.container.querySelector(
      'script[type="application/ld+json"]'
    )
    expect(script).toBeTruthy()
    const text = script?.textContent ?? ''
    expect(text).not.toContain('</script')
    expect(JSON.parse(text).name).toBe(name)
  })
})
