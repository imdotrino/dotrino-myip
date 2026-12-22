import test from 'node:test'
import assert from 'node:assert/strict'
import { lookup, familyOf, entryPointOf, IP4_URL, IP6_URL, EDGE_URL } from '../src/services/ip.js'

const V4 = '203.0.113.7'
const V6 = '2001:db8::7'
/** Una red de mentira: lo que no está en `routes` falla, como un host de una familia que no tienes. */
const net = (routes, asked = []) => async (url) => {
  asked.push(url)
  if (!(url in routes)) throw new TypeError('Failed to fetch')
  const r = routes[url]
  return typeof r === 'number' ? new Response('<Error/>', { status: r }) : new Response(r)
}

test('las dos familias, y solo se pregunta a Dotrino', async () => {
  const asked = []
  const r = await lookup(net({ [IP4_URL]: V4 + '\n', [IP6_URL]: V6 }, asked))
  assert.deepEqual([r.v4, r.v6], [V4, V6])
  for (const u of asked) assert.match(u, /^(\/|https:\/\/ipv[46]\.dotrino\.com\/)/)
})

test('sin IPv6, y con el sitio contestando 403 a /_ip (como hoy): la IPv4 sale igual', async () => {
  assert.deepEqual(await lookup(net({ [IP4_URL]: V4, [EDGE_URL]: 403 })), { v4: V4, v6: '', edge: {} })
})

test('una página HTML donde se esperaba la IP o el JSON no se enseña como dato', async () => {
  const html = '<!doctype html><title>x</title>'
  assert.deepEqual(await lookup(net({ [IP4_URL]: html, [IP6_URL]: html, [EDGE_URL]: html })), { v4: '', v6: '', edge: {} })
})

test('/_ip añade país y cifrado, y su IP rellena la familia que falte', async () => {
  const edge = JSON.stringify({ ip: V6, country: 'EC', tls: 'TLSv1.3', http: '3.0' })
  assert.deepEqual(await lookup(net({ [IP4_URL]: V4, [EDGE_URL]: edge })), { v4: V4, v6: V6, edge: { country: 'EC', tls: 'TLSv1.3', http: '3.0' } })
})

test('familia y punto de entrada', () => {
  assert.equal(familyOf('999.1.1.1'), null)
  assert.equal(familyOf('::ffff:1.2.3.4'), 'v6')
  assert.equal(entryPointOf('BOG51-P3'), 'BOG')
  assert.equal(entryPointOf(null), '')
})
