import { createMembershipPayment } from '@/lib/payments'
export const runtime = 'nodejs'
export async function POST(req: Request) { return createMembershipPayment(req, 'truemoney') }
