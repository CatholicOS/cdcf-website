'use client'

import { createContext, useContext } from 'react'
import { useTranslations } from 'next-intl'

/** What is written: where it is saved and listed, and the texts to show. */
export interface EditorKind {
  api: '/api/my-articles' | '/api/my-events'
  list: '/my-articles' | '/my-events'
  messages: 'ArticleEditor' | 'EventEditor'
  /** The texts of the list and of what is around the editor. */
  pages: 'MyArticles' | 'MyEvents'
}

const ARTICLES: EditorKind = {
  api: '/api/my-articles',
  list: '/my-articles',
  messages: 'ArticleEditor',
  pages: 'MyArticles',
}
const EVENTS: EditorKind = {
  api: '/api/my-events',
  list: '/my-events',
  messages: 'EventEditor',
  pages: 'MyEvents',
}

const Kind = createContext(ARTICLES)

/** The components of components/articles inside are about events. */
export function ForEvents({ children }: { children: React.ReactNode }) {
  return <Kind.Provider value={EVENTS}>{children}</Kind.Provider>
}

/** Articles, unless inside `ForEvents`. */
export function useEditorKind(): EditorKind {
  return useContext(Kind)
}

/** The editor's texts: those for events have every key of those for articles. */
export function useEditorTexts() {
  return useTranslations(useEditorKind().messages as 'ArticleEditor')
}

/** The texts around the editor, likewise. */
export function usePageTexts() {
  return useTranslations(useEditorKind().pages as 'MyArticles')
}
