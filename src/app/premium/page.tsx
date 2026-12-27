'use client'
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Header from '@/components/Header'
import { supabase } from '@/lib/supabase'

type Order = { id: string; created_at: string; expires_at: string }
type Receiver = { account: string; name: string; bankName: string }
const PENDING_ORDER = 'xh_slip_order_v1'
const GRACE_MS = 15 * 60000
// The how-to video still shows the closed xianhuanovel.com site. Turn this on
// again once the video has been remade for hua-studio.com.
const SHOW_HOWTO_VIDEO = false
const thaiTime = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short' })
// Mirrors the database: a paid month is added after the later of now and the current expiry.
function renewedUntil(current: string, nowMs: number) {
  const next = new Date(Math.max(Date.parse(current) || 0, nowMs))
  next.setMonth(next.getMonth() + 1)
  return next.toISOString()
}
function countdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
const messages: Record<string, string> = {
  login: 'กรุณาเข้าสู่ระบบก่อนสมัครสมาชิก',
  price_changed: 'ราคาสมาชิกเปลี่ยนแล้ว กรุณาเริ่มรายการใหม่ หากโอนแล้วให้ติดต่อผู้ดูแลและอย่าโอนซ้ำ',
  slip_not_configured: 'ระบบรับโอนยังไม่พร้อม กรุณารอเปิดให้บริการ',
  invalid_slip_file: 'กรุณาเลือกสลิป JPG, PNG หรือ WebP ขนาดไม่เกิน 3 MB',
  wrong_receiver: 'บัญชีผู้รับไม่ตรงกับบัญชีรับเงินของเว็บไซต์ กรุณาตรวจสอบสลิป',
  wrong_amount: 'ยอดเงินในสลิปต้องตรง 79 บาท',
  unsupported_slip_currency: 'ยังยืนยันสกุลเงินในสลิปไม่ได้ กรุณาติดต่อผู้ดูแล ไม่ต้องโอนซ้ำ',
  wrong_transfer_time: 'เวลาโอนต้องอยู่ระหว่างสร้างรายการกับเวลาที่กำหนด สลิปเก่าใช้ไม่ได้',
  duplicate_slip: 'สลิปนี้ถูกใช้สมัครสมาชิกไปแล้ว ไม่สามารถใช้ซ้ำได้',
  slip_unverified: 'ตรวจสอบสลิปไม่ผ่าน กรุณาใช้สลิปต้นฉบับจากแอปธนาคารที่เห็น QR ชัดเจน',
  slip_pending: 'ธนาคารยังไม่ส่งข้อมูลรายการนี้ กรุณารอสักครู่แล้วส่งสลิปเดิมอีกครั้ง ไม่ต้องโอนซ้ำ',
  verification_unavailable: 'บริการตรวจสลิปยังไม่พร้อม กรุณาลองใหม่ภายหลัง ไม่ต้องโอนซ้ำ',
  verification_timeout: 'การตรวจสอบใช้เวลานาน กรุณารีเฟรชเพื่อดูสถานะก่อนลองใหม่ ไม่ต้องโอนซ้ำ',
  select_slip: 'กรุณาเลือกไฟล์สลิปอีกครั้งก่อนส่งตรวจ',
  slip_consent: 'กรุณาติ๊กยินยอมส่งสลิปเพื่อตรวจสอบ',
  activation_pending: 'ยังเปิดสมาชิกไม่ได้ กรุณาลองส่งสลิปเดิมอีกครั้ง ไม่ต้องโอนซ้ำ',
  verification_rate_limit: 'กรุณารออย่างน้อย 10 วินาทีก่อนส่งอีกครั้ง หากครบจำนวนครั้งให้ติดต่อผู้ดูแล',
  order_expired: 'รายการหมดเวลาตรวจสอบแล้ว หากโอนแล้วกรุณาติดต่อผู้ดูแล ไม่ต้องโอนซ้ำ',
  already_premium: 'บัญชีนี้เป็นสมาชิก Premium อยู่แล้ว ไม่ต้องโอนเพิ่ม เว้นแต่ต้องการต่ออายุ',
  too_many_orders: 'สร้างรายการบ่อยเกินไป กรุณารอแล้วลองใหม่',
  signup_paused: 'ปิดรับสมัครสมาชิกชั่วคราว สมาชิกเดิมยังดูได้ตามปกติจนถึงวันหมดอายุ',
  order_unavailable: 'ยังดำเนินการรายการนี้ไม่ได้ กรุณาลองใหม่หรือติดต่อผู้ดูแล',
}
export default function PremiumPage() {
  const router = useRouter()
  const [available, setAvailable] = useState<boolean | null>(null)
  const [paused, setPaused] = useState(false)
  const [order, setOrder] = useState<Order | null>(null)
  const [receiver, setReceiver] = useState<Receiver | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [now, setNow] = useState(0)
  const [premiumUntil, setPremiumUntil] = useState<string | null>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [error])
  useEffect(() => {
    fetch('/api/payment/slip/config', { cache: 'no-store' }).then(r => r.json()).then(d => { setAvailable(d.available === true); setPaused(d.status === 'paused') }).catch(() => setAvailable(false))
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      if (!data.session) return
      const response = await fetch('/api/user/check-premium', { method: 'POST', headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: 'no-store' })
      if (!response.ok) return
      const result = await response.json()
      if (result.active && result.expiresAt) setPremiumUntil(result.expiresAt)
    })().catch(() => {})
    const saved = sessionStorage.getItem(PENDING_ORDER)
    if (saved) {
      ;(async () => {
        const { data } = await supabase.auth.getSession()
        if (!data.session) return
        const response = await fetch(`/api/payment/slip/order?id=${encodeURIComponent(saved)}`, { headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: 'no-store' })
        if (!response.ok) return
        const result = await response.json()
        if (result.order.status === 'paid' && result.order.granted_until) {
          setExpiresAt(result.order.granted_until); sessionStorage.removeItem(PENDING_ORDER)
        } else if (Date.parse(result.order.expires_at) + GRACE_MS > Date.now()) {
          setOrder(result.order); setReceiver(result.receiver)
        } else {
          sessionStorage.removeItem(PENDING_ORDER)
          setError(messages.order_expired)
        }
      })().catch(() => {})
    }
    return () => clearInterval(timer)
  }, [])
  async function send(path: string, body?: FormData) {
    let sessionTimer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()
    const requestTimer = setTimeout(() => controller.abort(), 65000)
    try {
      const { data } = await Promise.race([
        supabase.auth.getSession(),
        new Promise<never>((_, reject) => { sessionTimer = setTimeout(() => reject(new Error('verification_timeout')), 15000) }),
      ])
      if (sessionTimer) clearTimeout(sessionTimer)
      if (!data.session) { router.push('/auth'); throw new Error('login') }
      const response = await fetch(path, { method: 'POST', cache: 'no-store', headers: { Authorization: `Bearer ${data.session.access_token}` }, body, signal: controller.signal })
      const result = await response.json().catch(() => ({ error: 'verification_unavailable' }))
      if (!response.ok) {
        if (result.error === 'already_premium' && result.premiumUntil) setPremiumUntil(result.premiumUntil)
        throw new Error(result.error || 'order_unavailable')
      }
      return result
    } catch (e) {
      if (controller.signal.aborted) throw new Error('verification_timeout')
      throw e
    } finally {
      clearTimeout(requestTimer)
      if (sessionTimer) clearTimeout(sessionTimer)
    }
  }
  async function start(renew = false) {
    if (busy) return
    setBusy(true); setError('')
    try {
      const result = await send(renew ? '/api/payment/slip/order?renew=1' : '/api/payment/slip/order')
      setOrder(result.order); setReceiver(result.receiver)
      sessionStorage.setItem(PENDING_ORDER, result.order.id)
    } catch (e: any) { if (e.message !== 'already_premium') setError(messages[e.message] || messages.order_unavailable) }
    finally { setBusy(false) }
  }
  async function submit() {
    if (busy) return
    if (!file) { setError(messages.select_slip); return }
    if (!order) { setError(messages.order_unavailable); return }
    if (!consent) { setError(messages.slip_consent); return }
    setBusy(true); setError('')
    try {
      const form = new FormData(); form.set('orderId', order.id); form.set('image', file)
      const result = await send('/api/payment/slip/verify', form)
      if (!result.success || !result.expiresAt) throw new Error('activation_pending')
      setExpiresAt(result.expiresAt); setPremiumUntil(result.expiresAt); setFile(null)
      sessionStorage.removeItem(PENDING_ORDER)
    } catch (e: any) { setError(messages[e.message] || messages.verification_unavailable) }
    finally { setBusy(false) }
  }
  return <div className="min-h-screen bg-[#0a0a0f] text-white">
    <Header />
    <main className="max-w-xl mx-auto px-4 py-12">
      <h1 className="text-3xl font-bold text-center mb-2">สมาชิก Hua Studio</h1>
      <p className="text-gray-400 text-center mb-8">ดูเต็มตอน เลือกความชัดได้ตามวิดีโอและอุปกรณ์</p>
      {error && !order && <p role="alert" ref={errorRef} className="rounded-xl bg-red-500/10 border border-red-500/30 p-4 mb-5 text-sm text-red-200">{error}</p>}
      {expiresAt ? <section className="rounded-2xl border border-green-500/30 bg-green-500/10 p-8 text-center">
        <h2 className="text-2xl font-bold mb-3">เปิดสมาชิกเรียบร้อยแล้ว</h2>
        <p className="text-gray-300 mb-6">ใช้งานได้ถึง {new Date(expiresAt).toLocaleString('th-TH')}</p>
        <button onClick={() => router.push('/series')} className="px-6 py-3 rounded-full bg-purple-600 font-semibold">ไปดูซีรีส์</button>
      </section> : order && receiver ? <section className="rounded-2xl border border-purple-500/30 p-6">
        <h2 className="text-xl font-bold mb-4">โอน 79 บาท แล้วแนบสลิป</h2>
        {now > 0 && now >= Date.parse(order.expires_at) + GRACE_MS ? <div role="status" className="space-y-4">
          <p className="rounded-xl bg-yellow-500/10 p-4 text-sm text-yellow-200">รายการนี้หมดเวลาแล้ว ไม่สามารถส่งสลิปได้ หากโอนไปแล้ว กรุณาติดต่อผู้ดูแลพร้อมสลิป ไม่ต้องโอนซ้ำ</p>
          <p className="text-xs text-gray-500">เลขรายการ: {order.id}</p>
          <button type="button" onClick={() => { sessionStorage.removeItem(PENDING_ORDER); setOrder(null); setReceiver(null); setFile(null); setConsent(false); setError('') }} className="w-full py-4 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold">ยังไม่ได้โอน เริ่มรายการใหม่</button>
        </div> : <>
        {now > 0 && now < Date.parse(order.expires_at) && <p role="timer" aria-live="off" className="mb-4 rounded-xl bg-purple-500/10 p-3 text-center text-sm text-purple-100">เหลือเวลาโอน <span className="font-mono text-lg font-bold">{countdown(Date.parse(order.expires_at) - now)}</span> นาที</p>}
        {now >= Date.parse(order.expires_at) ? <p role="status" className="rounded-xl bg-yellow-500/10 p-4 text-sm text-yellow-200">หมดเวลาโอนสำหรับรายการนี้แล้ว หากโอนก่อนเวลาที่กำหนด ยังส่งสลิปเดิมได้ภายในช่วงตรวจสอบ กรุณาอย่าโอนซ้ำ</p> : <dl className="space-y-2 text-sm bg-white/5 p-4 rounded-xl">
          <div><dt className="text-gray-400">ธนาคาร</dt><dd>{receiver.bankName}</dd></div>
          <div><dt className="text-gray-400">ชื่อบัญชีผู้รับ</dt><dd>{receiver.name}</dd></div>
          <div><dt className="text-gray-400">เลขบัญชี</dt><dd className="text-xl font-mono select-all break-all">{receiver.account}</dd></div>
          <div><dt className="text-gray-400">ยอดโอน</dt><dd className="text-xl font-bold">79.00 บาท</dd></div>
        </dl>}
        <p className="text-sm text-gray-300 mt-4">โอนก่อน {new Date(order.expires_at).toLocaleString('th-TH')} และแนบสลิปภายใน 15 นาทีหลังเวลานี้</p>
        <p className="text-xs text-gray-400 mt-2 mb-5">หากโอนแล้วอย่าโอนซ้ำ เก็บสลิปเดิมไว้ส่งใหม่หรือติดต่อผู้ดูแลได้</p>
        <p className="text-xs text-gray-500 mb-4">เลขรายการ: {order.id}</p>
        <label className="block text-sm font-semibold mb-2" htmlFor="payment-slip">สลิปจากแอปธนาคาร (JPG, PNG, WebP ไม่เกิน 3 MB)</label>
        <input id="payment-slip" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e => {
          const selected = e.target.files?.[0] || null
          if (selected && (selected.size > 3 * 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(selected.type))) { setError(messages.invalid_slip_file); setFile(null); e.target.value = ''; return }
          setFile(selected); setError('')
        }} className="block w-full text-sm text-gray-300 mb-4 file:mr-3 file:rounded-full file:border-0 file:bg-purple-600 file:px-4 file:py-2 file:text-white" />
        <label className="flex items-start gap-3 text-xs text-gray-400 mb-5"><input type="checkbox" checked={consent} disabled={busy} onChange={e => setConsent(e.target.checked)} className="mt-1" />ยินยอมส่งสลิปให้ EasySlip เพื่อตรวจสอบรายการโอนและเปิดสมาชิกอัตโนมัติ</label>
        {error && <p ref={errorRef} role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>}
        {busy && <p role="status" className="mb-4 text-sm text-purple-200">กำลังส่งและตรวจสอบสลิป กรุณารอสักครู่และอย่าปิดหน้านี้</p>}
        <button type="button" disabled={busy} onClick={submit} className="w-full min-h-14 touch-manipulation py-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 font-bold">{busy ? 'กำลังตรวจสอบสลิป...' : 'ตรวจสลิปและเปิดสมาชิก'}</button>
        <p className="text-xs text-gray-500 mt-4">เปิดสิทธิ์หลังตรวจสอบสำเร็จเท่านั้น หากธนาคารยังไม่ยืนยัน ระบบจะให้รอหรือลองใหม่</p>
        </>}
      </section> : <section className="rounded-2xl border border-purple-500/50 bg-purple-500/5 p-6">
        <h2 className="text-xl font-semibold">สมาชิกดูวิดีโอเต็มตอน</h2>
        <p className="text-5xl font-bold my-5">79<span className="text-base text-gray-400 font-normal"> บาท / 1 เดือน</span></p>
        <ul className="space-y-2 text-gray-300 text-sm mb-5"><li>✓ ดูวิดีโอเต็มตอนได้ทุกเรื่อง</li><li>✓ เลือกความชัดสูงสุดตามต้นฉบับ รวม 4K เมื่อรองรับ</li><li>✓ ต่ออายุเพิ่มจากวันหมดอายุเดิม</li></ul>
        <p className="text-sm text-gray-300 mb-3">โอนเงิน → แนบสลิป → ตรวจสอบและเปิดสมาชิกอัตโนมัติ</p>
        <p className="text-sm text-gray-400 mb-3">บางตอนเปิดตัวอย่างฟรี 4 นาที ความชัดสูงสุด 480p ตอนอื่นเฉพาะสมาชิก</p>
        <p className="text-xs text-gray-400 mb-5">ชำระครั้งละ 1 เดือน ไม่มีการตัดเงินต่ออายุอัตโนมัติ</p>
        <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm text-gray-300 mb-5">
          <p className="font-semibold text-white mb-1">☕ ค่าสมาชิกนำไปใช้อะไร</p>
          <p>ค่าสมัครสมาชิกเป็นค่าจัดทำเสียงพากย์ไทยและเลี้ยงกาแฟแอดมินเท่านั้น ไม่มีข้อผูกมัดอื่น สมาชิกดูได้ครบ 1 เดือนเต็มนับจากวันที่เปิดสมาชิก</p>
        </div>
        {paused ? <p role="status" className="rounded-xl bg-yellow-500/10 p-4 text-sm text-yellow-200 mb-4">ปิดรับสมัครสมาชิกและการต่ออายุชั่วคราว กรุณาอย่าโอนเงินในช่วงนี้ สมาชิกเดิมยังดูได้ตามปกติจนถึงวันหมดอายุ</p> : available === false && <p role="status" className="text-sm text-yellow-300 mb-4">ระบบรับโอนกำลังเตรียมเปิดให้บริการ กรุณารอประกาศจากเว็บไซต์</p>}
        {premiumUntil && Date.parse(premiumUntil) > (now || Date.now()) ? <div className="space-y-4">
          <div role="status" className="rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-100">
            <p className="font-bold text-base">คุณเป็นสมาชิก Premium อยู่แล้ว</p>
            <p className="mt-1">ใช้งานได้ถึง {thaiTime(premiumUntil)} ไม่ต้องโอนเงินเพิ่ม</p>
            {!paused && <p className="mt-2 text-green-200/80">ถ้าต้องการต่ออายุล่วงหน้า โอน 79 บาท จะใช้ได้ต่อถึง {thaiTime(renewedUntil(premiumUntil, now || Date.now()))} วันที่เหลือไม่หาย</p>}
          </div>
          <button onClick={() => router.push('/series')} className="w-full py-4 rounded-xl bg-purple-600 hover:bg-purple-500 font-bold">ไปดูซีรีส์</button>
          {!paused && <button disabled={busy || available !== true} onClick={() => start(true)} className="w-full py-3 rounded-xl border border-purple-400/50 text-purple-200 hover:bg-purple-500/10 disabled:opacity-50 font-semibold">{busy ? 'กำลังสร้างรายการ...' : 'ต่ออายุ 1 เดือน (79 บาท)'}</button>}
        </div> : <button disabled={busy || available !== true} onClick={() => start()} className="w-full py-4 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 font-bold">{busy ? 'กำลังสร้างรายการ...' : paused ? 'ปิดรับสมัครชั่วคราว' : 'สมัครสมาชิก 79 บาท'}</button>}
      </section>}
      {SHOW_HOWTO_VIDEO && !expiresAt && !paused && <section aria-labelledby="howto-title" className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 text-center">
        <h2 id="howto-title" className="font-semibold text-white">ดูวิธีสมัคร (1 นาที)</h2>
        <p className="mt-1 mb-4 text-sm text-gray-400">ตั้งแต่เข้าสู่ระบบ โอนเงิน แนบสลิป จนเปิดสมาชิก</p>
        <video src="/videos/premium-howto.mp4" poster="/videos/premium-howto-poster.jpg" controls playsInline preload="none" width={720} height={1280} className="mx-auto w-full max-w-[300px] rounded-xl bg-black">
          วิดีโอสอนสมัครสมาชิก
        </video>
      </section>}
      <aside className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 text-sm">
        <h2 className="font-semibold text-white">โอนแล้วแต่สมาชิกยังไม่เปิด?</h2>
        <p className="mt-2 text-gray-400">ไม่ต้องโอนซ้ำ ติดต่อแอดมินพร้อมอีเมลที่ใช้สมัคร เลขรายการ และสลิปโอนเงิน</p>
        <Link href="/contact" className="mt-4 inline-flex rounded-full border border-purple-400/40 px-5 py-2 font-semibold text-purple-300 hover:bg-purple-500/10">ติดต่อแอดมินทาง LINE</Link>
      </aside>
    </main>
  </div>
}
