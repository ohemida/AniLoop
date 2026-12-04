// Sealed media links for ranked play. The browser only ever sees `/media/<token>`: the token is the
// AES-GCM–encrypted image request (source URL, size, blur, zoom crop), so neither the original URL nor
// the anime behind it can be read from the page, the Network tab or "open image in new tab". The Edge
// Function opens the token, asks wsrv.nl for the cropped/blurred/resized image and streams only that back.
const encoder = new TextEncoder(),
  decoder = new TextDecoder();
const ALLOWED_SOURCES = /^https:\/\/(image\.tmdb\.org|s4\.anilist\.co)\//;
// Zoom crops are cut from a 1920×1080 copy of the still so even a 4× crop keeps some detail.
const ZOOM_WIDTH = 1920,
  ZOOM_HEIGHT = 1080;
export const MEDIA_KEY = '__media';
/** Placeholder a view puts where a sealed media link belongs; sealMediaLinks() replaces it before sending. */
export const mediaRef = (spec) => ({[MEDIA_KEY]: spec});

const keyCache = new Map();
async function keys(secret) {
  if (!keyCache.has(secret))
    keyCache.set(
      secret,
      (async () => {
        const base = await crypto.subtle.importKey(
          'raw',
          encoder.encode(secret),
          {name: 'HMAC', hash: 'SHA-256'},
          false,
          ['sign'],
        );
        const derive = async (label) => new Uint8Array(await crypto.subtle.sign('HMAC', base, encoder.encode(label)));
        const [aesRaw, ivRaw] = await Promise.all([derive('aniloop-media-aes-v1'), derive('aniloop-media-iv-v1')]);
        return {
          aes: await crypto.subtle.importKey('raw', aesRaw, {name: 'AES-GCM'}, false, ['encrypt', 'decrypt']),
          iv: await crypto.subtle.importKey('raw', ivRaw, {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']),
        };
      })(),
    );
  return keyCache.get(secret);
}
const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromBase64url = (text) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Encrypts a media request. The same request always gives the same token, so browsers can cache it. */
export async function sealMedia(secret, spec) {
  const {aes, iv: ivKey} = await keys(secret),
    plain = encoder.encode(JSON.stringify(spec));
  const iv = new Uint8Array(await crypto.subtle.sign('HMAC', ivKey, plain)).slice(0, 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, aes, plain));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return base64url(out);
}
/** Returns the media request inside a token, or null if it was not made by this server. */
export async function openMedia(secret, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{30,2000}$/.test(token)) return null;
  try {
    const {aes} = await keys(secret),
      bytes = fromBase64url(token);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: bytes.slice(0, 12)}, aes, bytes.slice(12));
    const spec = JSON.parse(decoder.decode(plain));
    return ALLOWED_SOURCES.test(spec?.u || '') ? spec : null;
  } catch {
    return null;
  }
}
/** Replaces every mediaRef() placeholder in a response with its `/media/<token>` path. */
export async function sealMediaLinks(secret, value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return Promise.all(value.map((item) => sealMediaLinks(secret, item)));
  if (MEDIA_KEY in value) return '/media/' + (await sealMedia(secret, value[MEDIA_KEY]));
  const entries = await Promise.all(
    Object.entries(value).map(async ([key, item]) => [key, await sealMediaLinks(secret, item)]),
  );
  return Object.fromEntries(entries);
}
const ANILIST = /^https:\/\/s4\.anilist\.co\//;
/**
 * Where the server fetches a media spec from. wsrv.nl refuses AniList URLs, so AniList images are fetched
 * directly; when one must be blurred or resized, wsrv gets a server-only sealed `raw` link to this function
 * instead (it accepts our domain). The browser never sees that raw link.
 */
export async function upstreamFor(spec, {secret, publicUrl = ''} = {}) {
  if (spec.raw) return spec.u;
  if (!ANILIST.test(spec.u)) return upstreamUrl(spec);
  if (!spec.blur || !publicUrl) return spec.u;
  return upstreamUrl(
    spec,
    publicUrl.replace(/\/$/, '') + '/media/' + (await sealMedia(secret, {u: spec.u, raw: true})),
  );
}
/** The wsrv.nl request that produces the image for a media spec (optionally from another source URL). */
export function upstreamUrl(spec, from = spec.u) {
  const params = new URLSearchParams();
  let source = from;
  if (spec.crop) {
    // Same window the CSS zoom shows: scaling by s around point P keeps P fixed, so the visible part starts
    // at P × (1 − 1/s) and is 1/s of the image wide.
    const [x, y, scale] = spec.crop;
    source = source.replace('/t/p/w1280/', '/t/p/original/');
    const cw = Math.round(ZOOM_WIDTH / scale),
      ch = Math.round(ZOOM_HEIGHT / scale);
    params.set('w', String(ZOOM_WIDTH));
    params.set('h', String(ZOOM_HEIGHT));
    params.set('fit', 'cover');
    params.set('cx', String(Math.round((x / 100) * ZOOM_WIDTH * (1 - 1 / scale))));
    params.set('cy', String(Math.round((y / 100) * ZOOM_HEIGHT * (1 - 1 / scale))));
    params.set('cw', String(cw));
    params.set('ch', String(ch));
  } else {
    params.set('w', String(spec.w || 960));
    params.set('we', '');
  }
  if (spec.blur) params.set('blur', String(spec.blur));
  params.set('output', 'webp');
  params.set('q', '76');
  return 'https://wsrv.nl/?url=' + encodeURIComponent(source) + '&' + params.toString().replace('we=', 'we');
}
/** Serves one sealed image. Errors return a small status without revealing the source. */
export async function mediaResponse(secret, token, fetcher = fetch, {publicUrl = ''} = {}) {
  const spec = await openMedia(secret, token);
  if (!spec) return new Response('Unknown media.', {status: 404, headers: {'Access-Control-Allow-Origin': '*'}});
  let upstream;
  try {
    upstream = await fetcher(await upstreamFor(spec, {secret, publicUrl}), {signal: AbortSignal.timeout(10000)});
  } catch {
    upstream = null;
  }
  if (!upstream?.ok)
    return new Response('Media is unavailable right now.', {
      status: 502,
      headers: {'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store'},
    });
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'image/webp',
      'Cache-Control': 'public, max-age=604800, immutable',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
