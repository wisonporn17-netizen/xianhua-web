'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import AdminGuard from '@/components/AdminGuard'
import { supabase } from '@/lib/supabase'

type Member = { id: string; email: string; createdAt: string; lastSignInAt: string | null; hasProfile: boolean; premiumActive: boolean; premiumUntil: string | null }
type PaymentOrder = { id: string; email: string; status: string; amount: number; createdAt: string; attempts: number; grantedUntil: string | null }
type Overview = { total: number | null; hasNext: boolean; checkedAt: string; users: Member[]; orders: PaymentOrder[] }
const date = (value: string | null) => value ? new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }) : '—'

function UsersOverview() {
  const [data, setData] = useState<Overview | null>(null)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setBusy(true); setError(''); setData(null)
    try {
      const { data: session } = await supabase.auth.getSession()
      if (!session.session) throw Error('กรุณาเข้าสู่ระบบด้วยบัญชีแอดมิน')
      const response = await fetch(`/api/admin/users?page=${page}`, { headers: { Authorization: `Bearer ${session.session.access_token}` }, cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw Error(response.status === 403 ? 'บัญชีนี้ไม่มีสิทธิ์ดูข้อมูลผู้ใช้' : 'โหลดข้อมูลไม่ได้ กรุณาลองใหม่')
      setData(result)
    } catch (e) { setError(e instanceof Error ? e.message : 'โหลดข้อมูลไม่ได้') }
    finally { setBusy(false) }
  }, [page])
  useEffect(() => { load() }, [load])
  const members = data?.users.filter(user => user.email.toLowerCase().includes(query.toLowerCase().trim()) && (filter === 'all' || (filter === 'premium' ? user.premiumActive : !user.premiumActive))) || []
  return <main className="max-w-7xl mx-auto px-4 py-8 text-white">
    <Link href="/admin" className="text-sm text-purple-300 hover:underline">← กลับหน้าแอดมิน</Link>
    <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-2xl font-bold">ผู้ใช้และสมาชิก Premium</h1><p className="mt-2 text-sm text-gray-400">ข้อมูล ณ {date(data?.checkedAt || null)}</p></div>
      <button disabled={busy} onClick={load} className="rounded-xl bg-purple-600 px-5 py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'กำลังโหลด...' : 'รีเฟรชข้อมูล'}</button>
    </div>
    {error && <p role="alert" className="mt-5 rounded-xl bg-red-500/10 p-4 text-red-200">{error}</p>}
    <p className="mt-6 text-gray-300">ผู้สมัครทั้งหมด: <strong>{data?.total ?? '—'}</strong> บัญชี</p>
    <div className="my-5 flex flex-wrap gap-3">
      <input aria-label="ค้นหาอีเมลในหน้านี้" placeholder="ค้นหาอีเมลในหน้านี้" value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-sm" />
      <select aria-label="กรองสถานะสมาชิกในหน้านี้" value={filter} onChange={e => setFilter(e.target.value)} className="rounded-xl border border-white/15 bg-[#171720] px-4 py-3 text-sm"><option value="all">ทุกสถานะ</option><option value="premium">Premium ใช้งานอยู่</option><option value="ordinary">สมาชิกทั่วไป / หมดอายุ</option></select>
    </div>
    <div className="overflow-x-auto rounded-2xl border border-white/10">
      <table className="w-full text-left text-sm"><thead className="bg-white/5 text-gray-400"><tr><th className="p-4">อีเมล</th><th className="p-4">สถานะสมาชิก</th><th className="p-4">วันหมดอายุ Premium</th><th className="p-4">วันที่สมัคร</th><th className="p-4">เข้าสู่ระบบล่าสุด</th></tr></thead>
        <tbody>{members.map(user => <tr key={user.id} className="border-t border-white/10"><td className="p-4"><span className="break-all">{user.email || 'ไม่มีอีเมล'}</span>{!user.hasProfile && <span className="mt-1 block text-xs text-yellow-300">ยังไม่มีโปรไฟล์</span>}</td><td className="p-4 whitespace-nowrap"><span className={`rounded-full px-3 py-1 text-xs ${user.premiumActive ? 'bg-yellow-500/15 text-yellow-300' : 'bg-white/5 text-gray-300'}`}>{user.premiumActive ? 'Premium ใช้งานอยู่' : user.premiumUntil ? 'Premium หมดอายุ / ไม่ใช้งาน' : 'สมาชิกทั่วไป'}</span></td><td className="p-4 whitespace-nowrap">{date(user.premiumUntil)}</td><td className="p-4 whitespace-nowrap">{date(user.createdAt)}</td><td className="p-4 whitespace-nowrap">{date(user.lastSignInAt)}</td></tr>)}</tbody>
      </table>
      {!busy && data && members.length === 0 && <p className="p-6 text-center text-gray-400">ไม่พบผู้ใช้ที่ตรงกับตัวกรองในหน้านี้</p>}
    </div>
    <div className="my-5 flex items-center justify-between text-sm"><button disabled={busy || page === 1} onClick={() => setPage(n => n - 1)} className="rounded-lg border border-white/15 px-4 py-2 disabled:opacity-30">ก่อนหน้า</button><span>หน้า {page} · หน้าละ 50 บัญชี</span><button disabled={busy || !data?.hasNext} onClick={() => setPage(n => n + 1)} className="rounded-lg border border-white/15 px-4 py-2 disabled:opacity-30">ถัดไป</button></div>
    <h2 className="mt-10 text-xl font-semibold">คำสั่งชำระเงินล่าสุด 50 รายการ</h2>
    <p className="mt-2 mb-5 text-sm text-gray-400">สถานะนี้มาจากการตรวจสลิปในเว็บ การโอนเข้าธนาคารอย่างเดียวยังไม่แสดงเป็นชำระสำเร็จ</p>
    <div className="overflow-x-auto rounded-2xl border border-white/10"><table className="w-full text-left text-sm"><thead className="bg-white/5 text-gray-400"><tr><th className="p-4">อีเมล / เลขรายการ</th><th className="p-4">ยอด</th><th className="p-4">สถานะชำระเงิน</th><th className="p-4">สร้างรายการ</th><th className="p-4">เปิดสิทธิ์ถึง</th></tr></thead><tbody>{data?.orders.map(order => <tr key={order.id} className="border-t border-white/10"><td className="p-4"><span className="break-all">{order.email}</span><span className="mt-1 block font-mono text-xs text-gray-500">{order.id}</span></td><td className="p-4 whitespace-nowrap">{order.amount.toFixed(2)} บาท</td><td className="p-4 whitespace-nowrap"><span className={order.status === 'paid' ? 'text-green-300' : 'text-yellow-300'}>{order.status === 'paid' ? 'ชำระสำเร็จ' : order.status === 'verifying' ? 'กำลังตรวจสลิป' : order.attempts > 0 ? 'ยังตรวจสลิปไม่ผ่าน' : 'รอส่งสลิป'}</span><span className="mt-1 block text-xs text-gray-500">ส่งตรวจ {order.attempts} ครั้ง</span></td><td className="p-4 whitespace-nowrap">{date(order.createdAt)}</td><td className="p-4 whitespace-nowrap">{date(order.grantedUntil)}</td></tr>)}</tbody></table>{!busy && data && !data.orders.length && <p className="p-6 text-center text-gray-400">ยังไม่มีคำสั่งชำระเงิน</p>}</div>
  </main>
}
export default function AdminUsersPage() { return <AdminGuard><UsersOverview /></AdminGuard> }
