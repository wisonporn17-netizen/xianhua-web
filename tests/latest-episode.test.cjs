const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

const lib = {}
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/series.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: lib, require: () => ({}) })
const ep = (id, ep_num, created_at, title = `ตอนที่ ${ep_num}`) => ({ id, ep_num, created_at, title })
const series = (id, video_episodes) => lib.mapSeries({ id, title: id, video_episodes })

test('series with the newest upload comes first, whatever order the series were created in', () => {
  const input = [series('Dao', [ep('d1', 1, '2026-12-08T14:21:29Z')]), series('RM', [ep('r204', 204, '2026-12-13T00:08:29Z')]), series('Ni', [ep('n1', 1, '2026-12-05T00:00:00Z'), ep('n171', 171, '2026-12-13T15:36:01Z')])]
  assert.deepEqual(Array.from(lib.byLatestUpload(input), s => s.id), ['Ni', 'RM', 'Dao'])
  assert.deepEqual(input.map(s => s.id), ['Dao', 'RM', 'Ni'])
})
test('latest episode follows upload time, not episode number', () => {
  assert.equal(lib.latestEpisode(series('RM', [ep('r203', 203, '2026-12-05T00:00:00Z'), ep('r195', 195, '2026-12-10T00:00:00Z')])).id, 'r195')
  assert.equal(lib.latestEpisode(series('empty', [])), null)
})
test('episode label uses the number in the title and falls back to ep_num', () => {
  const s = series('Ni', [ep('a', 2, '', 'ฝืนลิขิตฟ้า ตอนที่ 170 พากษ์ไทย'), ep('b', 5, '', 'บทพิเศษ')])
  assert.deepEqual(Array.from(s.episodes, lib.episodeLabel), ['ตอนที่ 170', 'ตอนที่ 5'])
})
test('home New row uses latest-upload order and shows the latest episode', () => {
  assert.match(fs.readFileSync('src/app/page.tsx', 'utf8'), /title="มาใหม่" items=\{byLatestUpload\(withVideo\)\.slice\(0, 12\)\} showLatest/)
})
