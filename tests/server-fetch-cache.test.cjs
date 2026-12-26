const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, readdirSync, statSync } = require('node:fs')
const { resolve, join, relative } = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const ts = require('typescript')

// Regression for the 2026-12-08 Premium incident: Next 14 route handlers that
// export only GET run with revalidate=false, so every supabase-js fetch inside
// them was stored in the persistent Vercel Data Cache. A profile read cached
// before payment kept returning is_premium=false / premium_until=null after the
// membership was granted. Server reads of entitlement data must never be cached.

const root = resolve(__dirname, '..')
function load(relativePath, mocks = {}, env = {}, globals = {}) {
  const source = readFileSync(resolve(root, relativePath), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  vm.runInNewContext(outputText, {
    exports, Buffer, URL, Headers, process: { env }, ...globals,
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name === 'server-only') return {}
      if (name === './bunnySource') return load('src/lib/bunnySource.ts')
      if (name === 'node:crypto') return crypto
      throw new Error(`Unexpected dependency: ${name}`)
    },
  }, { filename: relativePath })
  return exports
}

function routeFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? routeFiles(path) : name === 'route.ts' ? [path] : []
  })
}

function muxEnv() {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'k', MUX_SIGNING_KEY_ID: 'kid',
    MUX_SIGNING_PRIVATE_KEY: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
  }
}

function videoRoute(env, createClient, fetchImpl) {
  return load('src/app/api/video/[episodeId]/route.ts', {
    'next/server': { NextResponse: { json(body, init) { return { body, ...init } } } },
    '@supabase/supabase-js': { createClient },
    '@/lib/noStoreFetch': load('src/lib/noStoreFetch.ts', {}, {}, { fetch: fetchImpl }),
    '@/lib/muxPlayback': load('src/lib/muxPlayback.ts', {}, env),
    '@/lib/bunnyPlayback': load('src/lib/bunnyPlayback.ts', {}, env),
    '@/lib/membership': load('src/lib/membership.ts'),
    '@/lib/getSignedUrl': { async getSignedUrlStrict() { return null } },
  }, env)
}

// Fake supabase-js: queries go through options.global.fetch when provided,
// otherwise through the default (Next-patched, caching) fetch.
function fakeCreateClient(defaultFetch, user) {
  return (_url, _key, options) => {
    const doFetch = options?.global?.fetch || defaultFetch
    return {
      from(table) { return { select() { return this }, eq() { return this }, async single() { return { data: await doFetch(table, {}), error: null } } } },
      auth: { async getUser() { return { data: { user } } } },
    }
  }
}

test('every API route with GET opts out of the persistent Next fetch cache', () => {
  const files = routeFiles(resolve(root, 'src/app/api')).filter(f => /export\s+async\s+function\s+GET\b/.test(readFileSync(f, 'utf8')))
  assert.ok(files.length >= 4)
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    assert.match(source, /export const fetchCache = 'force-no-store'/, `${relative(root, file)} must export fetchCache = 'force-no-store'`)
    assert.match(source, /export const revalidate = 0\b/, `${relative(root, file)} must export revalidate = 0`)
  }
})

test('noStoreFetch always forces cache: no-store and keeps the original request options', async () => {
  const seen = []
  const { noStoreFetch } = load('src/lib/noStoreFetch.ts', {}, {}, { fetch: async (input, init) => { seen.push([input, init]); return 'ok' } })
  assert.equal(await noStoreFetch('https://db.test/rest/v1/profiles', { method: 'GET', headers: { apikey: 'k' }, cache: 'force-cache', next: { revalidate: false } }), 'ok')
  assert.equal(seen[0][0], 'https://db.test/rest/v1/profiles')
  assert.equal(seen[0][1].cache, 'no-store')
  assert.equal(seen[0][1].method, 'GET')
  assert.deepEqual(seen[0][1].headers, { apikey: 'k' })
  assert.equal(seen[0][1].next, undefined)
  await noStoreFetch('https://db.test/x')
  assert.equal(seen[1][1].cache, 'no-store')
})

test('shared server Supabase client is created with the no-store fetch', () => {
  let options
  const noStoreFetch = () => {}
  const { serverSupabase } = load('src/lib/serverAuth.ts', {
    '@supabase/supabase-js': { createClient(_url, _key, o) { options = o; return {} } },
    '@/lib/noStoreFetch': { noStoreFetch },
  }, { NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'k' })
  serverSupabase()
  assert.equal(options.global.fetch, noStoreFetch)
  assert.equal(options.auth.persistSession, false)
})

// Simulates the Vercel Data Cache: GET responses are cached by URL unless the
// request says cache: 'no-store'. The profile is cached while non-premium, the
// payment is granted, then the same viewer asks again.
test('a membership granted after an earlier preview request is seen immediately (no stale profile)', async () => {
  const env = muxEnv()
  const db = { profiles: { is_premium: false, premium_until: null }, video_episodes: { id: 'ep', access_level: 'free', duration_sec: 600 }, video_sources: { video_url: 'https://stream.mux.com/testPlayback.m3u8', preview_url: null } }
  const dataCache = new Map()
  const nextPatchedFetch = async (url, init = {}) => {
    if (init.cache === 'no-store') return db[url]
    if (!dataCache.has(url)) dataCache.set(url, db[url])
    return dataCache.get(url)
  }
  const route = videoRoute(env, fakeCreateClient(nextPatchedFetch, { id: 'customer-5dbd9b56', email: 'viewer@example.com' }), nextPatchedFetch)
  const ask = () => route.GET({ headers: new Headers({ authorization: 'Bearer customer' }) }, { params: { episodeId: 'ep' } })

  const before = await ask()
  assert.equal(before.body.preview, true)
  assert.equal(before.body.viewer.membershipStatus, 'inactive')

  db.profiles = { is_premium: true, premium_until: '2099-01-08T06:13:19.592694' }
  const after = await ask()
  assert.equal(after.body.viewer.membershipStatus, 'active')
  assert.equal(after.body.viewer.premium, true)
  assert.equal(after.body.preview, false)
  const claims = JSON.parse(Buffer.from(after.body.token.split('.')[1], 'base64url'))
  assert.equal(claims.asset_end_time, undefined)
})

test('ordinary viewers still receive only the 4-minute 480p preview under the no-store client', async () => {
  const env = muxEnv()
  const rows = { profiles: { is_premium: false, premium_until: null }, video_episodes: { id: 'ep', access_level: 'free', duration_sec: 600 }, video_sources: { video_url: 'https://stream.mux.com/testPlayback.m3u8', preview_url: null } }
  const fetchImpl = async url => rows[url]
  const route = videoRoute(env, fakeCreateClient(fetchImpl, { id: 'ordinary', email: 'o@example.com' }), fetchImpl)
  const r = await route.GET({ headers: new Headers({ authorization: 'Bearer o' }) }, { params: { episodeId: 'ep' } })
  assert.equal(r.body.preview, true)
  const claims = JSON.parse(Buffer.from(r.body.token.split('.')[1], 'base64url'))
  assert.equal(claims.asset_end_time, 240)
  assert.equal(claims.max_resolution, '480p')
})
