import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Link from '@tiptap/extension-link'

/** Everything here must survive WordPress's `wp_kses_post`. */
export function articleEditorExtensions() {
  return [
    // The title is the page's h1.
    StarterKit.configure({ link: false, heading: { levels: [2, 3, 4] } }),
    Link.configure({
      openOnClick: false,
      autolink: false,
      HTMLAttributes: { rel: 'noopener noreferrer' },
    }),
    // A pasted image without an address of its own is dropped: use upload.
    Image.configure({ allowBase64: false }),
  ]
}
