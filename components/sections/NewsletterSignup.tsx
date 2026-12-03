import { SUBSTACK_URL } from '@/lib/substack'

interface NewsletterSignupProps {
  heading: string
  body: string
  button: string
}

/**
 * An invitation to subscribe to the Foundation's newsletter on Substack. A
 * plain link, not Substack's embedded form, so the blog loads nothing from
 * Substack until a reader chooses to go there.
 */
export default function NewsletterSignup({
  heading,
  body,
  button,
}: NewsletterSignupProps) {
  return (
    <section className="pb-16 sm:pb-20">
      <div className="cdcf-section">
        <div className="mx-auto max-w-2xl rounded-lg bg-cdcf-navy/5 px-6 py-8 text-center">
          <h2 className="cdcf-heading text-2xl">{heading}</h2>
          <p className="mt-3 text-gray-700">{body}</p>
          <a
            href={`${SUBSTACK_URL}/subscribe`}
            className="cdcf-btn-primary mt-6 inline-block"
          >
            {button}
          </a>
        </div>
      </div>
    </section>
  )
}
