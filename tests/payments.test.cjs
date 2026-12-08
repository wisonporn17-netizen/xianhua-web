const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
function load(file, mocks = {}, globals = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  const exports = {}
  vm.runInNewContext(outputText, { exports, Buffer, URLSearchParams, AbortSignal, process: { env: { OMISE_SECRET_KEY: 'skey_test_mock' } }, ...globals,
    require(name) { if(name === 'server-only') return {}; if(name === '@/lib/noStoreFetch' && !Object.hasOwn(mocks,name)) return { noStoreFetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) }; if(Object.hasOwn(mocks,name)) return mocks[name]; throw Error(name) },
  })
  return exports
}
const membership = load('src/lib/membership.ts')
const userId = '11111111-1111-4111-8111-111111111111'
const successful = { id: 'chrg_test', status: 'successful', paid: true, amount: 7900, currency: 'thb', livemode: false, metadata: { userId, plan: 'all', priceVersion: 'video-79-v1' } }
function harness({ user = { id: userId }, readyError = null, charge = successful, rpcError = null } = {}) {
  const calls = [], grants = []
  const db = { from() { return { select() { return this }, async limit() { return { error: readyError } } } }, async rpc(name,args) { grants.push({name,args}); return { data: '2027-01-07T00:00:00Z', error: rpcError } } }
  const auth = { serverSupabase: () => db, authenticatedUser: async () => user }
  const payments = load('src/lib/payments.ts', {
    'next/server': { NextResponse: { json: (body,init) => ({body,...init}) } }, './serverAuth': auth, './membership': membership,
  }, { fetch: async (url,init) => { calls.push({url,init}); return { ok: true, json: async () => url.endsWith('/sources') ? { id: 'src_mock' } : charge } } })
  return { payments, auth, db, calls, grants }
}
const req = body => ({ json: async () => body })
test('79-baht membership requires both an enabled entitlement and a future expiry', () => {
  for(const p of [null, {}, {is_premium:true}, {is_premium:true,premium_until:'bad'}, {is_premium:false,premium_until:'2099-01-01'}]) assert.equal(membership.hasActiveMembership(p),false)
  assert.equal(membership.hasActiveMembership({is_premium:true,premium_until:'2099-01-01'}),true)
})
test('all payment methods reject anonymous users before contacting the provider', async () => {
  for(const method of ['card','promptpay','truemoney']) {
    const h=harness({user:null}); const r=await h.payments.createMembershipPayment(req({plan:'all'}),method)
    assert.equal(r.status,401); assert.equal(h.calls.length,0); assert.equal(h.grants.length,0)
  }
})
test('server ignores supplied user and amount, charges 7900 satang for the authenticated account', async () => {
  const h=harness(); const r=await h.payments.createMembershipPayment(req({plan:'all',amount:1,userId:'attacker',token:'tokn_test'}),'card')
  assert.equal(r.status,200); assert.equal(r.body.success,true); assert.equal(r.body.amount,79)
  const body=h.calls[0].init.body
  assert.equal(body.get('amount'),'7900'); assert.equal(body.get('metadata[userId]'),userId)
  assert.equal(h.calls[1].url,'https://api.omise.co/charges/chrg_test')
  assert.equal(h.grants.length,1); assert.equal(h.grants[0].args.p_user_id,userId)
})
test('missing schema stops checkout before money can be charged', async () => {
  const h=harness({readyError:{message:'missing'}}); const r=await h.payments.createMembershipPayment(req({plan:'all'}),'promptpay')
  assert.equal(r.status,503); assert.equal(h.calls.length,0)
})
test('invalid plans, card tokens and phone numbers never create a charge', async () => {
  for(const [method,body] of [['promptpay',{plan:'audio'}],['card',{plan:'all',token:'evil'}],['truemoney',{plan:'all',phone:'1'}]]) {
    const h=harness(); assert.equal((await h.payments.createMembershipPayment(req(body),method)).status,400); assert.equal(h.calls.length,0)
  }
})
test('pending PromptPay returns QR but never activates membership', async () => {
  const h=harness({charge:{...successful,paid:false,status:'pending',source:{scannable_code:{image:{download_uri:'https://qr.invalid/test'}}}}})
  const r=await h.payments.createMembershipPayment(req({plan:'all'}),'promptpay')
  assert.equal(r.body.success,false); assert.equal(r.body.qrCode,'https://qr.invalid/test'); assert.equal(h.grants.length,0)
  assert.equal(h.calls[0].init.body.get('type'),'promptpay')
})
test('unpaid, failed and expired charges cannot grant membership', async () => {
  const h=harness()
  for(const status of ['pending','failed','expired']) assert.equal(await h.payments.settleMembershipCharge({...successful,status},h.db),null)
  assert.equal(await h.payments.settleMembershipCharge({...successful,paid:false},h.db),null)
  assert.equal(h.grants.length,0)
})
test('wrong price, currency, live mode, refunded, reversed or bad metadata fail closed', async () => {
  const h=harness()
  for(const patch of [{amount:14900},{amount:1},{currency:'usd'},{livemode:true},{refunded_amount:1},{reversed:true},{id:'evil'},{metadata:{...successful.metadata,userId:'bad'}},{metadata:{...successful.metadata,priceVersion:'old'}},{metadata:{...successful.metadata,plan:'audio'}}]) {
    await assert.rejects(h.payments.settleMembershipCharge({...successful,...patch},h.db))
  }
  assert.equal(h.grants.length,0)
})
test('failed database activation never reports payment success', async () => {
  const h=harness({rpcError:{message:'error'}}); const r=await h.payments.createMembershipPayment(req({plan:'all',token:'tokn_test'}),'card')
  assert.equal(r.status,502); assert.equal(r.body.success,undefined)
})
test('payment status refuses charges owned by another user', async () => {
  const h=harness({user:{id:'another-user'}})
  const route=load('src/app/api/payment/status/route.ts', {'@/lib/serverAuth':h.auth,'@/lib/payments':h.payments})
  const r=await route.GET({nextUrl:new URL('https://site.invalid?chargeId=chrg_test')})
  assert.equal(r.status,403); assert.equal(h.grants.length,0)
})
test('status requires login and a valid charge ID', async () => {
  for(const user of [null,{id:userId}]) {
    const h=harness({user}); const route=load('src/app/api/payment/status/route.ts',{'@/lib/serverAuth':h.auth,'@/lib/payments':h.payments})
    assert.equal((await route.GET({nextUrl:new URL('https://site.invalid?chargeId=bad')})).status,user?400:401)
    assert.equal(h.calls.length,0)
  }
})
test('webhook cannot grant membership from a forged charge in its body', async () => {
  const h=harness(); const route=load('src/app/api/payment/webhook/route.ts',{'@/lib/payments':h.payments})
  const r=await route.POST(req({key:'charge.complete',data:successful}))
  assert.equal(r.status,400); assert.equal(h.grants.length,0); assert.equal(h.calls.length,0)
})
test('webhook re-fetches its event and charge and ignores forged embedded fields', async () => {
  const calls=[]; let settled
  const route=load('src/app/api/payment/webhook/route.ts',{'@/lib/payments':{
    paymentJson:(body,status=200)=>({body,status}),
    omiseRequest:async path=>{calls.push(path);return path.startsWith('/events/')?{key:'charge.complete',data:{id:'chrg_verified'}}:successful},
    settleMembershipCharge:async charge=>{settled=charge},
  }})
  const r=await route.POST(req({id:'evnt_real',key:'evil',data:{id:'chrg_forged',amount:1}}))
  assert.equal(r.status,200); assert.deepEqual(calls,['/events/evnt_real','/charges/chrg_verified']); assert.equal(settled,successful)
})
test('production rejects test payment credentials before making a provider request', async()=>{
  let contacted=false
  const p=load('src/lib/payments.ts',{'next/server':{NextResponse:{json:(body,init)=>({body,...init})}},'./serverAuth':{},'./membership':membership},{process:{env:{VERCEL_ENV:'production',OMISE_SECRET_KEY:'skey_test_mock'}},fetch:async()=>{contacted=true}})
  await assert.rejects(p.omiseRequest('/charges/chrg_test'),/Live payment/);assert.equal(contacted,false)
})
