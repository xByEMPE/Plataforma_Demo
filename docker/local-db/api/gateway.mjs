// Gateway LOCAL (solo desarrollo): imita la parte de Supabase que usa la app, sin salir de tu máquina.
//   /rest/v1/*  -> PostgREST (misma base local, con RLS real según el JWT)
//   /auth/v1/*  -> login mínimo (password / refresh_token / user / logout) firmado con un secreto LOCAL de juguete
//   /functions/v1/admin-create-staff-user -> alta de personal (RPC local register_staff_with_key, con el rol fino)
//   /functions/v1/admin-delete-user       -> eliminar cuenta (RPC local delete_user_account)
// No es GoTrue: no valida contra auth.users ni envía correos. Solo acepta usuarios que existan en public.user_profiles
// y la contraseña LOCAL_DEV_PASSWORD. Escucha únicamente en 127.0.0.1 (ver docker-compose.yml).
import http from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const SECRET = process.env.JWT_SECRET;
const POSTGREST = new URL(process.env.POSTGREST_URL || 'http://postgrest:3000');
const PASSWORD = process.env.LOCAL_DEV_PASSWORD || 'local-dev';
const PORT = Number(process.env.PORT || 54341);
const TTL = 12 * 3600;
if (!SECRET || SECRET.length < 32) throw new Error('JWT_SECRET (>= 32 caracteres) es obligatorio');

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const sign = (payload) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return `${head}.${createHmac('sha256', SECRET).update(head).digest('base64url')}`;
};
const verify = (token) => {
  const [h, p, s] = String(token || '').split('.');
  if (!h || !p || !s) return null;
  const good = createHmac('sha256', SECRET).update(`${h}.${p}`).digest();
  const given = Buffer.from(s, 'base64url');
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return null; }
  if (!payload || typeof payload !== 'object') return null;
  return payload.exp && payload.exp < Date.now() / 1000 ? null : payload;
};

if (process.argv.includes('--print-anon-key')) {
  console.log(sign({ iss: 'local-dev', role: 'anon', exp: 4102444800 })); // 2100-01-01
  process.exit(0);
}
const SERVICE = sign({ iss: 'local-dev', role: 'service_role', exp: 4102444800 });

const send = (res, status, body, extra = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...extra });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};
const readBody = (req) => new Promise((resolve) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString();
    const ctype = req.headers['content-type'] || '';
    try { resolve(ctype.includes('json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw))); } catch { resolve({}); }
  });
});

// Clientes viven en user_profiles; el personal en staff_members (columna user_id). rol_04: ya no se pide `role` (no existe).
const lookup = async (table, filter, select) => {
  const r = await fetch(`${POSTGREST.origin}/${table}?${filter}&select=${select}&limit=1`, {
    headers: { apikey: SERVICE, authorization: `Bearer ${SERVICE}` },
  });
  const rows = r.ok ? await r.json() : [];
  return rows[0] && rows[0].is_active !== false ? rows[0] : null;
};
const findProfile = async (filter) => {
  const client = await lookup('user_profiles', filter, 'id,email,full_name,is_active,created_at');
  if (client) return client;
  const staff = await lookup('staff_members', filter.replace(/^id=/, 'user_id='), 'user_id,email,full_name,is_active,created_at');
  return staff ? { ...staff, id: staff.user_id } : null;
};
const userObject = (p) => ({
  id: p.id, aud: 'authenticated', role: 'authenticated', email: p.email, email_confirmed_at: p.created_at,
  app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: { full_name: p.full_name ?? null },
  created_at: p.created_at, updated_at: p.created_at,
});
const session = (p) => {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'local-dev', aud: 'authenticated', role: 'authenticated', sub: p.id, email: p.email, iat: now };
  return {
    access_token: sign({ ...claims, exp: now + TTL }), token_type: 'bearer', expires_in: TTL, expires_at: now + TTL,
    refresh_token: sign({ ...claims, typ: 'refresh', exp: now + 30 * 86400 }), user: userObject(p),
  };
};

const auth = async (req, res, path, url) => {
  if (path === '/auth/v1/settings') return send(res, 200, { external: { email: true }, disable_signup: true, mailer_autoconfirm: true });
  if (path === '/auth/v1/logout') return send(res, 204);
  if (path === '/auth/v1/user' && req.method === 'GET') {
    const claims = verify((req.headers.authorization || '').replace(/^Bearer /i, ''));
    const p = claims?.sub && (await findProfile(`id=eq.${encodeURIComponent(claims.sub)}`));
    return p ? send(res, 200, userObject(p)) : send(res, 401, { code: 401, msg: 'invalid JWT' });
  }
  if (path === '/auth/v1/token' && req.method === 'POST') {
    const body = await readBody(req);
    const grant = url.searchParams.get('grant_type');
    let profile = null;
    if (grant === 'password') {
      if (body.password === PASSWORD && body.email) profile = await findProfile(`email=ilike.${encodeURIComponent(String(body.email))}`);
    } else if (grant === 'refresh_token') {
      const claims = verify(body.refresh_token);
      if (claims?.typ === 'refresh') profile = await findProfile(`id=eq.${encodeURIComponent(claims.sub)}`);
    }
    return profile ? send(res, 200, session(profile))
      : send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
  }
  return send(res, 404, { code: 404, msg: 'not implemented in local gateway' });
};

// /functions/v1/admin-create-staff-user: imita la Edge Function de la nube (que usará auth.admin.createUser).
// Aquí se delega en la RPC local register_staff_with_key con el JWT de QUIEN REGISTRA (no el service role), así la
// base valida permisos como siempre. Respuesta con la forma de una Edge Function: 200 { user_id } | 4xx { error }.
// /functions/v1/admin-delete-user: imita la Edge Function de la nube (precheck + auth.admin.deleteUser); aquí
// delega en la RPC local delete_user_account, también con el JWT de quien elimina.
const STATUS_BY_CODE = { 42501: 403, 23505: 409, 22023: 400, P0002: 404 };
const LOCAL_FUNCTIONS = {
  '/functions/v1/admin-create-staff-user': {
    // rol_04: solo con `role_key` (rol fino). El alta con rol grueso + sub-rol ya no existe; sin role_key la base responde 400.
    rpc: 'register_staff_with_key',
    args: (b) => ({ p_email: b.email ?? null, p_full_name: b.full_name ?? null, p_role_key: b.role_key ?? null, p_password: b.password ?? null }),
    ok: (data) => ({ user_id: data }),
    fail: 'No se pudo registrar al usuario',
  },
  '/functions/v1/admin-delete-user': {
    rpc: 'delete_user_account',
    args: (b) => ({ p_target: b.target_user_id ?? null }),
    ok: (data) => ({ ok: true, ...data }),
    fail: 'No se pudo eliminar al usuario',
  },
};
const functions = async (req, res, path) => {
  const fn = LOCAL_FUNCTIONS[path];
  if (!fn || req.method !== 'POST') return send(res, 404, { error: 'función no disponible en el gateway local' });
  const caller = (req.headers.authorization || '').replace(/^Bearer /i, '');
  if (!verify(caller)) return send(res, 401, { error: 'Sesión no válida' });
  const body = await readBody(req);
  const rpc = typeof fn.rpc === 'function' ? fn.rpc(body) : fn.rpc;
  const r = await fetch(`${POSTGREST.origin}/rpc/${rpc}`, {
    method: 'POST',
    headers: { apikey: req.headers.apikey || '', authorization: `Bearer ${caller}`, 'content-type': 'application/json' },
    body: JSON.stringify(fn.args(body)),
  });
  const data = await r.json().catch(() => null);
  if (r.ok) return send(res, 200, fn.ok(data));
  return send(res, STATUS_BY_CODE[data?.code] ?? 400, { error: data?.message || fn.fail });
};

// /storage/v1/object/*: almacenamiento LOCAL mínimo (solo Docker) con la forma de Supabase Storage, para @supabase/storage-js.
// Los archivos viven en STORAGE_DIR/<bucket>/<ruta> (+ metadatos en STORAGE_DIR/.meta). Los PERMISOS los decide la base:
// RPC storage_local_put / storage_local_can_read / storage_local_delete (api/02_storage_local.sql) con el JWT de quien
// llama, así aplica la RLS de storage.objects. El service role se salta la base (solo para sembrar archivos).
//   POST|PUT /object/{bucket}/{ruta}            subir (FormData, Blob o binario crudo; x-upsert)
//   POST     /object/sign/{bucket}/{ruta}       {expiresIn} -> {signedURL: "/object/sign/...?token="}
//   POST     /object/sign/{bucket}              {expiresIn, paths} -> [{path, signedURL, error}]
//   GET      /object/sign/{bucket}/{ruta}?token=  lectura firmada (sin JWT)
//   GET      /object/{bucket}/{ruta} | /object/authenticated/{bucket}/{ruta}   descarga con JWT
//   DELETE   /object/{bucket} {prefixes} | /object/{bucket}/{ruta}
const STORAGE_DIR = process.env.STORAGE_DIR || '/data';
const MAX_UPLOAD = 50 * 1024 * 1024;
const BUCKET_RE = /^[A-Za-z0-9_-]{1,64}$/;
const sErr = (res, status, error, message) => send(res, status, { statusCode: String(status), error, message });
const decodePath = (segs) => {
  try { return segs.map(decodeURIComponent).join('/'); } catch { return null; }
};
// Rechaza rutas vacías, absolutas, con "..", ".", barras invertidas o caracteres de control.
const safeName = (name) => {
  if (!name || name.length > 1024 || name.startsWith('/') || /[\\\0-\x1f]/.test(name)) return false;
  return name.split('/').every((p) => p && p !== '.' && p !== '..');
};
const filePath = (bucket, name) => join(STORAGE_DIR, bucket, name);
const metaPath = (bucket, name) => join(STORAGE_DIR, '.meta', bucket, `${name}.json`);
// Lee el cuerpo sin destruir el socket (para poder responder 413): descarta lo que pase del máximo.
const readRaw = (req) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0; let over = false;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_UPLOAD) { over = true; return; }
    chunks.push(c);
  });
  req.on('end', () => (over ? reject(Object.assign(new Error('too large'), { status: 413 })) : resolve(Buffer.concat(chunks))));
  req.on('error', reject);
});
const tokenOf = (req) => (req.headers.authorization || '').replace(/^Bearer /i, '');
const callerOf = (req) => {
  const claims = verify(tokenOf(req));
  return claims && (claims.role === 'authenticated' || claims.role === 'service_role') ? claims : null;
};
const rpc = (req, name, args) => fetch(`${POSTGREST.origin}/rpc/${name}`, {
  method: 'POST',
  headers: { apikey: req.headers.apikey || '', authorization: `Bearer ${tokenOf(req)}`, 'content-type': 'application/json' },
  body: JSON.stringify(args),
});
// ¿puede leer? true si service role o si la base lo permite
const canRead = async (req, claims, bucket, name) => {
  if (claims.role === 'service_role') return true;
  const r = await rpc(req, 'storage_local_can_read', { p_bucket: bucket, p_name: name });
  return r.ok && (await r.json()) === true;
};
// Token de lectura firmado (HMAC con el secreto local, con prefijo propio para no confundirse con un JWT).
const mkToken = (bucket, name, ttl) => {
  const body = Buffer.from(JSON.stringify({ b: bucket, n: name, e: Math.floor(Date.now() / 1000) + ttl })).toString('base64url');
  return `${body}.${createHmac('sha256', SECRET).update(`storage:${body}`).digest('base64url')}`;
};
const checkToken = (token, bucket, name) => {
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac) return false;
  const good = createHmac('sha256', SECRET).update(`storage:${body}`).digest();
  const given = Buffer.from(mac, 'base64url');
  if (good.length !== given.length || !timingSafeEqual(good, given)) return false;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString());
    return t.b === bucket && t.n === name && t.e > Date.now() / 1000;
  } catch { return false; }
};
const signedPath = (bucket, name, ttl) =>
  `/object/sign/${bucket}/${name}?token=${mkToken(bucket, name, ttl)}`; // sin codificar: storage-js hace encodeURI(url + signedURL)
const expiresOf = (b) => {
  const n = Number(b?.expiresIn);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 7 * 86400) : 3600;
};
const streamFile = async (res, bucket, name, head) => {
  let st; let meta = {};
  try { st = await stat(filePath(bucket, name)); } catch { return sErr(res, 404, 'not_found', 'Object not found'); }
  try { meta = JSON.parse(await readFile(metaPath(bucket, name), 'utf8')); } catch { /* sin metadatos */ }
  res.writeHead(200, {
    'content-type': meta.mimetype || 'application/octet-stream', 'content-length': st.size,
    'cache-control': 'max-age=3600', 'x-content-type-options': 'nosniff',
  });
  if (head) return res.end();
  createReadStream(filePath(bucket, name)).pipe(res);
};

const upload = async (req, res, claims, bucket, name) => {
  if (!safeName(name)) return sErr(res, 400, 'InvalidKey', 'Invalid key');
  if (Number(req.headers['content-length']) > MAX_UPLOAD) {
    res.setHeader('connection', 'close'); req.resume();
    return sErr(res, 413, 'Payload too large', 'The object exceeded the maximum allowed size');
  }
  const raw = await readRaw(req);
  const ctype = req.headers['content-type'] || '';
  let data = raw; let mime = ctype.split(';')[0].trim() || 'application/octet-stream';
  if (ctype.startsWith('multipart/form-data')) {
    const form = await new Response(raw, { headers: { 'content-type': ctype } }).formData().catch(() => null);
    const file = form && [...form.values()].find((v) => typeof v !== 'string');
    if (!file) return sErr(res, 400, 'InvalidRequest', 'No file in multipart body');
    data = Buffer.from(await file.arrayBuffer()); mime = file.type || 'application/octet-stream';
  }
  const upsert = String(req.headers['x-upsert']).toLowerCase() === 'true' || req.method === 'PUT';
  const dest = filePath(bucket, name);
  // 1) validar el destino ANTES de tocar la base: carpetas del padre creables y el destino no es una carpeta.
  try {
    await mkdir(dirname(dest), { recursive: true });
    await mkdir(dirname(metaPath(bucket, name)), { recursive: true });
    const st = await stat(dest).catch(() => null);
    if (st && st.isDirectory()) throw Object.assign(new Error('is a directory'), { code: 'EISDIR' });
  } catch (err) {
    if (['ENOTDIR', 'EEXIST', 'EISDIR'].includes(err.code)) return sErr(res, 409, 'Duplicate', 'The path conflicts with an existing object');
    throw err;
  }
  // 2) permisos en la base (fila en storage.objects). Si es una fila nueva y falla el disco, se compensa.
  let id = null; let created = false;
  if (claims.role !== 'service_role') {
    const existed = await canRead(req, claims, bucket, name);
    const r = await rpc(req, 'storage_local_put', { p_bucket: bucket, p_name: name, p_mime: mime, p_size: data.length, p_upsert: upsert });
    const out = await r.json().catch(() => null);
    if (!r.ok) {
      const status = out?.code === '23505' ? 409 : out?.code === '42501' ? 403 : out?.code === '23503' ? 404 : 400;
      const label = { 409: 'Duplicate', 403: 'Unauthorized', 404: 'Bucket not found', 400: 'InvalidRequest' }[status];
      return sErr(res, status, label, status === 404 ? 'Bucket not found' : out?.message || 'No se pudo subir');
    }
    id = out; created = !existed;
  }
  // 3) disco: metadatos, archivo temporal junto al destino y rename atómico.
  const tmp = join(dirname(dest), `.up-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  try {
    await writeFile(metaPath(bucket, name), JSON.stringify({ mimetype: mime, size: data.length }));
    await writeFile(tmp, data);
    await rename(tmp, dest);
  } catch {
    await rm(tmp, { force: true }).catch(() => {});
    if (created) {
      await rpc(req, 'storage_local_delete', { p_bucket: bucket, p_names: [name] }).catch(() => {});
      await rm(metaPath(bucket, name), { force: true }).catch(() => {});
    }
    return sErr(res, 500, 'InternalError', 'No se pudo guardar el archivo');
  }
  return send(res, 200, { Id: id, Key: `${bucket}/${name}` });
};

const storage = async (req, res, url) => {
  const segs = url.pathname.replace(/^\/storage\/v1\/object\/?/, '').split('/').filter((s) => s !== '');
  if (!url.pathname.startsWith('/storage/v1/object') || !segs.length) return sErr(res, 404, 'not_found', 'ruta no soportada por el gateway local');
  const signed = segs[0] === 'sign';
  // Lectura firmada: sin JWT, solo el token.
  if (signed && req.method === 'GET') {
    const bucket = segs[1]; const name = decodePath(segs.slice(2));
    if (!BUCKET_RE.test(bucket || '') || !name || !safeName(name)) return sErr(res, 400, 'InvalidKey', 'Invalid key');
    if (!checkToken(url.searchParams.get('token'), bucket, name)) return sErr(res, 400, 'InvalidJWT', 'Invalid or expired token');
    return streamFile(res, bucket, name, false);
  }
  const claims = callerOf(req);
  if (!claims) return sErr(res, 401, 'Unauthorized', 'Sesión no válida');
  const parts = signed || segs[0] === 'authenticated' ? segs.slice(1) : segs;
  const bucket = parts[0];
  if (!BUCKET_RE.test(bucket || '')) return sErr(res, 400, 'InvalidBucket', 'Invalid bucket');
  const name = parts.length > 1 ? decodePath(parts.slice(1)) : null;
  if (parts.length > 1 && (name === null || !safeName(name))) return sErr(res, 400, 'InvalidKey', 'Invalid key');

  if (signed && req.method === 'POST') {
    const body = await readBody(req);
    if (name) {
      if (!(await canRead(req, claims, bucket, name))) return sErr(res, 400, 'not_found', 'Object not found');
      return send(res, 200, { signedURL: signedPath(bucket, name, expiresOf(body)) });
    }
    const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
    const out = [];
    for (const p of paths) {
      const ok = safeName(p) && (await canRead(req, claims, bucket, p));
      out.push(ok
        ? { path: p, signedURL: signedPath(bucket, p, expiresOf(body)), error: null }
        : { path: p, signedURL: null, error: 'Either the object does not exist or you do not have access to this object' });
    }
    return send(res, 200, out);
  }
  if (!signed && name && (req.method === 'POST' || req.method === 'PUT')) return upload(req, res, claims, bucket, name);
  if (!signed && name && (req.method === 'GET' || req.method === 'HEAD')) {
    if (!(await canRead(req, claims, bucket, name))) return sErr(res, 404, 'not_found', 'Object not found');
    return streamFile(res, bucket, name, req.method === 'HEAD');
  }
  if (!signed && req.method === 'DELETE') {
    let names;
    if (name) names = [name];
    else { const b = await readBody(req); names = Array.isArray(b.prefixes) ? b.prefixes.map(String).filter(safeName) : []; }
    let deleted = names;
    if (claims.role !== 'service_role') {
      const r = await rpc(req, 'storage_local_delete', { p_bucket: bucket, p_names: names });
      if (!r.ok) return sErr(res, 400, 'InvalidRequest', 'No se pudo borrar');
      deleted = await r.json();
    }
    for (const n of deleted) {
      await rm(filePath(bucket, n), { force: true });
      await rm(metaPath(bucket, n), { force: true });
    }
    return send(res, 200, deleted.map((n) => ({ name: n, bucket_id: bucket })));
  }
  return sErr(res, 404, 'not_found', 'ruta no soportada por el gateway local');
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
  'access-control-allow-headers': 'apikey,authorization,content-type,x-client-info,prefer,range,accept-profile,content-profile,x-supabase-api-version,x-upsert,cache-control,x-metadata',
  'access-control-expose-headers': 'content-range,content-type',
};

http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, 'http://gateway');
  try {
    if (url.pathname.startsWith('/auth/v1/')) return await auth(req, res, url.pathname, url);
    if (url.pathname.startsWith('/functions/v1/')) return await functions(req, res, url.pathname);
    if (url.pathname.startsWith('/storage/v1/')) return await storage(req, res, url);
    if (url.pathname.startsWith('/rest/v1/')) {
      const upstream = http.request({
        host: POSTGREST.hostname, port: POSTGREST.port, method: req.method,
        path: url.pathname.replace('/rest/v1', '') + url.search,
        headers: { ...req.headers, host: POSTGREST.host },
      }, (up) => { res.writeHead(up.statusCode, up.headers); up.pipe(res); });
      upstream.on('error', () => send(res, 502, { message: 'PostgREST no responde' }));
      return req.pipe(upstream);
    }
    return send(res, 404, { message: 'ruta no soportada por el gateway local' });
  } catch (err) {
    if (err?.status === 413) { res.setHeader('connection', 'close'); return sErr(res, 413, 'Payload too large', 'The object exceeded the maximum allowed size'); }
    return send(res, 500, { message: 'error interno del gateway local' });
  }
}).listen(PORT, '0.0.0.0', () => console.log(`gateway local escuchando en :${PORT}`));
