import type { ReactNode } from 'react'
import type { EventForm } from '@/components/events/editor/useEventForm'
import type { EventOptions, EventProblem } from '@/lib/my-events'

/** What each section of the form is given. */
export interface SectionProps {
  id: string
  form: EventForm
  options: EventOptions
  /** What is wrong with a field, as a text for the author. */
  problem: (name: EventProblem) => string | undefined
}

/** Fields of an event that belong together, two beside each other. */
export function Section({
  legend,
  children,
}: {
  legend: string
  children: ReactNode
}) {
  return (
    <fieldset className="min-w-0 rounded-md border border-gray-200 px-4 pb-4 pt-2">
      <legend className="px-1 font-semibold text-gray-900">{legend}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}
