import { paymentJson } from '@/lib/payments'
import { serverSupabase } from '@/lib/serverAuth'
import { slipConfigured } from '@/lib/easyslip'
export const dynamic = 'force-dynamic'
export async function GET() {
  let available = false
  if (slipConfigured()) {
    try { const { error } = await serverSupabase().from('membership_slip_orders').select('id').limit(1); available = !error } catch {}
  }
  return paymentJson({ available, amount: 59 })
}
