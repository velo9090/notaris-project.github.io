/**
 * Cloudflare Worker Proxy Alternatif untuk Sinkronisasi GitHub Aman.
 * Simpan GITHUB_TOKEN sebagai Worker Secret (wrangler secret put GITHUB_TOKEN).
 */

const ALLOWED_SLICES = new Set([
  'meta',
  'ppat_masuk',
  'ppat_siap',
  'ppat_diproses',
  'ppat_selesai',
  'pembayaran',
  'notaris',
  'skmht'
]);

const SLICE_PATHS = {
  meta: 'data/meta.json',
  ppat_masuk: 'data/ppat-masuk.json',
  ppat_siap: 'data/ppat-siap.json',
  ppat_diproses: 'data/ppat-diproses.json',
  ppat_selesai: 'data/ppat-selesai.json',
  pembayaran: 'data/pembayaran.json',
  notaris: 'data/notaris.json',
  skmht: 'data/skmht.json'
};

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64Utf8(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,X-Sync-Key',
    'Content-Type': 'application/json'
  };
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
    'User-Agent': 'SiNotaris-Sync-Worker'
  };
}

async function putGitHubFile({ owner, repo, branch, token, path, contentObj, message }) {
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
  const content = toBase64Utf8(JSON.stringify(contentObj, null, 2) + '\n');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let sha = '';
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`, {
      headers: ghHeaders(token)
    });
    if (getRes.ok) {
      const getData = await getRes.json();
      sha = getData.sha || '';
    } else if (getRes.status !== 404) {
      throw new Error(`GET ${path} gagal (${getRes.status})`);
    }
    const payload = { message, content, branch };
    if (sha) payload.sha = sha;
    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders(token),
      body: JSON.stringify(payload)
    });
    if (putRes.status === 409 && attempt === 0) continue;
    const putData = await putRes.json().catch(() => ({}));
    if (!putRes.ok) throw new Error(putData.message || `PUT ${path} gagal (${putRes.status})`);
    return { commitUrl: putData.commit?.html_url || '' };
  }
  throw new Error(`Konflik berulang pada ${path}`);
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    const token = env.GITHUB_TOKEN;
    const owner = env.GITHUB_OWNER || 'velo9090';
    const repo = env.GITHUB_REPO || 'notaris-project.github.io';
    const branch = env.GITHUB_BRANCH || 'main';
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: 'GITHUB_TOKEN belum diatur di Worker Secret.' }), { status: 500, headers });
    }
    if (env.SYNC_KEY && request.headers.get('X-Sync-Key') !== env.SYNC_KEY) {
      return new Response(JSON.stringify({ ok: false, error: 'Kunci sinkronisasi tidak valid.' }), { status: 401, headers });
    }

    const url = new URL(request.url);
    if (request.method === 'GET') {
      const slice = url.searchParams.get('slice') || 'meta';
      if (!ALLOWED_SLICES.has(slice)) {
        return new Response(JSON.stringify({ ok: false, error: 'Slice tidak dikenal.' }), { status: 400, headers });
      }
      const path = SLICE_PATHS[slice];
      const ghRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}&_=${Date.now()}`, {
        headers: ghHeaders(token)
      });
      if (ghRes.status === 404) return new Response(JSON.stringify({ ok: false, error: 'File belum ada.' }), { status: 404, headers });
      const data = await ghRes.json().catch(() => ({}));
      if (!ghRes.ok || !data.content) {
        return new Response(JSON.stringify({ ok: false, error: data.message || 'Gagal membaca file.' }), { status: ghRes.status || 500, headers });
      }
      return new Response(JSON.stringify({ ok: true, slice, data: JSON.parse(fromBase64Utf8(data.content)) }), { status: 200, headers });
    }

    if (request.method === 'POST') {
      try {
        const { slices = {}, meta = null, message = 'update: sinkronisasi data SiNotaris' } = await request.json();
        const keys = Object.keys(slices).filter((k) => ALLOWED_SLICES.has(k) && k !== 'meta');
        let last = { commitUrl: '' };
        for (const k of keys) {
          last = await putGitHubFile({ owner, repo, branch, token, path: SLICE_PATHS[k], contentObj: slices[k], message: `${message} [${k}]` });
        }
        if (meta) {
          last = await putGitHubFile({ owner, repo, branch, token, path: SLICE_PATHS.meta, contentObj: meta, message });
        }
        return new Response(JSON.stringify({ ok: true, updatedSlices: keys, commitUrl: last.commitUrl, pushedAt: new Date().toISOString() }), { status: 200, headers });
      } catch (err) {
        return new Response(JSON.stringify({ ok: false, error: err.message }), { status: 500, headers });
      }
    }

    return new Response(JSON.stringify({ ok: false, error: 'Method tidak didukung.' }), { status: 405, headers });
  }
};
