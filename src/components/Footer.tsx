import Link from 'next/link'

export default function Footer() {
  return (
    <footer className="border-t border-white/10 mt-16 py-8 px-4">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4 text-sm text-gray-500">
        <p>© 2569 เซียนหัว Xianhua</p>
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-3">
          <Link href="/privacy" className="hover:text-white transition-colors">นโยบายความเป็นส่วนตัว</Link>
          <Link href="/terms" className="hover:text-white transition-colors">ข้อกำหนดการใช้งาน</Link>
          <Link href="/contact" className="hover:text-white transition-colors">ติดต่อแอดมิน</Link>
        </div>
      </div>
    </footer>
  )
}
