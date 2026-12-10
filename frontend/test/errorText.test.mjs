import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ApiError, ERROR_TEXT, errorText } from '../src/site/api.js'

test('known server codes read in Turkish, not the server detail', () => {
  assert.equal(errorText(new ApiError(404, 'NOT_FOUND', 'Not found.')), ERROR_TEXT.NOT_FOUND)
  assert.equal(errorText(new ApiError(409, 'EMAIL_TAKEN', 'This email is already registered.')), ERROR_TEXT.EMAIL_TAKEN)
  assert.equal(errorText(new ApiError(429, 'RATE_LIMITED', 'Too many requests')), ERROR_TEXT.RATE_LIMITED)
})

test('an unknown code gives the fallback, never the server detail', () => {
  assert.equal(errorText(new ApiError(500, 'HTTP_500', 'Internal server error'), 'Kaydedilemedi.'), 'Kaydedilemedi.')
  assert.equal(errorText(new ApiError(400, 'SOMETHING_NEW', 'English text'), ''), '')
  assert.equal(errorText(new Error('boom'), 'Olmadı.'), 'Olmadı.')
})

test('network and waking errors keep their own text (the waking strip matches it)', () => {
  assert.equal(errorText(new ApiError(0, 'NETWORK', 'Sunucuya ulaşılamadı.'), 'x'), 'Sunucuya ulaşılamadı.')
  assert.equal(errorText(new ApiError(503, 'HTTP_503', 'Sunucu uyanıyor'), 'x'), 'Sunucu uyanıyor')
})

test('every table entry is Turkish text, not empty', () => {
  for (const [code, text] of Object.entries(ERROR_TEXT)) assert.ok(text && /^[A-ZÇĞİÖŞÜ]/.test(text), code)
})
