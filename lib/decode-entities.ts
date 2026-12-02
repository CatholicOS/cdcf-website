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
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => fromCodePoint(parseInt(d, 10)))
    .replace(/&[a-z]+;/gi, (m) => NAMED[m.toLowerCase()] ?? m)
}
