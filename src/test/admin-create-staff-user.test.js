// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createHandler, isValidInitialPassword } from '../../supabase/functions/admin-create-staff-user/handler.js';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const NEW_ID = '22222222-2222-4222-8222-222222222222';
const REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const ORIGIN = 'https://app.example.com';

const ENV = {
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  ALLOWED_ORIGINS: `${ORIGIN}, https://otro.example.com`,
};

// Cliente simulado (service role): registra cada llamada en orden y se configura por prueba.
const setup = (overrides = {}) => {
  const calls = [];
  const state = {
    getUser: { data: { user: { id: ACTOR } }, error: null },
    precheck: {
      data: { ok: true, email: 'nuevo@vindgroup.test', full_name: 'Nuevo Ingreso', role_key: 'planner_mtto' },
      error: null,
    },
    create: { data: { user: { id: NEW_ID } }, error: null },
    finalize: { data: NEW_ID, error: null },
    del: { data: {}, error: null },
    ...overrides,
  };
  const createClient = (url, key, options = {}) => {
    calls.push(['createClient', key]);
    return {
      auth: {
        getUser: async (token) => {
          calls.push(['getUser', token]);
          return state.getUser;
        },
        admin: {
          createUser: async (attrs) => {
            calls.push(['createUser', attrs]);
            return state.create;
          },
          deleteUser: async (id) => {
            calls.push(['deleteUser', id]);
            return state.del;
          },
        },
      },
      rpc: async (name, args) => {
        calls.push(['rpc', name, args]);
        return name === 'admin_create_staff_precheck' ? state.precheck : state.finalize;
      },
    };
  };
  const log = { error: vi.fn() };
  const handler = createHandler({ env: ENV, createClient, randomUUID: () => REQUEST_ID, log });
  return { handler, calls, log };
};

const req = (body, { method = 'POST', token = 'jwt-de-rh', headers = {} } = {}) =>
  new Request('https://proj.supabase.co/functions/v1/admin-create-staff-user', {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'x-forwarded-for': '203.0.113.9, 10.0.0.1',
      ...headers,
    },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });

const valid = { email: ' Nuevo@VindGroup.test ', full_name: ' Nuevo Ingreso ', role_key: 'planner_mtto', password: 'Temp-Pass1!' };
const names = (calls) => calls.filter((c) => c[0] !== 'createClient').map((c) => (c[0] === 'rpc' ? c[1] : c[0]));

describe('admin-create-staff-user: acceso y cuerpo', () => {
  it('OPTIONS responde el preflight solo a orígenes permitidos y no consulta nada', async () => {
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
    expect((await handler(req(null, { method: 'GET' }))).status).toBe(405);
  });

  it('sin token -> 401 sin tocar nada', async () => {
    const { handler, calls } = setup();
    const res = await handler(req(valid, { token: '' }));
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('token inválido -> 401 sin llegar a la base', async () => {
    const { handler, calls } = setup({ getUser: { data: { user: null }, error: { message: 'bad jwt' } } });
    expect((await handler(req(valid))).status).toBe(401);
    expect(names(calls)).toEqual(['getUser']);
  });

  it.each([['{no json'], ['[1,2]'], ['null']])('cuerpo %s -> 400', async (raw) => {
    const { handler, calls } = setup();
    expect((await handler(req(raw))).status).toBe(400);
    expect(names(calls)).toEqual(['getUser']);
  });

  it('faltan variables de entorno -> 500 sin filtrar detalles', async () => {
    const handler = createHandler({ env: { SUPABASE_URL: 'x' }, createClient: () => ({}), log: { error: vi.fn() } });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal error' });
  });

  it('usa solo la service key (nunca una clave en el código)', async () => {
    const { handler, calls } = setup();
    await handler(req(valid));
    expect(calls.filter((c) => c[0] === 'createClient').map((c) => c[1])).toEqual(['service']);
  });
});

describe('admin-create-staff-user: reglas de la base (precheck) -> códigos HTTP', () => {
  it.each([
    ['42501', 403],
    ['23505', 409],
    ['22023', 400],
    ['P0002', 404],
  ])('SQLSTATE %s -> %s con el mensaje de la base, sin crear la cuenta', async (code, status) => {
    const { handler, calls } = setup({ precheck: { data: null, error: { code, message: 'mensaje de la base' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: 'mensaje de la base' });
    expect(names(calls)).toEqual(['getUser', 'admin_create_staff_precheck']);
  });

  it('un error inesperado es 500 y no filtra su mensaje', async () => {
    const { handler, log } = setup({ precheck: { data: null, error: { code: 'XX000', message: 'detalle interno' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'No se pudo registrar al usuario' });
    expect(log.error).toHaveBeenCalled();
  });

  it('el actor del precheck es el del JWT aunque el cuerpo intente suplantarlo', async () => {
    const { handler, calls } = setup();
    await handler(req({ ...valid, p_actor: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', actor_id: 'x' }));
    const pre = calls.find((c) => c[1] === 'admin_create_staff_precheck');
    expect(pre[2]).toEqual({
      p_actor: ACTOR,
      p_email: ' Nuevo@VindGroup.test ',
      p_full_name: ' Nuevo Ingreso ',
      p_role_key: 'planner_mtto',
    });
  });

  it('campos ausentes llegan como null (la base responde el error, como la RPC)', async () => {
    const { handler, calls } = setup({ precheck: { data: null, error: { code: '22023', message: 'Rol no valido: <NULL>' } } });
    const res = await handler(req({}));
    expect(res.status).toBe(400);
    expect(calls.find((c) => c[1] === 'admin_create_staff_precheck')[2]).toEqual({
      p_actor: ACTOR, p_email: null, p_full_name: null, p_role_key: null,
    });
  });
});

describe('admin-create-staff-user: contraseña inicial', () => {
  it.each([
    ['ausente', undefined],
    ['corta', 'Ab-1'],
    ['sin mayúscula', 'temp-pass1!'],
    ['sin minúscula', 'TEMP-PASS1!'],
    ['sin especial', 'TempPass12'],
    ['no es texto', 12345678],
  ])('%s -> 400 con el mensaje de la RPC y sin crear la cuenta', async (_n, password) => {
    const { handler, calls } = setup();
    const res = await handler(req({ ...valid, password }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/8\+ caracteres, mayuscula, minuscula y un caracter especial/);
    expect(names(calls)).toEqual(['getUser', 'admin_create_staff_precheck']);
  });

  it('sin permiso responde 403 antes que la contraseña (mismo orden que la RPC)', async () => {
    const { handler } = setup({ precheck: { data: null, error: { code: '42501', message: 'Solo Recursos Humanos y TI dan de alta accesos' } } });
    const res = await handler(req({ ...valid, password: 'x' }));
    expect(res.status).toBe(403);
  });

  it('isValidInitialPassword sigue la regla de la base', () => {
    expect(isValidInitialPassword('Temp-Pass1!')).toBe(true);
    expect(isValidInitialPassword('Abcdefg_')).toBe(true);
    expect(isValidInitialPassword('Abcdefgh')).toBe(false);
    expect(isValidInitialPassword(null)).toBe(false);
  });
});

describe('admin-create-staff-user: alta con la Admin API', () => {
  it('orden: precheck -> createUser -> finalize, y responde { user_id }', async () => {
    const { handler, calls } = setup();
    const res = await handler(req(valid, { headers: { Origin: ORIGIN } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ user_id: NEW_ID });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(names(calls)).toEqual(['getUser', 'admin_create_staff_precheck', 'createUser', 'admin_create_staff_finalize']);
  });

  it('crea la cuenta confirmada con los datos NORMALIZADOS por la base y el rol fino en app_metadata', async () => {
    const { handler, calls } = setup();
    await handler(req(valid));
    expect(calls.find((c) => c[0] === 'createUser')[1]).toEqual({
      email: 'nuevo@vindgroup.test',
      password: 'Temp-Pass1!',
      email_confirm: true,
      app_metadata: { role_key: 'planner_mtto' },
      user_metadata: { full_name: 'Nuevo Ingreso' },
    });
  });

  it('finalize recibe el actor del JWT, la cuenta nueva y el rol', async () => {
    const { handler, calls } = setup();
    await handler(req(valid));
    const fin = calls.find((c) => c[1] === 'admin_create_staff_finalize');
    expect(fin[2]).toEqual({
      p_actor: ACTOR,
      p_user: NEW_ID,
      p_role_key: 'planner_mtto',
      p_meta: { source: 'admin-create-staff-user', request_id: REQUEST_ID, ip: '203.0.113.9' },
    });
  });

  it('Auth dice que el correo ya existe -> 409', async () => {
    const { handler, calls } = setup({ create: { data: { user: null }, error: { code: 'email_exists', message: 'A user with this email address has already been registered' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(409);
    expect(names(calls)).not.toContain('admin_create_staff_finalize');
  });

  it('Auth rechaza la contraseña -> 400', async () => {
    const { handler } = setup({ create: { data: { user: null }, error: { code: 'weak_password', message: 'Password is known to be weak' } } });
    expect((await handler(req(valid))).status).toBe(400);
  });

  it('Auth falla por otra razón -> 502 sin filtrar el detalle', async () => {
    const { handler, log } = setup({ create: { data: { user: null }, error: { message: 'upstream down' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'No se pudo registrar al usuario' });
    expect(log.error).toHaveBeenCalled();
  });
});

describe('admin-create-staff-user: si la base falla después de crear la cuenta, se borra', () => {
  it('finalize P0001 -> se borra la cuenta creada y responde 500', async () => {
    const { handler, calls, log } = setup({ finalize: { data: null, error: { code: 'P0001', message: 'No se pudo crear la ficha de personal con su rol' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'No se pudo registrar al usuario' });
    expect(names(calls).slice(-2)).toEqual(['admin_create_staff_finalize', 'deleteUser']);
    expect(calls.at(-1)).toEqual(['deleteUser', NEW_ID]);
    expect(log.error).toHaveBeenCalled();
  });

  it('finalize 42501 -> se borra la cuenta y responde 403 con el mensaje de la base', async () => {
    const { handler, calls } = setup({ finalize: { data: null, error: { code: '42501', message: 'Solo Recursos Humanos y TI dan de alta accesos' } } });
    const res = await handler(req(valid));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Solo Recursos Humanos y TI dan de alta accesos' });
    expect(calls.at(-1)).toEqual(['deleteUser', NEW_ID]);
  });

  it('si tampoco se puede borrar la cuenta: 500, lo registra y avisa rolled_back=false', async () => {
    const { handler, log } = setup({
      finalize: { data: null, error: { code: 'P0001', message: 'x' } },
      del: { data: null, error: { message: 'boom' } },
    });
    const res = await handler(req(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'No se pudo registrar al usuario', user_id: NEW_ID, rolled_back: false });
    expect(log.error).toHaveBeenCalled();
  });
});
