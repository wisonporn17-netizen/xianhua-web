import { paymentJson } from '@/lib/payments'
import { serverSupabase } from '@/lib/serverAuth'
import { checkSlipConnection } from '@/lib/easyslip'
export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'
export const revalidate = 0
export const runtime = 'nodejs'
export const maxDuration = 30
export async function GET() {
  let available = false
  const status = await checkSlipConnection()
  if (status === 'ready') {
    try { const { error } = await serverSupabase().from('membership_slip_orders').select('id').limit(1); available = !error } catch {}
  }
  return paymentJson({ available, amount: 79, status: status === 'ready' && !available ? 'database_unavailable' : status })
}
