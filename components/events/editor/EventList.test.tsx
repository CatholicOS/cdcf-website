// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { renderDom } from '@/components/testing/renderDom'
import type { MyEvent, MyEventList } from '@/lib/my-events'

vi.mock('@/src/i18n/navigation', () => ({
  Link: ({ href, ...rest }: React.ComponentProps<'a'>) => (
    <a href={href} {...rest} />
  ),
  useRouter: () => ({ push: vi.fn() }),
}))
import { EventList } from './EventList'

const event: MyEvent = {
  id: 5,
  title: 'Hackathon',
  status: 'future',
  lang: 'it',
  modified: '2026-12-24T10:00:00+00:00',
  publish_at: '2027-01-24T10:00:00+00:00',
  link: '',
  substack: false,
  editable: true,
  author_name: 'Ada',
  start: '2027-05-03 18:30:00',
  timezone: 'Europe/Rome',
}
const show = (
  all: boolean,
  over: Partial<Parameters<typeof EventList>[0]> = {}
) => {
  const list: MyEventList = {
    events: [event],
    has_more: true,
    can: { publish: true, upload: true, all },
  }
  const view = renderDom(
    <EventList list={list} page={1} scope="mine" {...over} />
  )
  const { container } = view
  const answer = {
    text: container.textContent ?? '',
    links: [...container.querySelectorAll('a')].map((a) => [
      a.textContent?.trim(),
      a.getAttribute('href'),
    ]),
  }
  view.unmount()
  return answer
}

it('lists events with their date', () => {
  const { text, links } = show(false)
  expect(text).toContain('May 3, 2027')
  expect(text).toContain('Scheduled')
  expect(text).toContain('New event')
  expect(links).toEqual([
    ['Hackathon', '/my-events/5'],
    ['Older →', '/my-events?page=2'],
  ])
})

it('offers everyone’s events only to those who manage them', () => {
  const mine = show(true)
  expect(mine.links.slice(0, 2)).toEqual([
    ['Mine', '/my-events'],
    ["Everyone's", '/my-events?scope=all'],
  ])
  expect(mine.text).not.toContain('Ada')
  const all = show(true, { scope: 'all' })
  expect(all.text).toContain('Ada')
  expect(all.links.at(-1)).toEqual(['Older →', '/my-events?scope=all&page=2'])
})
