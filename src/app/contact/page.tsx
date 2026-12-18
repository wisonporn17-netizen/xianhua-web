import Header from '@/components/Header'

export const metadata = { title: 'ติดต่อแอดมิน | Hua Studio' }

const LINE_URL = 'https://lin.ee/urhPdW0'

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <Header />
      <main className="max-w-xl mx-auto px-4 py-12">
        <h1 className="text-3xl font-bold text-center mb-2">ติดต่อแอดมิน</h1>
        <p className="text-gray-400 text-center mb-8">สอบถามการสมัครสมาชิก การชำระเงิน หรือปัญหาการดูวิดีโอ</p>

        <section className="rounded-2xl border border-[#06C755]/40 bg-[#06C755]/5 p-6 text-center">
          <h2 className="text-xl font-semibold">LINE Official Account</h2>
          <p className="mt-2 text-sm text-gray-400">ช่องทางหลัก ตอบเร็วที่สุด</p>
          <a href={LINE_URL} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-12 items-center justify-center rounded-full bg-[#06C755] px-8 font-bold text-white hover:bg-[#05b34c]">ติดต่อแอดมินทาง LINE</a>
          <div className="mt-6 hidden sm:block">
            <img src="/images/contact/line-qr.png" alt="QR code เพิ่มเพื่อน LINE แอดมิน Hua Studio" width={220} height={220} className="mx-auto rounded-xl bg-white p-2" />
            <p className="mt-2 text-xs text-gray-500">สแกนด้วยแอป LINE บนมือถือ</p>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-5 text-sm">
          <h2 className="font-semibold">โอนเงินแล้วแต่สมาชิกยังไม่เปิด?</h2>
          <p className="mt-2 text-gray-400">ไม่ต้องโอนซ้ำ ส่งข้อมูลต่อไปนี้ทาง LINE แล้วแอดมินจะตรวจสอบให้</p>
          <ul className="mt-3 list-disc list-inside space-y-1 text-gray-300">
            <li>อีเมลที่ใช้สมัคร</li>
            <li>เลขรายการ (แสดงอยู่ในหน้าสมัครสมาชิก)</li>
            <li>สลิปโอนเงิน</li>
          </ul>
        </section>

        <p className="mt-6 text-center text-xs text-gray-500">หรืออีเมล <a href="mailto:support@xianhuanovel.com" className="underline hover:text-white">support@xianhuanovel.com</a></p>
      </main>
    </div>
  )
}
