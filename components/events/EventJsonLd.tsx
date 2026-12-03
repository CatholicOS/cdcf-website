/**
 * Structured data in a `<script type="application/ld+json">`. Every `<` is
 * written as `<`, so a value such as `</script>` cannot close the tag,
 * while `JSON.parse` still reads the original string.
 */
export default function EventJsonLd({
  data,
}: {
  data: Record<string, unknown>
}) {
  const json = JSON.stringify(data).replace(/</g, '\\u003c')
  return (
    <script
      type="application/ld+json"
      // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON built by buildEventJsonLd with every `<` escaped, so it cannot break out of the script element.
      dangerouslySetInnerHTML={{ __html: json }}
    />
  )
}
