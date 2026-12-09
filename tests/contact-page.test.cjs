const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

test('contact page exists and links to the official LINE account', () => {
  const page = fs.readFileSync('src/app/contact/page.tsx', 'utf8')
  assert.match(page, /https:\/\/lin\.ee\/urhPdW0/)
  assert.match(page, /rel="noopener noreferrer"/)
  assert.ok(fs.existsSync('public/images/contact/line-qr.png'))
})
test('every site link to /contact points at a page that exists', () => {
  const files = ['src/components/Header.tsx', 'src/components/Footer.tsx', 'src/app/premium/page.tsx']
  const linked = files.filter(f => fs.readFileSync(f, 'utf8').includes("'/contact'") || fs.readFileSync(f, 'utf8').includes('"/contact"'))
  assert.ok(linked.length > 0)
  assert.ok(fs.existsSync('src/app/contact/page.tsx'))
})
