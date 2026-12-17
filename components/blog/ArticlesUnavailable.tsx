/**
 * Says that the articles could not all be loaded, so that a list missing
 * them is not taken for the whole blog.
 */
export default function ArticlesUnavailable({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="mx-auto mt-8 max-w-xl rounded-lg border border-cdcf-gold/40 bg-cdcf-gold/10 px-4 py-3 text-center text-sm text-cdcf-navy"
    >
      {message}
    </p>
  )
}
