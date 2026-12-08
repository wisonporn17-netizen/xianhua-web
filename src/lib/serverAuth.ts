import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { noStoreFetch } from '@/lib/noStoreFetch'

export function serverSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_KEY?.trim()
  if (!url || !key) throw new Error('Server configuration missing')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noStoreFetch } })
}

export async function authenticatedUser(req: Request, db = serverSupabase()) {
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return null
  const { data, error } = await db.auth.getUser(token)
  return error ? null : data?.user || null
}
