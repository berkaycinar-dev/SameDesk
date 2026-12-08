import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

// themes.js temaları tembel yüklediği için kapasiteyi index.js'ten okuyamaz, ROOM_MAX'ı kullanır.
test('every theme in themes.js has ROOM_MAX rooms', () => {
  const themes = read('../src/rooms/themes.js')
  const max = Number(themes.match(/export const ROOM_MAX = (\d+)/)[1])
  const dirs = [...themes.matchAll(/import\('\.\/(\w+)'\)/g)].map((m) => m[1])
  assert.equal(dirs.length, 10)
  for (const dir of dirs) {
    const index = read(`../src/rooms/${dir}/index.js`)
    assert.equal(Number(index.match(/_MAX_CAPACITY = (\d+)/)[1]), max, dir)
    assert.match(index, new RegExp(`Room${max} }`), dir)
  }
})
