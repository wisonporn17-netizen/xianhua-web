import { authenticatedUser, serverSupabase } from '@/lib/serverAuth'
import { hasActiveMembership } from '@/lib/membership'
import { paymentJson } from '@/lib/payments'
export const runtime = 'nodejs'
export async function POST(req: Request) {
  try {
    const db = serverSupabase()
    const user = await authenticatedUser(req, db)
    if (!user) return paymentJson({ error: 'login' }, 401)
    const { data, error } = await db.from('profiles').select('is_premium,premium_until').eq('id', user.id).single()
    if (error) return paymentJson({ error: 'profile_unavailable' }, 503)
    return paymentJson({ active: hasActiveMembership(data), expired: !!data?.is_premium && !hasActiveMembership(data), expiresAt: data?.premium_until || null })
  } catch { return paymentJson({ error: 'membership_unavailable' }, 503) }
}
