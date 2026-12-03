import striptags from 'striptags'
import { decodeEntities } from './decode-entities'

/**
 * Strips HTML tags from a string using the striptags parser.
 */
export function stripHtml(html: string): string {
  return striptags(html).trim()
}

/**
 * HTML to plain text for descriptions (meta tags, structured data): tags
 * stripped, entities such as `&#8217;` decoded, then tags stripped again so
 * encoded markup (`&lt;script&gt;`) does not come back as literal tags.
 */
export function htmlToPlainText(html: string): string {
  return striptags(decodeEntities(striptags(html))).trim()
}
