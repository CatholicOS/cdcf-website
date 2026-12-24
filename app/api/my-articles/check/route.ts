import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { fetchMyArticles } from '@/lib/my-articles-api'

/**
 * Whether the account menu offers "My articles". Decoration only: every
 * failure, a refusal included, answers `{ writer: false }`.
 */
export async function GET() {
  const session = await auth()
  if (!session?.user) return NextResponse.json({ writer: false })
  try {
    await fetchMyArticles(session)
    return NextResponse.json({ writer: true })
  } catch {
    return NextResponse.json({ writer: false })
  }
}
