export interface InitProgress {
  stage: string;
  loaded: number;
  total: number;
}

export type ChunkCb = (delta: number, totalDelta: number) => void;

export function withTrailingSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}

export function resolveCacheKey(path: string): string {
  const origin = typeof self !== 'undefined' ? self.location?.origin : undefined;
  if (origin && origin !== 'null') {
    return new URL(path, origin).href;
  }
  return path;
}

export async function fetchCached(
  cacheName: string,
  cachePath: string,
  fetchUrl: string,
  useCache: boolean,
  onChunk?: ChunkCb,
): Promise<Uint8Array> {
  const cache =
    useCache && typeof caches !== 'undefined' ? await caches.open(cacheName) : null;
  const cacheKey = cache ? resolveCacheKey(cachePath) : '';
  let resp = cache ? await cache.match(cacheKey) : undefined;
  if (!resp) {
    const netResp = await fetch(fetchUrl);
    if (!netResp.ok) throw new Error(`HTTP ${netResp.status} for ${fetchUrl}`);
    if (cache) await cache.put(cacheKey, netResp.clone());
    resp = netResp;
  }

  if (!onChunk || !resp.body || fetchUrl.startsWith('file:')) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    onChunk?.(buf.byteLength, buf.byteLength);
    return buf;
  }

  const lenHeader = resp.headers.get('content-length');
  const expected = lenHeader ? Number(lenHeader) : 0;
  if (expected > 0) onChunk(0, expected);

  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onChunk(value.byteLength, 0);
  }
  if (expected === 0) onChunk(0, loaded);

  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
  // Some servers (e.g. vite preview) send Content-Encoding: gzip on .gz files,
  // so fetch() already decompressed them; GitHub Pages serves raw gzip bytes.
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const ds = new DecompressionStream('gzip');
  const stream = new Response(bytes as BufferSource).body!.pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
