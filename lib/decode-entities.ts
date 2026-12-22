const NAMED: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
}

/**
 * The character for a numeric entity, or U+FFFD (the replacement character)
 * when the number is not a Unicode scalar value: zero, a surrogate, or above
 * U+10FFFF, any of which `String.fromCodePoint` would reject or mangle.
 */
function fromCodePoint(codePoint: number): string {
  const valid =
    Number.isSafeInteger(codePoint) &&
    codePoint > 0 &&
    codePoint <= 0x10ffff &&
    (codePoint < 0xd800 || codePoint > 0xdfff)
  return valid ? String.fromCodePoint(codePoint) : '�'
}

/**
 * Decode numeric (`&#8217;`, `&#x2014;`) and the common named HTML entities
 * into plain text. Unknown named entities are left as written; numeric ones
 * that name no character become U+FFFD.
 */
export function decodeEntities(text: string): string {
  // One pass: each entity is replaced once and its output is never decoded
  // again, so `&#x26;lt;` is the text `&lt;`, not `<`.
  return text.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi,
    (m, hex, dec, name) =>
      hex !== undefined
        ? fromCodePoint(parseInt(hex, 16))
        : dec !== undefined
          ? fromCodePoint(parseInt(dec, 10))
          : (NAMED[`&${name.toLowerCase()};`] ?? m)
  )
}
