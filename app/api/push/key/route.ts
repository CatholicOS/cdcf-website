import { NextResponse } from 'next/server'
import { fetchPushKey } from '@/lib/review-api'
import { reviewErrorResponse } from '@/lib/review-route'

export async function GET() {
  try {
    return NextResponse.json(await fetchPushKey(), {
      headers: { 'Cache-Control': 'public, max-age=3600' },
    })
  } catch (err) {
    return reviewErrorResponse(err)
  }
}
