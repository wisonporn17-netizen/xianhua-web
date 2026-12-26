'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import AdminGuard from '@/components/AdminGuard'
import { normalizeVideoUrl } from '@/lib/bunnySource'

type Level = 'free' | 'member' | 'premium'
type Ep = { id: string; series_id: string; ep_num: number; title: string; description: string; thumbnail_url: string; duration_sec: number; access_level: Level }
type SeriesRow = { id: string; title: string; subtitle: string; description: string; poster_url: string; backdrop_url: string; genres: string[]; is_featured: boolean; video_episodes?: Ep[] }

const emptySeries = () => ({ id: '', title: '', subtitle: '', description: '', poster_url: '', backdrop_url: '', genres: '', is_featured: false })
const emptyEp = () => ({ id: '', ep_num: 1, title: '', description: '', thumbnail_url: '', video_url: '', preview_url: '', duration_min: 0, access_level: 'premium' as Level })

export default function AdminPage() {
  const [list, setList] = useState<SeriesRow[]>([])
  const [form, setForm] = useState(emptySeries())
  const [epForm, setEpForm] = useState(emptyEp())
  const [epSeries, setEpSeries] = useState<string | null>(null) // series ที่กำลังเพิ่ม/แก้ตอน
  const [epEditing, setEpEditing] = useState(false)
  const [msg, setMsg] = useState('')

  const load = async () => {
    const { data } = await supabase.from('series').select('*, video_episodes(*)').order('created_at', { ascending: false })
    setList((data as SeriesRow[]) || [])
  }
  useEffect(() => { load() }, [])

  const saveSeries = async () => {
    if (!form.id || !form.title) return setMsg('กรุณาใส่ ID (ภาษาอังกฤษ ไม่มีเว้นวรรค) และชื่อซีรีส์')
    const { error } = await supabase.from('series').upsert({
      id: form.id.trim(),
      title: form.title,
      subtitle: form.subtitle,
      description: form.description,
      poster_url: form.poster_url,
      backdrop_url: form.backdrop_url,
      genres: form.genres.split(',').map((g) => g.trim()).filter(Boolean),
      is_featured: form.is_featured,
    })
    if (error) return setMsg('Error: ' + error.message)
    setMsg('✅ บันทึกซีรีส์สำเร็จ')
    setForm(emptySeries())
    load()
  }

  const editSeries = (s: SeriesRow) =>
    setForm({ id: s.id, title: s.title, subtitle: s.subtitle || '', description: s.description || '', poster_url: s.poster_url || '', backdrop_url: s.backdrop_url || '', genres: (s.genres || []).join(', '), is_featured: s.is_featured })

  const deleteSeries = async (id: string) => {
    if (!confirm('ลบซีรีส์นี้และทุกตอนในซีรีส์?')) return
    const { error } = await supabase.from('series').delete().eq('id', id)
    if (error) return setMsg('Error: ' + error.message)
    setMsg('🗑️ ลบซีรีส์แล้ว')
    load()
  }

  const startAddEp = (s: SeriesRow) => {
    const next = Math.max(0, ...(s.video_episodes || []).map((e) => e.ep_num)) + 1
    setEpSeries(s.id)
    setEpEditing(false)
    setEpForm({ ...emptyEp(), ep_num: next })
  }

  const startEditEp = async (e: Ep) => {
    const { data } = await supabase.from('video_sources').select('video_url,preview_url').eq('episode_id', e.id).single()
    setEpSeries(e.series_id)
    setEpEditing(true)
    setEpForm({
      id: e.id, ep_num: e.ep_num, title: e.title, description: e.description || '',
      thumbnail_url: e.thumbnail_url || '', video_url: data?.video_url || '', preview_url: data?.preview_url || '',
      duration_min: Math.round((e.duration_sec || 0) / 60), access_level: e.access_level,
    })
  }

  const saveEp = async () => {
    if (!epSeries) return
    if (!epForm.title) return setMsg('กรุณาใส่ชื่อตอน')
    let videoUrl: string
    try { videoUrl = normalizeVideoUrl(epForm.video_url) }
    catch (error) { return setMsg((error as Error).message) }
    const previewUrl = epForm.preview_url.trim()
    if (previewUrl && previewUrl === videoUrl) return setMsg('ลิงก์ตัวอย่างต้องเป็นไฟล์แยกจากวิดีโอเต็ม')
    if (!epEditing && !videoUrl) return setMsg('กรุณาใส่ลิงก์วิดีโอ')
    const id = epForm.id.trim() || `${epSeries}-ep${epForm.ep_num}`
    const { error } = await supabase.from('video_episodes').upsert({
      id, series_id: epSeries, ep_num: epForm.ep_num, title: epForm.title,
      description: epForm.description, thumbnail_url: epForm.thumbnail_url,
      duration_sec: Math.round(epForm.duration_min * 60), access_level: epForm.access_level,
    })
    if (error) return setMsg('Error: ' + error.message)
    if (videoUrl) {
      const { error: e2 } = await supabase.from('video_sources').upsert({ episode_id: id, video_url: videoUrl, preview_url: previewUrl || null })
      if (e2) return setMsg('Error (video): ' + e2.message)
    }
    setMsg('✅ บันทึกตอนสำเร็จ')
    setEpSeries(null)
    setEpForm(emptyEp())
    load()
  }

  const deleteEp = async (id: string) => {
    if (!confirm('ลบตอนนี้?')) return
    const { error } = await supabase.from('video_episodes').delete().eq('id', id)
    if (error) return setMsg('Error: ' + error.message)
    setMsg('🗑️ ลบตอนแล้ว')
    load()
  }

  const inp = 'w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-white text-sm'
  const btn = (c: string) => `px-3 py-1.5 rounded text-xs font-medium ${c}`

  return (
    <AdminGuard>
      <div className="min-h-screen bg-[#0a0a0f] text-white p-6 max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">🛠️ Admin — ซีรีส์ละครสั้น AI</h1>
          <Link href="/admin/audio" className="text-xs text-gray-500 hover:text-gray-300">นิยายเสียงเดิม →</Link>
        </div>

        {msg && <div className="mb-4 p-3 bg-white/10 rounded text-sm">{msg}</div>}
        <Link href="/admin/users" className="mb-6 block rounded-xl border border-purple-500/40 bg-purple-500/10 p-5 text-purple-200 hover:bg-purple-500/20">ผู้ใช้และสมาชิก Premium → <span className="mt-1 block text-sm text-gray-400">ดูอีเมลผู้สมัคร สถานะสมาชิก วันหมดอายุ และรายการชำระเงิน</span></Link>

        <div className="bg-white/5 rounded-xl p-5 mb-8">
          <h2 className="font-semibold mb-4 text-purple-400">➕ เพิ่ม / แก้ไขซีรีส์</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <input className={inp} placeholder="ID เช่น hua-iron-river" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
            <input className={inp} placeholder="ชื่อซีรีส์" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            <input className={inp} placeholder="Subtitle" value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} />
            <input className={inp} placeholder="หมวด คั่นด้วยคอมมา เช่น ย้อนยุค, แอ็กชัน" value={form.genres} onChange={(e) => setForm({ ...form, genres: e.target.value })} />
            <input className={inp} placeholder="ลิงก์โปสเตอร์ (แนวตั้ง 2:3)" value={form.poster_url} onChange={(e) => setForm({ ...form, poster_url: e.target.value })} />
            <input className={inp} placeholder="ลิงก์ภาพแบนเนอร์ (แนวนอน 16:9)" value={form.backdrop_url} onChange={(e) => setForm({ ...form, backdrop_url: e.target.value })} />
          </div>
          <textarea className={inp + ' mb-3'} rows={3} placeholder="เรื่องย่อ" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <label className="flex items-center gap-2 text-sm mb-3">
            <input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} />
            แสดงเป็นแบนเนอร์ใหญ่หน้าแรก
          </label>
          <div className="flex gap-2">
            <button className={btn('bg-purple-600 hover:bg-purple-500')} onClick={saveSeries}>บันทึก</button>
            <button className={btn('bg-white/10')} onClick={() => setForm(emptySeries())}>ล้าง</button>
          </div>
        </div>

        <h2 className="font-semibold mb-4 text-purple-400">🎬 ซีรีส์ทั้งหมด</h2>
        {list.length === 0 && <p className="text-gray-500 text-sm">ยังไม่มีซีรีส์ เพิ่มจากฟอร์มด้านบนได้เลย</p>}
        {list.map((s) => (
          <div key={s.id} className="bg-white/5 rounded-xl p-5 mb-4">
            <div className="flex justify-between items-start mb-3">
              <div>
                <p className="font-semibold">{s.title} {s.is_featured && <span className="text-xs text-yellow-400">★ แบนเนอร์</span>}</p>
                <p className="text-xs text-gray-400">{s.id}</p>
              </div>
              <div className="flex gap-2">
                <button className={btn('bg-blue-600/50')} onClick={() => editSeries(s)}>แก้ไข</button>
                <button className={btn('bg-red-600/50')} onClick={() => deleteSeries(s.id)}>ลบ</button>
              </div>
            </div>

            <div className="ml-2 border-l border-white/10 pl-4">
              {(s.video_episodes || []).sort((a, b) => a.ep_num - b.ep_num).map((ep) => (
                <div key={ep.id} className="flex justify-between items-center py-1 text-sm">
                  <span className="text-gray-300">ตอน {ep.ep_num}: {ep.title} {ep.access_level === 'free' ? '🆓' : ep.access_level === 'member' ? '👤' : '🔒'}</span>
                  <div className="flex gap-1">
                    <button className={btn('bg-blue-600/40')} onClick={() => startEditEp(ep)}>แก้ไข</button>
                    <button className={btn('bg-red-600/30')} onClick={() => deleteEp(ep.id)}>ลบ</button>
                  </div>
                </div>
              ))}

              {epSeries === s.id ? (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 bg-white/5 p-3 rounded-lg">
                  <input className={inp} type="number" placeholder="ตอนที่" value={epForm.ep_num} onChange={(e) => setEpForm({ ...epForm, ep_num: +e.target.value })} />
                  <input className={inp} placeholder="ชื่อตอน" value={epForm.title} onChange={(e) => setEpForm({ ...epForm, title: e.target.value })} />
                  <input aria-label="ลิงก์วิดีโอตอนเต็ม" className={inp + ' sm:col-span-2'} placeholder="ลิงก์วิดีโอตอนเต็ม: R2, Mux หรือ Bunny Embed URL" value={epForm.video_url} onChange={(e) => setEpForm({ ...epForm, video_url: e.target.value })} />
                  <p className="sm:col-span-2 text-xs text-gray-400">Bunny: วาง Embed URL เช่น https://player.mediadelivery.net/embed/LIBRARY_ID/VIDEO_ID ระบบจะสร้างลิงก์หมดอายุหลังตรวจสิทธิ์สมาชิก โดยไม่เก็บ token เดิมจากลิงก์</p>
                  <p className="sm:col-span-2 text-xs text-gray-400">Mux: ใช้ Signed Playback ID ในลิงก์ .m3u8 โดยไม่มีโทเคน ระบบสร้างตัวอย่าง 4 นาทีไม่เกิน 480p ให้เอง</p>
                  <input className={inp + ' sm:col-span-2'} placeholder="R2 / Bunny: ลิงก์คลิปตัวอย่าง R2 แยก ไม่เกิน 4 นาที / 480p" value={epForm.preview_url} onChange={(e) => setEpForm({ ...epForm, preview_url: e.target.value })} />
                  <input className={inp + ' sm:col-span-2'} placeholder="ลิงก์ภาพปกตอน (16:9)" value={epForm.thumbnail_url} onChange={(e) => setEpForm({ ...epForm, thumbnail_url: e.target.value })} />
                  <input className={inp} type="number" placeholder="ความยาว (นาที)" value={epForm.duration_min} onChange={(e) => setEpForm({ ...epForm, duration_min: +e.target.value })} />
                  <select className={inp} value={epForm.access_level} onChange={(e) => setEpForm({ ...epForm, access_level: e.target.value as Level })}>
                    <option value="free" className="bg-black">ดูฟรี</option>
                    <option value="member" className="bg-black">สมาชิก (ล็อกอิน)</option>
                    <option value="premium" className="bg-black">Premium</option>
                  </select>
                  <textarea className={inp + ' sm:col-span-2'} rows={2} placeholder="เรื่องย่อตอน" value={epForm.description} onChange={(e) => setEpForm({ ...epForm, description: e.target.value })} />
                  <button className={btn('bg-green-600')} onClick={saveEp}>บันทึกตอน</button>
                  <button className={btn('bg-white/10')} onClick={() => setEpSeries(null)}>ยกเลิก</button>
                </div>
              ) : (
                <button className={btn('bg-green-600/30 mt-2')} onClick={() => startAddEp(s)}>+ เพิ่มตอน</button>
              )}
            </div>
          </div>
        ))}
      </div>
    </AdminGuard>
  )
}
