import { authenticatedUser, serverSupabase } from '@/lib/serverAuth'
import { paymentJson } from '@/lib/payments'
import { hasActiveMembership } from '@/lib/membership'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const revalidate = 0
export const runtime = 'nodejs'

export async function GET(req: Request) {
  try {
    const db = serverSupabase()
    const admin = await authenticatedUser(req, db)
    if (!admin) return paymentJson({ error: 'login' }, 401)
    if (admin.email?.toLowerCase() !== 'wisonporn2517@gmail.com') return paymentJson({ error: 'forbidden' }, 403)
    const requested = Number(new URL(req.url).searchParams.get('page') || 1)
    if (!Number.isInteger(requested) || requested < 1 || requested > 10000) return paymentJson({ error: 'invalid_page' }, 400)
    const perPage = 50
    const { data: accounts, error: accountsError } = await db.auth.admin.listUsers({ page: requested, perPage })
    if (accountsError) throw accountsError
    const ids = accounts.users.map(user => user.id)
    const { data: profiles, error: profilesError } = ids.length
      ? await db.from('profiles').select('id,is_premium,premium_until').in('id', ids)
      : { data: [], error: null }
    if (profilesError) throw profilesError
    const { data: orders, error: ordersError } = await db.from('membership_slip_orders')
      .select('id,user_id,status,amount,created_at,attempts,granted_until').order('created_at', { ascending: false }).limit(50)
    if (ordersError) throw ordersError
    const orderUsers = Array.from(new Set((orders || []).map(order => order.user_id)))
    const { data: orderProfiles, error: orderProfilesError } = orderUsers.length
      ? await db.from('profiles').select('id,email').in('id', orderUsers)
      : { data: [], error: null }
    if (orderProfilesError) throw orderProfilesError
    const now = Date.now()
    return paymentJson({
      page: requested, perPage, total: 'total' in accounts ? accounts.total : null,
      hasNext: accounts.users.length === perPage,
      checkedAt: new Date(now).toISOString(),
      users: accounts.users.map(user => {
        const profile = profiles?.find(row => row.id === user.id)
        return { id: user.id, email: user.email || '', createdAt: user.created_at,
          lastSignInAt: user.last_sign_in_at || null, hasProfile: !!profile,
          premiumActive: hasActiveMembership(profile || null, now), premiumUntil: profile?.premium_until || null }
      }),
      orders: (orders || []).map(order => ({ id: order.id,
        email: orderProfiles?.find(profile => profile.id === order.user_id)?.email
          || accounts.users.find(user => user.id === order.user_id)?.email || 'ไม่พบอีเมลในโปรไฟล์',
        status: order.status, amount: order.amount / 100, createdAt: order.created_at,
        attempts: order.attempts, grantedUntil: order.granted_until })),
    })
  } catch { return paymentJson({ error: 'users_unavailable' }, 503) }
}
