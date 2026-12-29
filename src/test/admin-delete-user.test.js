// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createHandler } from '../../supabase/functions/admin-delete-user/handler.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const TARGET = '22222222-2222-4222-8222-222222222222';
const REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const ORIGIN = 'https://app.example.com';

const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  SUPABASE_ANON_KEY: 'anon',
  ALLOWED_ORIGINS: `${ORIGIN}, https://otro.example.com`,
};

// Clientes simulados: registran cada llamada en orden y se configuran por prueba.
const setup = (overrides = {}) => {
  const calls = [];
  const state = {
    getUser: { data: { user: { id: ACTOR } }, error: null },
    precheck: { data: { ok: true, target_id: TARGET, email: 'tecnico@x.com', role: 'repairer' }, error: null },
    audit: () => ({ error: null }),
    del: { data: {}, error: null },
    ...overrides,
  };
  const createClient = (url, key, options = {}) => {
    if (key === 'service') {
      return {
        auth: {
          getUser: async (token) => {
            calls.push(['getUser', token]);
            return state.getUser;
          },
          admin: {
            deleteUser: async (id) => {
              calls.push(['deleteUser', id]);
              return state.del;
            },
          },
        },
        rpc: async (name, args) => {
          calls.push(['service.rpc', name, args]);
          return state.audit(args);
        },
      };
    }
    return {
      rpc: async (name, args) => {
        calls.push(['user.rpc', name, args, options.global?.headers?.Authorization]);
        return state.precheck;
      },
    };
  };
  const log = { error: vi.fn() };
  const handler = createHandler({ env: ENV, createClient, randomUUID: () => REQUEST_ID, log });
  return { handler, calls, log };
};

const req = (body, { method = 'POST', token = 'jwt-de-rh', headers = {} } = {}) =>
  new Request('https://proj.supabase.co/functions/v1/admin-delete-user', {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'x-forwarded-for': '203.0.113.9, 10.0.0.1',
      'user-agent': 'UA-Test/1.0',
      ...headers,
    },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });

const valid = { target_user_id: TARGET };
const names = (calls) =>
  calls.map((c) => (c[0] === 'service.rpc' ? `${c[1]}:${c[2].p_event}` : c[0] === 'user.rpc' ? `user:${c[1]}` : c[0]));

describe('admin-delete-user: acceso y cuerpo', () => {
  it('OPTIONS responde el preflight solo a orígenes permitidos', async () => {
    const { handler, calls } = setup();
    const ok = await handler(req(null, { method: 'OPTIONS', headers: { Origin: ORIGIN } }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    const bad = await handler(req(null, { method: 'OPTIONS', headers: { Origin: 'https://malo.example.com' } }));
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('solo acepta POST', async () => {
    const { handler } = setup();
    expect((await handler(req(null, { method: 'DELETE' }))).status).toBe(405);
  });

  it('sin token -> 401 sin tocar nada', async () => {
    const { handler, calls } = setup();
    expect((await handler(req(valid, { token: '' }))).status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('token inválido -> 401 sin llegar al precheck', async () => {
    const { handler, calls } = setup({ getUser: { data: { user: null }, error: { message: 'bad jwt' } } });
    expect((await handler(req(valid))).status).toBe(401);
    expect(names(calls)).toEqual(['getUser']);
  });

  it.each([
    ['sin target_user_id', {}],
    ['target_user_id que no es uuid', { target_user_id: 'abc' }],
    ['no es JSON', '{no json'],
  ])('%s -> 400 sin tocar la base', async (_n, body) => {
    const { handler, calls } = setup();
    expect((await handler(req(body))).status).toBe(400);
    expect(names(calls)).toEqual(['getUser']);
  });

  it('faltan variables de entorno -> 500 sin filtrar detalles', async () => {
    const handler = createHandler({ env: { SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 's' }, createClient: () => ({}), log: { error: vi.fn() } });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });
});

describe('admin-delete-user: reglas de la base (precheck) -> códigos HTTP', () => {
  it.each([
    ['42501', 403],
    ['P0002', 404],
    ['22023', 400],
    ['23505', 409],
  ])('SQLSTATE %s -> %s, sin auditar ni borrar', async (code, status) => {
    const { handler, calls } = setup({ precheck: { data: null, error: { code, message: 'mensaje de la base' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: 'mensaje de la base' });
    expect(names(calls)).toEqual(['getUser', 'user:admin_delete_user_precheck']);
  });

  it('un error inesperado es 500 y no filtra su mensaje', async () => {
    const { handler, log } = setup({ precheck: { data: null, error: { code: 'XX000', message: 'detalle interno' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'No se pudo eliminar al usuario' });
    expect(log.error).toHaveBeenCalled();
  });

  it.each([
    ['HTTP 401 de PostgREST', { data: null, status: 401, error: { code: 'PGRST301', message: 'JWT expired' } }],
    ['PGRST302 sin status', { data: null, error: { code: 'PGRST302', message: 'Anonymous access is disabled' } }],
    ['401 sin code', { data: null, status: 401, error: { message: 'Unauthorized' } }],
  ])('%s -> 401 Sesión no válida, sin auditar ni borrar', async (_n, precheck) => {
    const { handler, calls, log } = setup({ precheck });
    const res = await handler(req(valid));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Sesión no válida' });
    expect(names(calls)).toEqual(['getUser', 'user:admin_delete_user_precheck']);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('una excepción inesperada responde 500 con CORS', async () => {
    const { handler, log } = setup({ getUser: undefined });
    const res = await handler(req(valid, { headers: { Origin: ORIGIN } }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'No se pudo eliminar al usuario' });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(log.error).toHaveBeenCalled();
  });

  it('la IP auditada prefiere cf-connecting-ip y se acota a 64 caracteres', async () => {
    const { handler, calls } = setup();
    await handler(req(valid, { headers: { 'cf-connecting-ip': '198.51.100.7' } }));
    expect(calls.find((c) => c[0] === 'service.rpc')[2].p_meta.ip).toBe('198.51.100.7');
    const other = setup();
    await other.handler(req(valid, { headers: { 'x-forwarded-for': `x, ${'9'.repeat(200)}` } }));
    expect(other.calls.find((c) => c[0] === 'service.rpc')[2].p_meta.ip).toHaveLength(64);
  });

  it('el precheck corre con el JWT de quien elimina (no con la service key)', async () => {
    const { handler, calls } = setup();
    await handler(req(valid, { token: 'jwt-de-rh' }));
    const pre = calls.find((c) => c[0] === 'user.rpc');
    expect(pre[3]).toBe('Bearer jwt-de-rh');
    expect(pre[2]).toEqual({ p_target: TARGET });
  });
});

describe('admin-delete-user: borrado y auditoría', () => {
  it('orden: precheck -> REQUESTED -> deleteUser -> USER_DELETE; responde como el gateway', async () => {
    const { handler, calls } = setup();
    const res = await handler(req(valid, { headers: { Origin: ORIGIN } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      target_id: TARGET,
      email: 'tecnico@x.com',
      role: 'repairer',
      request_id: REQUEST_ID,
    });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(names(calls)).toEqual([
      'getUser',
      'user:admin_delete_user_precheck',
      'admin_delete_user_audit:USER_DELETE_REQUESTED',
      'deleteUser',
      'admin_delete_user_audit:USER_DELETE',
    ]);
    expect(calls.find((c) => c[0] === 'deleteUser')[1]).toBe(TARGET);
  });

  it('el actor auditado es el del JWT aunque el cuerpo intente suplantarlo', async () => {
    const { handler, calls } = setup();
    await handler(req({ ...valid, p_actor: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }));
    const audits = calls.filter((c) => c[0] === 'service.rpc').map((c) => c[2]);
    expect(audits).toHaveLength(2);
    for (const a of audits) {
      expect(a.p_actor).toBe(ACTOR);
      expect(a.p_target).toBe(TARGET);
      expect(a.p_info).toEqual({ target_id: TARGET, email: 'tecnico@x.com', role: 'repairer' });
      expect(a.p_request_id).toBe(REQUEST_ID);
      expect(a.p_meta).toMatchObject({ ip: '10.0.0.1', user_agent: 'UA-Test/1.0', source: 'admin-delete-user' });
    }
  });

  it('si no se puede auditar la solicitud, NO se borra la cuenta', async () => {
    const { handler, calls, log } = setup({
      audit: (a) => (a.p_event === 'USER_DELETE_REQUESTED' ? { error: { code: 'XX000', message: 'boom' } } : { error: null }),
    });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(calls.some((c) => c[0] === 'deleteUser')).toBe(false);
    expect(log.error).toHaveBeenCalled();
  });

  it('si la auditoría rechaza al actor (42501), responde 403 y no borra', async () => {
    const { handler, calls } = setup({ audit: () => ({ error: { code: '42501', message: 'Solo el Master Dev o RH pueden eliminar usuarios' } }) });
    const res = await handler(req(valid));
    expect(res.status).toBe(403);
    expect(calls.some((c) => c[0] === 'deleteUser')).toBe(false);
  });

  it('si la Admin API falla: audita USER_DELETE_FAILED y responde 502', async () => {
    const { handler, calls } = setup({ del: { data: null, error: { message: 'Database error deleting user' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'No se pudo eliminar al usuario', request_id: REQUEST_ID });
    expect(names(calls).slice(-2)).toEqual(['deleteUser', 'admin_delete_user_audit:USER_DELETE_FAILED']);
    expect(names(calls)).not.toContain('admin_delete_user_audit:USER_DELETE');
    expect(calls.at(-1)[2].p_meta.error).toBe('Database error deleting user');
  });

  it('si Auth ya no tiene la cuenta: 404', async () => {
    const { handler } = setup({ del: { data: null, error: { status: 404, message: 'User not found' } } });
    expect((await handler(req(valid))).status).toBe(404);
  });

  it('si el borrado ocurrió pero falla la auditoría final: 200 con audit_recorded=false', async () => {
    const { handler, log } = setup({
      audit: (a) => (a.p_event === 'USER_DELETE' ? { error: { message: 'boom' } } : { error: null }),
    });
    const res = await handler(req(valid));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, audit_recorded: false });
    expect(log.error).toHaveBeenCalled();
  });
});
