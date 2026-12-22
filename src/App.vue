<script setup>
import { ref, shallowRef, computed, onMounted, watchEffect } from 'vue'
import { lang, setLang, t } from '@/i18n.js'
import iconUrl from '/icon.svg'
// Barra superior estándar del ecosistema: marca + volver + idioma + perfil +
// moneda de support en UN componente (CONVENCIONES §5). No se re-arma a mano.
import '@dotrino/topbar'
import { getIdentity } from '@/services/identity.js'
import { getReputation } from '@/services/reputation.js'
import { lookup, entryPointOf } from '@/services/ip.js'

// ---------- identidad (para el botón de perfil del topbar, §6.1) ----------
/** @type {import('vue').Ref<import('@dotrino/topbar').DotrinoTopbar | null>} */
const topbarRef = ref(null)
// shallowRef y no ref: un ref envuelve la instancia en un Proxy reactivo, y el puente
// con el iframe de la bóveda no sabe clonar un Proxy por postMessage.
/** @type {import('vue').ShallowRef<import('@dotrino/identity').Identity | null>} */
const identityInst = shallowRef(null)
/** @type {import('vue').ShallowRef<import('@dotrino/reputation').VaultReputation | null>} */
const reputationInst = shallowRef(null)

// identity/reputation son PROPIEDADES JS del Web Component (no atributos).
watchEffect(() => {
  const tb = topbarRef.value
  if (!tb) return
  tb.identity = identityInst.value ?? null
  tb.reputation = reputationInst.value ?? null
})

// El topbar es la fuente de verdad del idioma (persiste en 'dotrino.lang').
/** @param {CustomEvent<{ lang?: string }>} e */
function onLang (e) {
  const l = e?.detail?.lang
  if (l === 'es' || l === 'en') setLang(l)
}

// ---------- estado ----------
/** @typedef {{ downlink?: number, effectiveType?: string, saveData?: boolean }} NetInfo  navigator.connection */
/** @type {import('vue').Ref<Awaited<ReturnType<typeof lookup>> | null>} */
const found = ref(null)      // las IP y lo que diga el sitio (services/ip.js)
const entryPoint = ref('')   // centro de datos que atiende, p. ej. BOG
/** @type {import('vue').Ref<'loading' | 'ok' | 'error'>} */
const status = ref('loading')
/** @type {import('vue').Ref<NetInfo | null>} */
const conn = ref(null)       // navigator.connection
/** @type {import('vue').Ref<number | null>} */
const latency = ref(null)    // ms (mínimo medido)
/** @type {import('vue').Ref<string[] | 'masked' | 'none' | null>} */
const localIps = ref(null)   // array | 'masked' | 'none' | null(no probado)
const detectingLocal = ref(false)
const copiedKey = ref('')

const ips = computed(() => {
  const out = []
  if (found.value?.v4) out.push({ key: 'v4', fam: t('ipv4'), value: found.value.v4 })
  if (found.value?.v6) out.push({ key: 'v6', fam: t('ipv6'), value: found.value.v6 })
  return out
})

const countryName = computed(() => {
  const code = found.value?.edge.country
  if (!code) return ''
  try { return new Intl.DisplayNames([lang.value], { type: 'region' }).of(code) || code }
  catch { return code }
})
const flag = computed(() => {
  const code = found.value?.edge.country
  if (!code) return ''
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)))
})
const encryption = computed(() => {
  const { tls, http } = found.value?.edge || {}
  return [tls, http && `HTTP/${http}`].filter(Boolean).join(' · ')
})

const speed = computed(() => {
  if (!conn.value || !conn.value.downlink) return ''
  return `${conn.value.downlink} Mbps`
})

// ---------- IP pública (endpoints de Dotrino: cero terceros) ----------
async function loadIp () {
  status.value = 'loading'
  found.value = await lookup()
  status.value = ips.value.length ? 'ok' : 'error'
}

// ---------- latencia (RTT mínimo contra un asset de mismo origen) ----------
async function measureLatency () {
  latency.value = null
  const times = []
  for (let i = 0; i < 4; i++) {
    const start = performance.now()
    try {
      const res = await fetch(`/icon.svg?ts=${i}-${start}`, { cache: 'no-store' })
      entryPoint.value = entryPointOf(res.headers.get('x-amz-cf-pop'))
    } catch { return }
    times.push(performance.now() - start)
  }
  if (times.length) latency.value = Math.round(Math.min(...times))
}

// ---------- IP local (WebRTC, solo candidatos host; SIN STUN → sin terceros) ----------
async function detectLocal () {
  detectingLocal.value = true
  localIps.value = null
  const found = new Set()
  let masked = false
  try {
    const pc = new RTCPeerConnection() // sin iceServers → solo candidatos locales
    pc.createDataChannel('x')
    pc.onicecandidate = (e) => {
      if (!e.candidate) return
      const cand = e.candidate.candidate || ''
      const m = cand.match(/([0-9a-fA-F.:]+)\s+\d+\s+typ\s+host/) || cand.match(/(\d+\.\d+\.\d+\.\d+)/)
      const addr = m && m[1]
      if (!addr) return
      if (/\.local$/i.test(addr) || /\.local$/i.test(cand)) { masked = true; return }
      // Muestra las direcciones reales de la interfaz: IPv4 privada de LAN y/o la
      // IPv6 (que en IPv6, sin NAT, es la propia dirección del equipo).
      if (addr && addr !== '0.0.0.0') found.add(addr)
    }
    await pc.setLocalDescription(await pc.createOffer())
    await new Promise((r) => setTimeout(r, 1200))
    try { pc.close() } catch { /* noop */ }
  } catch { /* WebRTC no disponible */ }
  detectingLocal.value = false
  if (found.size) localIps.value = [...found]
  else localIps.value = masked ? 'masked' : 'none'
}

// ---------- acciones ----------
/** @param {{ key: string, value: string }} item */
async function copyVal (item) {
  try {
    await navigator.clipboard.writeText(item.value)
    copiedKey.value = item.key
    setTimeout(() => { if (copiedKey.value === item.key) copiedKey.value = '' }, 1400)
  } catch { /* sin permiso de portapapeles */ }
}
function refresh () { loadIp(); measureLatency() }

onMounted(async () => {
  refresh()
  const nav = /** @type {Navigator & { connection?: NetInfo, mozConnection?: NetInfo, webkitConnection?: NetInfo }} */ (navigator)
  const c = nav.connection || nav.mozConnection || nav.webkitConnection
  if (c) conn.value = c

  // Identidad del vault: alimenta el botón/tarjeta de perfil del topbar. Si el
  // vault no responde, el topbar simplemente no abre el perfil: la app sigue
  // funcionando igual (la IP no depende de la identidad).
  identityInst.value = await getIdentity()
  if (identityInst.value) {
    try { reputationInst.value = await getReputation() } catch (_) { /* sin reputación */ }
  }
})
</script>

<template>
  <!-- Barra superior estándar del ecosistema (§5): trae volver, idioma, perfil
       y la moneda de support. La app solo aporta su marca y sus acciones. -->
  <dotrino-topbar
    ref="topbarRef"
    class="topbar"
    brand-href="./"
    :lang="lang"
    profile theme
    support-href="https://ko-fi.com/dotrino"
    support-repo="imdotrino/dotrino-myip"
    support-discord="https://discord.gg/D648uq7cth"
    @dotrino-lang="onLang"
  >
    <span slot="brand" class="brand">
      <img :src="iconUrl" alt="" />
      <b>{{ t('appName') }}</b>
      <span>· {{ t('tagline') }}</span>
    </span>
    <div slot="end" class="topbar-actions">
      <dotrino-install
        class="install-btn"
        :lang="lang"
        style="--cc-install-color:var(--text);--cc-install-bg:var(--bg-elev);--cc-install-bg-hover:var(--bg-elev);--cc-install-radius:999px;--cc-install-pad:9px 15px;--cc-install-font-size:.9rem;--cc-install-accent:var(--accent);--cc-install-modal-bg:#161b22;--cc-install-modal-color:var(--text)"
      ></dotrino-install>
      <button class="btn btn-ghost" data-testid="refresh" @click="refresh">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" /></svg>
        {{ t('refresh') }}
      </button>
    </div>
  </dotrino-topbar>

  <main class="wrap">
    <!-- HÉROE: la IP pública -->
    <section class="hero">
      <span class="hero-label">{{ t('yourIp') }}</span>

      <div v-if="status === 'loading'" class="ip-big muted" data-testid="ip">{{ t('loading') }}</div>

      <div v-else-if="status === 'ok'" class="ip-stack" data-testid="ip">
        <div v-for="item in ips" :key="item.key" class="ip-line" :data-testid="'ip-' + item.key">
          <span class="fam-badge">{{ item.fam }}</span>
          <span class="ip-big">{{ item.value }}</span>
          <button class="btn btn-ghost btn-copy" :data-testid="'copy-' + item.key" :aria-label="t('copy')" @click="copyVal(item)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
            {{ copiedKey === item.key ? t('copied') : t('copy') }}
          </button>
        </div>
      </div>

      <div v-else class="ip-big muted err" data-testid="ip">
        {{ t('ipError') }}
      </div>
    </section>

    <!-- DETALLES de la conexión -->
    <section v-if="countryName || entryPoint || encryption" class="grid" data-testid="details">
      <div v-if="countryName" class="card">
        <span class="card-k">{{ t('country') }}</span>
        <span class="card-v">{{ flag }} {{ countryName }}</span>
      </div>
      <div v-if="entryPoint" class="card">
        <span class="card-k">{{ t('entryPoint') }}</span>
        <span class="card-v">{{ entryPoint }}</span>
        <span class="card-hint">{{ t('entryHint') }}</span>
      </div>
      <div v-if="encryption" class="card">
        <span class="card-k">{{ t('encryption') }}</span>
        <span class="card-v">{{ encryption }}</span>
      </div>
    </section>

    <!-- TU CONEXIÓN (client-side) -->
    <section class="grid">
      <div v-if="conn && conn.effectiveType" class="card">
        <span class="card-k">{{ t('connType') }}</span>
        <span class="card-v">{{ conn.effectiveType.toUpperCase() }}</span>
      </div>
      <div v-if="speed" class="card">
        <span class="card-k">{{ t('speed') }}</span>
        <span class="card-v">{{ speed }}</span>
      </div>
      <div class="card">
        <span class="card-k">{{ t('latency') }}</span>
        <span class="card-v">{{ latency == null ? '…' : latency + ' ms' }}</span>
      </div>
      <div v-if="conn && 'saveData' in conn" class="card">
        <span class="card-k">{{ t('dataSaver') }}</span>
        <span class="card-v">{{ conn.saveData ? t('on') : t('off') }}</span>
      </div>
    </section>

    <!-- RED LOCAL (WebRTC, sin terceros) -->
    <section class="panel">
      <h2>{{ t('localNet') }}</h2>
      <p class="panel-hint">{{ t('localHint') }}</p>
      <button class="btn btn-ghost" data-testid="detect-local" :disabled="detectingLocal" @click="detectLocal">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="14" width="20" height="8" rx="2" /><path d="M6 18h.01M12 6v4M8 4h8a2 2 0 0 1 2 2v4H6V6a2 2 0 0 1 2-2Z" /></svg>
        {{ detectingLocal ? t('detecting') : t('detectLocal') }}
      </button>
      <div v-if="Array.isArray(localIps)" class="ip-list" data-testid="local-ips">
        <code v-for="l in localIps" :key="l">{{ l }}</code>
      </div>
      <p v-else-if="localIps === 'masked'" class="panel-note">{{ t('localMasked') }}</p>
      <p v-else-if="localIps === 'none'" class="panel-note">{{ t('localNone') }}</p>
    </section>

    <p class="privacy">{{ t('privacyNote') }}</p>
  </main>
</template>
