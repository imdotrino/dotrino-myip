# Mi IP — Dotrino

Muestra tu **IP pública** (IPv4 e IPv6) al instante, junto con los datos de tu
conexión: punto de entrada a la red, tipo de conexión y latencia.
También detecta la IP de tu equipo en la **red local**.

Todo se calcula contra la propia infraestructura de Dotrino: ni un servicio de
terceros ni un solo script ajeno.

PWA instalable. Bilingüe (es/en).

## Stack

Vite + Vue 3 + `vite-plugin-pwa`. Pilares: `@dotrino/identity`,
`@dotrino/reputation`, `@dotrino/topbar`, `@dotrino/install`.

## Desarrollo

```sh
npm install
npm run dev        # http://localhost:3140
npm run build      # → dist/
npm run type-check
npm test
```

## De dónde sale la IP

`src/services/ip.js`: `https://ipv4.dotrino.com/` (solo registro A) y
`https://ipv6.dotrino.com/` (solo AAAA), en el nginx de proxy1, devuelven tu IP en
texto plano. El punto de entrada sale de la cabecera `x-amz-cf-pop` de CloudFront.
`/_ip`, de la función de CloudFront (`dotrino-forge/infra/router.js`), es opcional:
añade país y cifrado si la distribución le pasa esas cabeceras.

## Deploy

La forja (`dotrino-forge`) construye `dist/` y lo publica en
**`https://myip.dotrino.com/`** con cada push a `main`.

## Privacidad

Tu IP se te muestra a ti y no se guarda en ninguna parte. No hay servicios de
geolocalización de terceros. Analítica cookieless autohospedada (GoatCounter),
agregada y sin datos personales.

## Licencia

MIT — © Dotrino
