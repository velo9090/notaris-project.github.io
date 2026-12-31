/**
 * Backend Serverless Proxy (Vercel / Node.js) untuk Sinkronisasi GitHub Aman.
 * PAT (GITHUB_TOKEN) HANYA disimpan di Environment Variable backend — TIDAK pernah di frontend.
 *
 * Environment Variables wajib di Vercel:
 * - GITHUB_TOKEN   : Fine-grained PAT dengan izin Contents: Read & Write pada repo target
 * - GITHUB_OWNER   : velo9090
 * - GITHUB_REPO    : notaris-project.github.io
 * - GITHUB_BRANCH  : main
 * - ALLOWED_ORIGIN : https://velo9090.github.io
 * - SYNC_KEY       : (opsional) kunci pendek tambahan dari admin jika ingin proteksi ekstra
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

function setCors(res) {
  const origin = process.env.ALLOWED_ORIGIN || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Sync-Key');
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

async function putGitHubFile({ owner, repo, branch, token, path, contentObj, message }) {
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
  const encoded = Buffer.from(JSON.stringify(contentObj, null, 2) + '\n', 'utf8').toString('base64');

  for (let attempt = 0; attempt < 2; attempt += 1) {
    let sha = '';
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`, {
      method: 'GET',
      headers: ghHeaders(token),
      cache: 'no-store'
    });
    if (getRes.ok) {
      const getData = await getRes.json();
      sha = getData.sha || '';
    } else if (getRes.status !== 404) {
      const err = await getRes.json().catch(() => ({}));
      throw new Error(`GET ${path} failed (${getRes.status}): ${err.message || ''}`);
    }

    const body = { message, content: encoded, branch };
    if (sha) body.sha = sha;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: ghHeaders(token),
      body: JSON.stringify(body)
    });
    if (putRes.status === 409 && attempt === 0) continue;
    const putData = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      throw new Error(`PUT ${path} failed (${putRes.status}): ${putData.message || ''}`);
    }
    return { commitUrl: putData.commit?.html_url || '' };
  }
  throw new Error(`Conflict retry exhausted for ${path}`);
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const token = process.env.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER || 'velo9090';
  const repo = process.env.GITHUB_REPO || 'notaris-project.github.io';
  const branch = process.env.GITHUB_BRANCH || 'main';
  const syncKey = process.env.SYNC_KEY || '';

  if (!token) {
    return res.status(500).json({ ok: false, error: 'GITHUB_TOKEN belum diatur di environment backend.' });
  }
  if (syncKey && req.headers['x-sync-key'] !== syncKey) {
    return res.status(401).json({ ok: false, error: 'Kunci sinkronisasi backend tidak valid.' });
  }

  // GET /api/sync?slice=meta  (real-time read tanpa cache CDN)
  if (req.method === 'GET') {
    const slice = String(req.query.slice || 'meta');
    if (!ALLOWED_SLICES.has(slice)) {
      return res.status(400).json({ ok: false, error: 'Slice tidak dikenal.' });
    }
    const path = SLICE_PATHS[slice];
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}&_=${Date.now()}`;
    const ghRes = await fetch(url, { headers: ghHeaders(token), cache: 'no-store' });
    if (ghRes.status === 404) return res.status(404).json({ ok: false, error: 'File belum ada.' });
    const data = await ghRes.json().catch(() => ({}));
    if (!ghRes.ok || !data.content) {
      return res.status(ghRes.status || 500).json({ ok: false, error: data.message || 'Gagal membaca file.' });
    }
    const parsed = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
    return res.status(200).json({ ok: true, slice, data: parsed });
  }

  // POST /api/sync  { slices: { ppat_masuk: {...}, ... }, meta: {...}, message: "..." }
  if (req.method === 'POST') {
    try {
      const { slices = {}, meta = null, message = 'update: sinkronisasi data SiNotaris' } = req.body || {};
      const keys = Object.keys(slices).filter((k) => ALLOWED_SLICES.has(k) && k !== 'meta');
      if (keys.length === 0 && !meta) {
        return res.status(400).json({ ok: false, error: 'Tidak ada perubahan slice untuk dikirim.' });
      }

      let lastResult = { commitUrl: '' };
      for (const k of keys) {
        lastResult = await putGitHubFile({
          owner,
          repo,
          branch,
          token,
          path: SLICE_PATHS[k],
          contentObj: slices[k],
          message: `${message} [${k}]`
        });
      }
      if (meta) {
        lastResult = await putGitHubFile({
          owner,
          repo,
          branch,
          token,
          path: SLICE_PATHS.meta,
          contentObj: meta,
          message
        });
      }

      return res.status(200).json({
        ok: true,
        updatedSlices: keys,
        commitUrl: lastResult.commitUrl,
        pushedAt: new Date().toISOString()
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'Gagal melakukan push ke GitHub.' });
    }
  }

  return res.status(405).json({ ok: false, error: 'Method tidak didukung.' });
}
