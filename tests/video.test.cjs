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
    exports, Buffer, URL, Headers, process: { env },
    require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name === 'server-only') return {}
      if (name === './bunnySource') return load('src/lib/bunnySource.ts')
      if (name === '@/lib/noStoreFetch' && !Object.hasOwn(mocks, name)) return { noStoreFetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) }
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
  const ep = options.episode === null ? null : { id: options.episodeId || 'test-ep', access_level: options.level || 'free', duration_sec: options.duration || 600 }
  const admin = {
    from(table) {
      calls.push(table)
      return {
        select() { return this }, eq() { return this },
        async single() {
          return { data: table === 'video_episodes' ? ep : table === 'profiles' ? options.profile || null : { video_url: options.source === undefined ? 'https://stream.mux.com/testPlayback.m3u8' : options.source, preview_url: options.previewUrl }, error: table === 'profiles' ? options.profileError : null }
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
    '@/lib/bunnyPlayback': load('src/lib/bunnyPlayback.ts', {}, config),
    '@/lib/membership': load('src/lib/membership.ts'),
    '@/lib/getSignedUrl': { async getSignedUrlStrict(url) { calls.push(['r2-url', url]); calls.push('r2-sign'); return options.r2Failure ? null : 'https://r2.test/signed' } },
  }, config)
  const response = await route.GET({ headers: new Headers(options.token ? { authorization: `Bearer ${options.token}` } : {}) }, { params: { episodeId: 'test-ep' } })
  assert.ok(response.headers['Cache-Control'].includes('no-store'))
  assert.equal(response.headers.Vary,'Authorization')
  return { ...response, calls }
}

test('unconfigured video API returns 503 without querying a database', async () => {
  const r = await video({ env: {} })
  assert.equal(r.status, 503)
  assert.equal(r.body.error, 'video_not_configured')
  assert.deepEqual(r.calls, [])
})
test('unknown episode returns 404', async () => assert.equal((await video({ episode: null })).status, 404))
test('anonymous Mux viewers receive a signed 4-minute 480p preview', async () => {
  const r = await video()
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'mux')
  assert.equal(decode(r.body.token).sub, 'testPlayback')
  assert.ok(decode(r.body.token).exp > Date.now() / 1000)
  assert.ok(!r.calls.includes('r2-sign'))
})
test('all legacy access levels now give anonymous users a server-limited preview', async () => {
  for (const level of ['free', 'member', 'premium']) {
    const r = await video({ level })
    assert.equal(r.status, 200)
    assert.equal(r.body.preview, true)
    assert.equal(r.body.previewSeconds, 240)
    assert.equal(r.body.maxResolution, '480p')
    const claims = decode(r.body.token)
    assert.equal(claims.max_resolution, '480p')
    assert.equal(claims.asset_start_time, 0)
    assert.equal(claims.asset_end_time, 240)
    assert.ok(claims.exp <= Date.now() / 1000 + 900)
  }
})
test('invalid session, ordinary login, and expired membership cannot obtain full playback', async () => {
  for (const profile of [null, { is_premium: false, premium_until: '2099-01-01' }, { is_premium: true, premium_until: '2020-01-01' }, { is_premium: true, premium_until: 'invalid' }]) {
    const r = await video({ token: 'valid', user: { id: 'member' }, profile })
    assert.equal(r.body.preview, true)
    assert.equal(decode(r.body.token).asset_end_time, 240)
  }
  const invalid = await video({ token: 'invalid' })
  assert.equal(invalid.status, 401)
  assert.equal(invalid.body.token, undefined)
})
test('membership lookup failure never silently downgrades a paid viewer to preview',async()=>{const r=await video({token:'valid',user:{id:'member'},profileError:{code:'connection_error'}});assert.equal(r.status,503);assert.equal(r.body.token,undefined)})
test('playback identity reports only the authenticated viewer and never exposes another account',async()=>{const anonymous=await video();assert.equal(anonymous.body.viewer.email,null);assert.equal(anonymous.body.viewer.signedIn,false);const ordinary=await video({token:'valid',user:{id:'member',email:'viewer@example.com'},profile:{is_premium:false}});assert.equal(ordinary.body.viewer.email,'viewer@example.com');assert.equal(ordinary.body.viewer.signedIn,true);assert.equal(ordinary.body.viewer.premium,false)})
test('premium token never outlives membership', async () => {
  const until = new Date(Date.now() + 600000).toISOString()
  const r = await video({ level: 'premium', token: 'valid', user: { id: 'member' }, profile: { is_premium: true, premium_until: until } })
  assert.equal(r.status, 200)
  assert.equal(r.body.preview, false)
  assert.equal(decode(r.body.token).asset_end_time, undefined)
  assert.equal(decode(r.body.token).max_resolution, undefined)
  assert.equal(decode(r.body.token).exp, Math.floor(Date.parse(until) / 1000))
})
test('admin can preview premium episodes', async () => assert.equal((await video({ level: 'premium', token: 'valid', user: { id: 'admin', email: 'wisonporn2517@gmail.com' } })).status, 200))
test('missing video and missing Mux key fail closed', async () => {
  assert.equal((await video({ source: null })).status, 404)
  const r = await video({ env: { ...env, MUX_SIGNING_PRIVATE_KEY: '' } })
  assert.equal(r.status, 502)
  assert.equal(r.body.error, 'sign_failed')
})
test('R2 anonymous preview uses only the separate physical clip', async () => {
  const r = await video({ source: 'https://r2.test/full.mp4', previewUrl: 'https://r2.test/preview.mp4' })
  assert.equal(r.status, 200)
  assert.equal(r.body.preview, true)
  assert.ok(r.calls.some(c => Array.isArray(c) && c[1] === 'https://r2.test/preview.mp4'))
  assert.ok(!r.calls.some(c => Array.isArray(c) && c[1] === 'https://r2.test/full.mp4'))
})
test('R2 missing or identical preview fails closed without signing the full source', async () => {
  for (const previewUrl of [null, '', 'https://r2.test/full.mp4']) {
    const r = await video({ source: 'https://r2.test/full.mp4', previewUrl })
    assert.equal(r.status, 402)
    assert.ok(!r.calls.includes('r2-sign'))
    assert.equal(r.body.url, undefined)
  }
})
test('R2 paid member receives full source, and signer failure never leaks its public URL', async () => {
  const paid = { token: 'valid', user: { id: 'member' }, profile: { is_premium: true, premium_until: '2099-01-01' }, source: 'https://r2.test/full.mp4' }
  const r = await video(paid)
  assert.equal(r.status, 200)
  assert.equal(r.body.preview, false)
  assert.ok(r.calls.some(c => Array.isArray(c) && c[1] === paid.source))
  const failed = await video({ ...paid, r2Failure: true })
  assert.equal(failed.status, 502)
  assert.equal(failed.body.url, undefined)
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

test('DRM preview playback retains its server-side time and quality limits', async () => {
  const r = await video({ env: drmEnv })
  assert.equal(r.status, 200)
  assert.equal(r.body.preview, true)
  assert.equal(decode(r.body.token).asset_end_time, 240)
  assert.equal(decode(r.body.token).max_resolution, '480p')
  assert.equal(decode(r.body.drmToken).aud, 'd')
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
  const free = await video({ env: drmEnv, source: 'https://r2.test/free.mp4', previewUrl: 'https://r2.test/preview.mp4' })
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

const bunnySource = 'https://player.mediadelivery.net/play/846246/39f8e2f6-bfcb-41b5-ba4f-4ecd4d5ce817'
test('Bunny admin normalization accepts embed options and discards old signatures', () => {
  const { normalizeVideoUrl, getBunnyVideo } = load('src/lib/bunnySource.ts')
  const canonical = bunnySource.replace('/play/', '/embed/')
  for (const host of ['player', 'iframe']) {
    assert.equal(normalizeVideoUrl(` ${canonical.replace('player.', host + '.')}?token=old&expires=1&autoplay=false `), canonical)
  }
  for (const source of [canonical.replace('https:', 'http:'), canonical.replace('.net/', '.net.evil.test/'), canonical.replace('player.', 'user:pass@player.'), canonical.replace('846246/', 'invalid/'), canonical.replace('.net/', '.net:444/')]) {
    assert.equal(getBunnyVideo(source), null)
    assert.throws(() => normalizeVideoUrl(source))
  }
  for (const source of ['https://stream.mux.com/id.m3u8', 'https://r2.test/video.mp4']) assert.equal(normalizeVideoUrl(source), source)
})
test('Bunny membership checks deny inactive/expired users and limit active tokens to membership expiry', async () => {
  const config = { ...env, BUNNY_STREAM_LIBRARY_ID: '846246', BUNNY_STREAM_TOKEN_KEY: 'test-key' }
  const options = { source: bunnySource + '?autoplay=false', level: 'premium', env: config, token: 'member', user: { id: 'member-id', email: 'member@test.invalid' } }
  for (const profile of [null, { is_premium: false, premium_until: '2099-01-01' }, { is_premium: true, premium_until: '2000-01-01' }]) {
    const r = await video({ ...options, profile })
    assert.equal(r.status, 402)
    assert.equal(r.body.embedUrl, undefined)
    assert.ok(!r.calls.includes('r2-sign'))
  }
  const premium_until = new Date(Date.now() + 300000).toISOString()
  const r = await video({ ...options, profile: { is_premium: true, premium_until } })
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'bunny')
  assert.equal(Number(new URL(r.body.embedUrl).searchParams.get('expires')), Math.floor(Date.parse(premium_until) / 1000))
  assert.ok(r.calls.includes('profiles'))
  assert.ok(!r.calls.includes('r2-sign'))
})
test('Bunny nonmembers can only receive a separate R2 preview', async () => {
  const r = await video({ source: bunnySource, previewUrl: 'https://r2.test/preview.mp4' })
  assert.equal(r.status, 200)
  assert.equal(r.body.preview, true)
  assert.equal(r.body.embedUrl, undefined)
  assert.deepEqual(r.calls.find(call => Array.isArray(call)), ['r2-url', 'https://r2.test/preview.mp4'])
})
test('stored Bunny play URL with expired query credentials is re-signed instead of sent to R2', async () => {
  const r = await video({
    source: bunnySource + '?token=expired&expires=1', level: 'premium',
    env: { ...env, BUNNY_STREAM_LIBRARY_ID: '846246', BUNNY_STREAM_TOKEN_KEY: 'test-key' },
    token: 'admin', user: { email: 'wisonporn2517@gmail.com', id: 'admin' },
  })
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'bunny')
  const url = new URL(r.body.embedUrl)
  assert.ok(Number(url.searchParams.get('expires')) > Date.now() / 1000)
  assert.notEqual(url.searchParams.get('token'), 'expired')
  assert.ok(!r.calls.includes('r2-sign'))
})
test('Bunny denies full source to anonymous viewers without a physical preview', async () => {
  const r = await video({ source: bunnySource })
  assert.equal(r.status, 402)
  assert.equal(r.body.embedUrl, undefined)
})
test('Bunny fails closed when token signing configuration is missing', async () => {
  const r = await video({ source: bunnySource, token: 'admin', user: { email: 'wisonporn2517@gmail.com', id: 'admin' } })
  assert.equal(r.status, 503)
  assert.equal(r.body.error, 'bunny_not_configured')
})
test('Bunny signs an embed only for entitled viewers and the configured library', async () => {
  const config = { ...env, BUNNY_STREAM_LIBRARY_ID: '846246', BUNNY_STREAM_TOKEN_KEY: 'test-key' }
  const r = await video({ source: bunnySource, env: config, token: 'admin', user: { email: 'wisonporn2517@gmail.com', id: 'admin' } })
  assert.equal(r.status, 200)
  assert.equal(r.body.provider, 'bunny')
  assert.equal(r.body.preview, false)
  const u = new URL(r.body.embedUrl)
  assert.equal(u.hostname, 'player.mediadelivery.net')
  assert.equal(u.searchParams.get('token'), crypto.createHash('sha256').update('test-key39f8e2f6-bfcb-41b5-ba4f-4ecd4d5ce817' + u.searchParams.get('expires')).digest('hex'))
  assert.ok(!r.body.embedUrl.includes('test-key'))
  const b = load('src/lib/bunnyPlayback.ts', {}, config)
  assert.equal(b.getBunnyVideo('https://player.mediadelivery.net.evil.test/play/846246/39f8e2f6-bfcb-41b5-ba4f-4ecd4d5ce817'), null)
  assert.throws(() => b.signBunnyEmbed({ libraryId: '9', videoId: 'test' }, 2000000000))
})

test('copyright-blocked Mux episodes return 451 to everyone until their link is replaced', async () => {
  const member = { token: 'valid', user: { id: 'member' }, profile: { is_premium: true, premium_until: '2999-01-01T00:00:00Z' } }
  for (const episodeId of ['Dao001-ep1', 'Ni001-ep2', 'Ni001-ep171']) {
    for (const viewer of [{}, member]) {
      const result = await video({ episodeId, ...viewer })
      assert.equal(result.status, 451)
      assert.equal(result.body.error, 'copyright_unavailable')
      assert.equal(result.body.token, undefined)
    }
  }
  assert.notEqual((await video({ episodeId: 'Dao001-ep1', source: 'https://cdn.test/full.mp4' })).status, 451)
  assert.notEqual((await video({ episodeId: 'Dao001-ep2' })).status, 451)
})
