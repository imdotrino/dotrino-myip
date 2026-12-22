// DE DÓNDE SALE LA IP: solo de servicios de Dotrino. El navegador elige una familia (prefiere
// IPv6), así que se pregunta a un host solo-IPv4 y a uno solo-IPv6 (nginx de proxy1: devuelven la
// IP en texto plano, sin guardarla) y se ven las dos. Si no tienes una de las dos familias, esa
// petición falla y esa línea no sale.
//
// Antes se leía `/cdn-cgi/trace`, que lo pone Cloudflare: el sitio se sirve por CloudFront desde
// el 2026-12-05 y ahí esa ruta da 403.

export const IP4_URL = 'https://ipv4.dotrino.com/'
export const IP6_URL = 'https://ipv6.dotrino.com/'
/** Lo que ve la función de CloudFront que sirve el sitio (dotrino-forge, infra/router.js). */
export const EDGE_URL = '/_ip'

/** @typedef {{ country?: string, tls?: string, http?: string }} EdgeInfo */

/** @param {string} s @returns {'v4' | 'v6' | null} */
export function familyOf (s) {
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(s)) return s.split('.').every((n) => Number(n) <= 255) ? 'v4' : null
  return s.includes(':') && /^[0-9a-f:]+(\.[0-9.]+)?$/i.test(s) ? 'v6' : null
}

/**
 * @param {string} url
 * @param {'v4' | 'v6'} family
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<string>} '' si no se pudo
 */
async function readIp (url, family, fetchImpl) {
  try {
    const res = await fetchImpl(url, { cache: 'no-store' })
    const ip = res.ok ? (await res.text()).trim() : ''
    return familyOf(ip) === family ? ip : ''
  } catch { return '' }
}

/** @param {unknown} v */
const text = (v) => typeof v === 'string' ? v : ''

/**
 * País y cifrado, si el sitio los da. Sin eso la página funciona igual: son datos de más.
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<EdgeInfo & { ip?: string }>}
 */
async function readEdge (fetchImpl) {
  try {
    const res = await fetchImpl(EDGE_URL, { cache: 'no-store' })
    if (!res.ok) return {}
    const j = await res.json()
    return { ip: text(j?.ip), country: /^[A-Z]{2}$/.test(text(j?.country)) ? j.country : '', tls: text(j?.tls), http: text(j?.http) }
  } catch { return {} }
}

/**
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ v4: string, v6: string, edge: EdgeInfo }>} sin ninguna IP, nada contestó
 */
export async function lookup (fetchImpl = (...a) => fetch(...a)) {
  const [v4, v6, { ip = '', ...edge }] = await Promise.all([
    readIp(IP4_URL, 'v4', fetchImpl), readIp(IP6_URL, 'v6', fetchImpl), readEdge(fetchImpl)
  ])
  const family = familyOf(ip)
  return { v4: v4 || (family === 'v4' ? ip : ''), v6: v6 || (family === 'v6' ? ip : ''), edge }
}

/**
 * El centro de datos que te atiende, por su código de aeropuerto: `BOG51-P3` → `BOG`.
 * @param {string | null} pop  cabecera `x-amz-cf-pop` de cualquier archivo del sitio
 */
export const entryPointOf = (pop) => pop?.match(/^[A-Z]{3}(?=\d)/)?.[0] || ''
