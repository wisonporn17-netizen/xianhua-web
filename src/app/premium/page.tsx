'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Header from '@/components/Header'
import { supabase } from '@/lib/supabase'
import { MEMBERSHIP_PLAN, MEMBERSHIP_PRICE_BAHT } from '@/lib/membership'
import { PromptPayIcon, VisaIcon, MastercardIcon, TrueMoneyIcon } from '@/components/PaymentIcons'

declare global { interface Window { OmiseCard: any } }
const PENDING_KEY = 'xh_pending_membership_charge'
const messages: Record<string, string> = {
  login: 'กรุณาเข้าสู่ระบบก่อนชำระเงิน',
  membership_not_configured: 'ระบบสมัครสมาชิกยังไม่พร้อม กรุณาลองใหม่ภายหลัง',
  payment_not_live: 'ระบบชำระเงินจริงยังไม่เปิดให้บริการ กรุณาติดต่อผู้ดูแล',
  payment_failed: 'สร้างรายการชำระเงินไม่สำเร็จ กรุณาลองใหม่',
  verification_failed: 'ยังตรวจสอบการชำระเงินไม่ได้ กรุณาลองตรวจสอบอีกครั้ง',
}
export default function PremiumPage() {
  const router = useRouter()
  const [method, setMethod] = useState<'promptpay' | 'card' | 'truemoney'>('promptpay')
  const [phone, setPhone] = useState('')
  const [publicKey, setPublicKey] = useState('')
  const [paymentsAvailable, setPaymentsAvailable] = useState<boolean | null>(null)
  const [sdkReady, setSdkReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [chargeId, setChargeId] = useState('')
  const [qr, setQr] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const checking = useRef(false)

  useEffect(() => {
    const script = document.createElement('script')
    script.src = 'https://cdn.omise.co/omise.js'
    script.async = true
    script.onload = () => setSdkReady(true)
    script.onerror = () => setError('โหลดระบบชำระด้วยบัตรไม่ได้ กรุณาเลือก PromptPay')
    document.body.appendChild(script)
    fetch('/api/payment/config').then(r => r.json()).then(d => {
      setPublicKey(d.publicKey || '')
      setPaymentsAvailable(d.available === true)
    }).catch(() => setPaymentsAvailable(false))
    if (new URLSearchParams(window.location.search).has('payment_return')) {
      setChargeId(sessionStorage.getItem(PENDING_KEY) || '')
    }
    return () => { script.remove() }
  }, [])

  const request = useCallback(async (path: string, body?: object) => {
    const { data } = await supabase.auth.getSession()
    if (!data.session) { router.push('/auth'); throw new Error('login') }
    const res = await fetch(path, {
      method: body ? 'POST' : 'GET', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` },
      body: body ? JSON.stringify(body) : undefined,
    })
    const result = await res.json()
    if (!res.ok) throw new Error(result.error || 'payment_failed')
    return result
  }, [router])

  const checkCharge = useCallback(async () => {
    if (!chargeId || checking.current) return
    checking.current = true
    try {
      const result = await request(`/api/payment/status?chargeId=${encodeURIComponent(chargeId)}`)
      if (result.success && result.expiresAt) {
        setExpiresAt(result.expiresAt)
        sessionStorage.removeItem(PENDING_KEY)
        setError('')
      } else if (['failed', 'expired', 'reversed'].includes(result.status)) {
        sessionStorage.removeItem(PENDING_KEY)
        setChargeId(''); setQr('')
        setError('รายการนี้ชำระไม่สำเร็จหรือหมดอายุ กรุณาสร้างรายการใหม่')
      }
    } catch (e: any) { setError(messages[e.message] || 'ตรวจสอบรายการไม่ได้ กรุณาลองใหม่') }
    finally { checking.current = false }
  }, [chargeId, request])

  useEffect(() => {
    if (!chargeId || expiresAt) return
    checkCharge()
    let attempts = 0
    const interval = setInterval(() => {
      if (++attempts > 225) { clearInterval(interval); setError('ยังไม่ได้รับการยืนยัน กรุณากดตรวจสอบอีกครั้ง'); return }
      checkCharge()
    }, 4000)
    return () => clearInterval(interval)
  }, [chargeId, expiresAt, checkCharge])

  const createPayment = async (token?: string) => {
    setBusy(true); setError('')
    try {
      const path = method === 'card' ? 'create' : method
      const result = await request(`/api/payment/${path}`, { plan: MEMBERSHIP_PLAN, ...(token ? { token } : {}), ...(method === 'truemoney' ? { phone: phone.replace(/\D/g, '') } : {}) })
      if (!result.chargeId) throw new Error('payment_failed')
      sessionStorage.setItem(PENDING_KEY, result.chargeId)
      setChargeId(result.chargeId); setQr(result.qrCode || '')
      if (result.success && result.expiresAt) {
        setExpiresAt(result.expiresAt); sessionStorage.removeItem(PENDING_KEY)
      } else if (result.authorizeUri) {
        const destination = new URL(result.authorizeUri)
        if (destination.protocol !== 'https:') throw new Error('payment_failed')
        window.location.assign(destination.href)
      }
    } catch (e: any) { setError(messages[e.message] || 'ชำระเงินไม่สำเร็จ กรุณาลองใหม่') }
    finally { setBusy(false) }
  }

  const startPayment = async () => {
    setError('')
    const { data } = await supabase.auth.getSession()
    if (!data.session) { router.push('/auth'); return }
    if (method === 'truemoney' && !/^0\d{9}$/.test(phone.replace(/\D/g, ''))) { setError('กรุณาใส่เบอร์ TrueMoney 10 หลัก'); return }
    if (method !== 'card') { await createPayment(); return }
    if (!sdkReady || !publicKey || !window.OmiseCard) { setError('ระบบบัตรยังไม่พร้อม กรุณาเลือก PromptPay'); return }
    window.OmiseCard.configure({ publicKey })
    window.OmiseCard.open({ frameLabel: 'เซียนหัว Xianhua', submitLabel: 'ชำระ 59 บาท', currency: 'THB', amount: 5900,
      onCreateTokenSuccess: (token: string) => { createPayment(token) },
    })
  }

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <Header />
      <main className="max-w-xl mx-auto px-4 py-12">
        <h1 className="text-3xl font-bold text-center mb-2">สมาชิกเซียนหัว</h1>
        <p className="text-gray-400 text-center mb-8">ดูเต็มตอน เลือกความชัดได้ตามวิดีโอและอุปกรณ์</p>
        {error && <p role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 mb-5 text-sm text-red-200">{error}</p>}
        {expiresAt ? (
          <section className="rounded-2xl border border-green-500/30 bg-green-500/10 p-8 text-center">
            <h2 className="text-2xl font-bold mb-3">เปิดสมาชิกเรียบร้อยแล้ว</h2>
            <p className="text-gray-300 mb-6">ใช้งานได้ถึง {new Date(expiresAt).toLocaleString('th-TH')}</p>
            <button onClick={() => router.push('/series')} className="px-6 py-3 rounded-full bg-purple-600 font-semibold">ไปดูซีรีส์</button>
          </section>
        ) : chargeId ? (
          <section className="rounded-2xl border border-white/10 p-6 text-center">
            <h2 className="text-xl font-bold mb-2">ชำระค่าสมาชิก 59 บาท</h2>
            {qr && <img src={qr} alt="QR PromptPay สำหรับชำระ 59 บาท" className="w-64 h-64 mx-auto my-5 bg-white rounded-xl p-2" />}
            <p className="text-gray-300 my-5" role="status">กำลังรอการยืนยันจากระบบชำระเงิน สมาชิกจะเปิดหลังตรวจสอบยอดสำเร็จ</p>
            <button onClick={checkCharge} className="px-5 py-3 rounded-full bg-purple-600">ตรวจสอบการชำระเงินอีกครั้ง</button>
            <p className="text-xs text-gray-500 mt-4">ยังไม่ต้องชำระซ้ำ หากตัดเงินแล้วให้รอการยืนยัน</p>
          </section>
        ) : (
          <section className="rounded-2xl border border-purple-500/50 bg-purple-500/5 p-6">
            <h2 className="text-xl font-semibold">สมาชิกดูวิดีโอเต็มตอน</h2>
            <p className="text-5xl font-bold my-5">{MEMBERSHIP_PRICE_BAHT}<span className="text-base text-gray-400 font-normal"> บาท / 1 เดือน</span></p>
            <ul className="space-y-2 text-gray-300 text-sm mb-5">
              <li>✓ ดูวิดีโอเต็มตอนได้ทุกเรื่อง</li>
              <li>✓ เลือกความชัดสูงสุดตามต้นฉบับ รวม 4K เมื่อรองรับ</li>
              <li>✓ ต่ออายุล่วงหน้าได้ โดยเพิ่มจากวันหมดอายุเดิม</li>
            </ul>
            <p className="text-sm text-gray-400 mb-6">ไม่เป็นสมาชิก ดูตัวอย่างฟรีได้ 4 นาที ความชัดสูงสุด 480p</p>
            <p className="text-xs text-gray-400 mb-5">ชำระครั้งละ 1 เดือน ไม่มีการตัดเงินต่ออายุอัตโนมัติ</p>
            <div className="grid grid-cols-3 gap-2 mb-4" aria-label="วิธีชำระเงิน">
              <button aria-pressed={method === 'promptpay'} onClick={() => setMethod('promptpay')} className={`rounded-xl border p-3 ${method === 'promptpay' ? 'border-purple-400 bg-purple-500/20' : 'border-white/10'}`}><PromptPayIcon size={28} /><span className="block text-xs mt-2">PromptPay</span></button>
              <button aria-pressed={method === 'card'} onClick={() => setMethod('card')} className={`rounded-xl border p-3 ${method === 'card' ? 'border-purple-400 bg-purple-500/20' : 'border-white/10'}`}><span className="flex gap-1"><VisaIcon size={28} /><MastercardIcon size={22} /></span><span className="block text-xs mt-2">บัตรเครดิต</span></button>
              <button aria-pressed={method === 'truemoney'} onClick={() => setMethod('truemoney')} className={`rounded-xl border p-3 ${method === 'truemoney' ? 'border-purple-400 bg-purple-500/20' : 'border-white/10'}`}><TrueMoneyIcon size={28} /><span className="block text-xs mt-2">TrueMoney</span></button>
            </div>
            {method === 'truemoney' && <input aria-label="เบอร์ TrueMoney" type="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="เบอร์ TrueMoney 10 หลัก" className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-3 mb-4" />}
            {paymentsAvailable === false && <p role="status" className="text-sm text-yellow-300 mb-4">ระบบชำระเงินจริงยังไม่พร้อม กรุณาติดต่อผู้ดูแล</p>}
            <button disabled={busy || paymentsAvailable !== true} onClick={startPayment} className="w-full py-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 font-bold">{busy ? 'กำลังสร้างรายการ...' : 'สมัครสมาชิก 59 บาท'}</button>
          </section>
        )}
      </main>
    </div>
  )
}
