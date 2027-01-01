import { test } from 'node:test'
import assert from 'node:assert/strict'
import { visitorAddress } from './limits.js'

test('the address header is believed only from a tunnel or from Render', () => {
  const headers = { 'cf-connecting-ip': '203.0.113.5' }
  assert.equal(visitorAddress({ address: '127.0.0.1', headers }, false), '203.0.113.5')
  assert.equal(visitorAddress({ address: '10.0.0.7', headers }, false), '10.0.0.7')
  assert.equal(visitorAddress({ address: '10.0.0.7', headers }, true), '203.0.113.5')
  assert.equal(visitorAddress({ address: '10.0.0.7', headers: {} }, true), '10.0.0.7')

  // A tunnel that is not Cloudflare passes a faked header through, next to the address it adds itself.
  const faked = { 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '198.51.100.9, 203.0.113.5' }
  assert.equal(visitorAddress({ address: '::1', headers: faked }, false), '203.0.113.5')
})
