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
 * stripped, then entities such as `&#8217;` decoded.
 */
export function htmlToPlainText(html: string): string {
  return decodeEntities(striptags(html)).trim()
}
