const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const page = fs.readFileSync('src/app/premium/page.tsx', 'utf8')

test('order view shows a live transfer countdown', () => {
  assert.match(page, /role="timer"/)
  assert.match(page, /เหลือเวลาโอน/)
})
test('slip upload is replaced by a restart button once the verification window closes', () => {
  const closed = page.indexOf('Date.parse(order.expires_at) + GRACE_MS ?')
  const upload = page.indexOf('id="payment-slip"')
  assert.ok(closed > 0 && upload > closed, 'expired branch must come before and replace the upload form')
  assert.match(page, /เริ่มรายการใหม่/)
  assert.match(page, /const GRACE_MS = 15 \* 60000/)
})
test('active Premium members see their expiry and must press an explicit renewal button', () => {
  assert.match(page, /\/api\/user\/check-premium/)
  assert.match(page, /คุณเป็นสมาชิก Premium อยู่แล้ว/)
  assert.match(page, /start\(true\)/)
  assert.match(page, /\/api\/payment\/slip\/order\?renew=1/)
})
test('renewal preview mirrors the database rule: one month after the later of now and current expiry', () => {
  const src = page.match(/function renewedUntil[\s\S]*?\n}\n/)[0]
  const ts = require('typescript')
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
  const renewedUntil = new Function(`${js}; return renewedUntil`)()
  const now = Date.parse('2026-12-08T10:00:00Z')
  assert.equal(renewedUntil('2027-01-08T10:39:58Z', now).slice(0, 10), '2027-02-08')
  assert.equal(renewedUntil('2026-11-01T00:00:00Z', now).slice(0, 10), '2027-01-08')
})

test('premium page shows the how-to video and its files exist', () => {
  const page = require('node:fs').readFileSync('src/app/premium/page.tsx', 'utf8')
  assert.match(page, /src="\/videos\/premium-howto\.mp4"/)
  assert.match(page, /preload="none"/)
  assert.ok(require('node:fs').existsSync('public/videos/premium-howto.mp4'))
  assert.ok(require('node:fs').existsSync('public/videos/premium-howto-poster.jpg'))
})

test('signup pause blocks new orders server-side but keeps slip verification open', () => {
  const fs = require('node:fs')
  assert.match(fs.readFileSync('src/lib/membership.ts', 'utf8'), /export const SIGNUP_PAUSED = (true|false)/)
  const order = fs.readFileSync('src/app/api/payment/slip/order/route.ts', 'utf8')
  const post = order.slice(order.indexOf('export async function POST'))
  assert.ok(post.indexOf("if (SIGNUP_PAUSED) return paymentJson({ error: 'signup_paused' }, 503)") > 0)
  assert.ok(post.indexOf('SIGNUP_PAUSED') < post.indexOf('create_slip_membership_order'))
  assert.match(fs.readFileSync('src/app/api/payment/slip/config/route.ts', 'utf8'), /if \(SIGNUP_PAUSED\) return paymentJson\(\{ available: false/)
  assert.doesNotMatch(fs.readFileSync('src/app/api/payment/slip/verify/route.ts', 'utf8'), /SIGNUP_PAUSED/)
  const page = fs.readFileSync('src/app/premium/page.tsx', 'utf8')
  assert.match(page, /ปิดรับสมัครสมาชิกและการต่ออายุชั่วคราว/)
  assert.match(page, /signup_paused:/)
})
