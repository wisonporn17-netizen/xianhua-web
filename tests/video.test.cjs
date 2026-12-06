const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const ts = require('typescript')

// Compile the actual server modules with isolated env and mocked external services.
// Tests never connect to Supabase, Mux, R2, or the production database.
function load(relativePath, mocks = {}, env = {}) {
  const source = readFileSync(resolve(__dirname, '..', relativePath), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const exports = {}
  vm.runInNewContext(outputText, {
    exports, Buffer, process: { env },
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name === 'server-only') return {}
      if (name === 'node:crypto') return crypto
      throw new Error(`Unexpected dependency: ${name}`)
    },
  }, { filename: relativePath })
  return exports
}

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const env = {
  NEXT_PUBLIC_SUPABASE_URL: 'https://test.invalid',
  SUPABASE_SERVICE_KEY: 'test-service-key',
  MUX_SIGNING_KEY_ID: 'test-signing-key',
  MUX_SIGNING_PRIVATE_KEY: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
}
const mux = (config = env) => load('src/lib/muxPlayback.ts', {}, config)
const decode = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'))

test('Mux URL parser accepts only canonical Mux playback URLs', () => {
  const { getMuxPlaybackId } = mux()
  assert.equal(getMuxPlaybackId(' https://stream.mux.com/abc_123-XYZ.m3u8 '), 'abc_123-XYZ')
  for (const url of ['https://example.com/a.mp4', 'https://stream.mux.com.evil.test/a.m3u8', 'http://stream.mux.com/a.m3u8', 'https://stream.mux.com/a.m3u8?token=x', 'https://stream.mux.com/.m3u8']) {
    assert.equal(getMuxPlaybackId(url), null)
  }
})

test('Mux token has a valid RSA signature and the expected claims', () => {
  const token = mux().signMuxPlayback('playback-123', 2000000000)
  const [header, payload, signature] = token.split('.')
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'RS256', typ: 'JWT', kid: 'test-signing-key' })
  assert.deepEqual(decode(token), { kid: 'test-signing-key', sub: 'playback-123', aud: 'v', exp: 2000000000 })
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')))
})

test('Mux signing rejects missing or invalid credentials', () => {
  assert.throws(() => mux({}).signMuxPlayback('abc', 2000000000), /configuration is missing/)
  assert.throws(() => mux({ ...env, MUX_SIGNING_PRIVATE_KEY: 'invalid' }).signMuxPlayback('abc', 2000000000))
})

async function video(options = {}) {
  const calls = []
  const ep = options.episode === null ? null : { id: 'test-ep', access_level: options.level || 'free', duration_sec: options.duration || 600 }
  const admin = {
    from(table) {
      calls.push(table)
      return {
        select() { return this }, eq() { return this },
        async single() {
          return { data: table === 'video_episodes' ? ep : table === 'profiles' ? options.profile || null : { video_url: options.source === undefined ? 'https://stream.mux.com/testPlayback.m3u8' : options.source } }
        },
      }
    },
    auth: { async getUser() { return { data: { user: options.user || null } } } },
  }
  const config = options.env || env
  const route = load('src/app/api/video/[episodeId]/route.ts', {
    'next/server': { NextResponse: { json(body, init) { return { body, ...init } } } },
    '@supabase/supabase-js': { createClient() { return admin } },
    '@/lib/muxPlayback': mux(config),
    '@/lib/getSignedUrl': { async getSignedUrlStrict() { calls.push('r2-sign'); return options.r2Failure ? null : 'https://r2.test/signed' } },
  }, config)
  const response = await route.GET({ headers: new Headers(options.token ? { authorization: `Bearer ${options.token}` } : {}) }, { params: { episodeId: 'test-ep' } })
  assert.equal(response.headers['Cache-Control'], 'no-store')
  return { ...response, calls }
}

test('unconfigured video API returns 503 without querying a database', async () => {
  const r = await video({ env: {} })
  assert.equal(r.status, 503)
  assert.equal(r.body.error, 'video_not_configured')
  assert.deepEqual(r.calls, [])
})
test('unknown episode returns 404', async () => assert.equal((await video({ episode: null })).status, 404))
test('free Mux episode returns a signed token without login', async () => {
  const r = await video()
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'mux')
  assert.equal(decode(r.body.token).sub, 'testPlayback')
  assert.ok(decode(r.body.token).exp > Date.now() / 1000)
  assert.ok(!r.calls.includes('r2-sign'))
})
test('member and premium episodes reject anonymous users before reading sources', async () => {
  for (const level of ['member', 'premium']) {
    const r = await video({ level })
    assert.equal(r.status, 401)
    assert.ok(!r.calls.includes('video_sources'))
  }
})
test('invalid login token is rejected', async () => assert.equal((await video({ level: 'member', token: 'invalid' })).status, 401))
test('logged in member can watch member episodes', async () => assert.equal((await video({ level: 'member', token: 'valid', user: { id: 'member' } })).status, 200))
test('premium episodes reject absent, disabled, expired, or invalid membership', async () => {
  for (const profile of [null, { is_premium: false, premium_until: '2099-01-01' }, { is_premium: true, premium_until: '2020-01-01' }, { is_premium: true, premium_until: 'invalid' }]) {
    const r = await video({ level: 'premium', token: 'valid', user: { id: 'member' }, profile })
    assert.equal(r.status, 403)
    assert.ok(!r.calls.includes('video_sources'))
  }
})
test('premium token never outlives membership', async () => {
  const until = new Date(Date.now() + 600000).toISOString()
  const r = await video({ level: 'premium', token: 'valid', user: { id: 'member' }, profile: { is_premium: true, premium_until: until } })
  assert.equal(r.status, 200)
  assert.equal(decode(r.body.token).exp, Math.floor(Date.parse(until) / 1000))
})
test('admin can preview premium episodes', async () => assert.equal((await video({ level: 'premium', token: 'valid', user: { id: 'admin', email: 'wisonporn2517@gmail.com' } })).status, 200))
test('missing video and missing Mux key fail closed', async () => {
  assert.equal((await video({ source: null })).status, 404)
  const r = await video({ env: { ...env, MUX_SIGNING_PRIVATE_KEY: '' } })
  assert.equal(r.status, 502)
  assert.equal(r.body.error, 'sign_failed')
})
test('existing R2 episodes still use the R2 signer and fail closed on signing error', async () => {
  const r = await video({ source: 'https://r2.test/episode.mp4' })
  assert.equal(r.status, 200)
  assert.equal(r.body.url, 'https://r2.test/signed')
  assert.ok(r.calls.includes('r2-sign'))
  assert.equal((await video({ source: 'https://r2.test/episode.mp4', r2Failure: true })).status, 502)
})

const drmEnv = { ...env, MUX_DRM_PLAYBACK_IDS: ' otherPlayback, testPlayback ', MUX_REQUIRE_DRM_FOR_PREMIUM: 'true' }
const premiumViewer = {
  level: 'premium', token: 'valid', user: { id: 'member' },
  profile: { is_premium: true, premium_until: new Date(Date.now() + 600000).toISOString() },
}

test('DRM license token has aud=d and a valid RSA signature without offline access', () => {
  const token = mux().signMuxDrmLicense('drm-playback', 2000000000)
  const [header, payload, signature] = token.split('.')
  assert.deepEqual(decode(token), { kid: 'test-signing-key', sub: 'drm-playback', aud: 'd', exp: 2000000000 })
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url')))
  assert.equal(decode(token).offline, undefined)
})

test('DRM ID configuration uses exact IDs and ignores whitespace', () => {
  const m = mux(drmEnv)
  assert.equal(m.isMuxDrmPlayback('testPlayback'), true)
  assert.equal(m.isMuxDrmPlayback('testPlay'), false)
  assert.equal(mux().isMuxDrmPlayback('testPlayback'), false)
})

test('authorized DRM playback returns separate playback and license tokens capped at membership expiry', async () => {
  const r = await video({ ...premiumViewer, env: drmEnv })
  assert.equal(r.status, 200)
  const playback = decode(r.body.token), license = decode(r.body.drmToken)
  assert.equal(playback.aud, 'v')
  assert.equal(license.aud, 'd')
  assert.equal(license.sub, playback.sub)
  assert.equal(license.exp, playback.exp)
  assert.equal(license.exp, Math.floor(Date.parse(premiumViewer.profile.premium_until) / 1000))
  assert.equal(r.body.url, undefined)
  assert.ok(!r.calls.includes('r2-sign'))
})

test('DRM does not issue tokens to anonymous or expired premium users', async () => {
  const anonymous = await video({ env: drmEnv, level: 'premium' })
  const expired = await video({ ...premiumViewer, env: drmEnv, profile: { is_premium: true, premium_until: '2020-01-01' } })
  assert.equal(anonymous.status, 401)
  assert.equal(expired.status, 403)
  for (const r of [anonymous, expired]) {
    assert.equal(r.body.token, undefined)
    assert.equal(r.body.drmToken, undefined)
    assert.ok(!r.calls.includes('video_sources'))
  }
})

test('strict premium DRM rejects both unlisted Mux and legacy R2 sources without fallback', async () => {
  for (const source of ['https://stream.mux.com/unsignedPlayback.m3u8', 'https://r2.test/episode.mp4']) {
    const r = await video({ ...premiumViewer, env: drmEnv, source })
    assert.equal(r.status, 503)
    assert.equal(r.body.error, 'drm_required')
    assert.equal(r.body.token, undefined)
    assert.equal(r.body.url, undefined)
    assert.ok(!r.calls.includes('r2-sign'))
  }
})

test('strict premium DRM also applies to admin previews', async () => {
  const r = await video({ level: 'premium', token: 'valid', user: { id: 'admin', email: 'wisonporn2517@gmail.com' }, env: drmEnv, source: 'https://r2.test/episode.mp4' })
  assert.equal(r.status, 503)
  assert.equal(r.body.error, 'drm_required')
})

test('DRM signing failure never returns an unprotected fallback', async () => {
  const r = await video({ ...premiumViewer, env: { ...drmEnv, MUX_SIGNING_PRIVATE_KEY: '' } })
  assert.equal(r.status, 502)
  assert.equal(r.body.drmToken, undefined)
  assert.equal(r.body.url, undefined)
  assert.ok(!r.calls.includes('r2-sign'))
})

test('standard signed Mux and free R2 playback remain compatible', async () => {
  const signed = await video()
  assert.equal(signed.status, 200)
  assert.equal(signed.body.drmToken, undefined)
  const free = await video({ env: drmEnv, source: 'https://r2.test/free.mp4' })
  assert.equal(free.status, 200)
  assert.equal(free.body.url, 'https://r2.test/signed')
})

function preview(host, config) {
  const jsx = (type, props) => ({ type, props })
  return load('src/app/local/mux-preview/page.tsx', {
    'next/headers': { headers: () => new Headers({ host }) },
    'next/navigation': { notFound() { throw new Error('not_found') } },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/components/VideoPlayer': { default: 'VideoPlayer' },
    '@/lib/muxPlayback': mux(config),
  }, config).default()
}

test('local Mux preview is unavailable in production even on localhost', () => {
  assert.throws(() => preview('127.0.0.1:3100', { ...env, NODE_ENV: 'production', MUX_PREVIEW_PLAYBACK_ID: 'testPlayback' }), /not_found/)
})

test('local Mux preview rejects external hosts and missing IDs', () => {
  const config = { ...env, NODE_ENV: 'development', MUX_PREVIEW_PLAYBACK_ID: 'testPlayback' }
  for (const host of ['example.com', 'localhost.evil.test', '127.0.0.1.evil.test']) {
    assert.throws(() => preview(host, config), /not_found/)
  }
  assert.throws(() => preview('localhost:3100', { ...config, MUX_PREVIEW_PLAYBACK_ID: '' }), /not_found/)
})

test('local preview supplies only a short-lived playback token to the player', () => {
  const page = preview('127.0.0.1:3100', { ...env, NODE_ENV: 'development', MUX_PREVIEW_PLAYBACK_ID: 'testPlayback' })
  const source = page.props.children[2].props.previewMuxSource
  assert.equal(source.playbackId, 'testPlayback')
  assert.equal(decode(source.token).aud, 'v')
  assert.ok(decode(source.token).exp <= Math.floor(Date.now() / 1000) + 3600)
  assert.equal(source.drmToken, undefined)
})
