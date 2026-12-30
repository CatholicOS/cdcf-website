// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

import DescriptionField from '@/components/sections/DescriptionField'

afterEach(() => {
  document.body.innerHTML = ''
})

it('ties the notice to the field', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  await act(async () =>
    createRoot(el).render(
      <DescriptionField id="d" name="description" notice="Read this" />
    )
  )
  const id = el.querySelector('textarea')?.getAttribute('aria-describedby')
  expect(document.getElementById(id ?? '')?.textContent).toBe('Read this')
})
