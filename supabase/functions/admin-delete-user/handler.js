// Lógica de la Edge Function `admin-delete-user`: el Master Dev o RH eliminan OTRA cuenta (personal o cliente).
// En Docker la imita el gateway local con la RPC delete_user_account; en la nube la borra Auth (Admin API).
//
// Sin dependencias de Deno (los clientes llegan inyectados) para poder probarla con vitest.
//
// Reglas (en la BASE DE DATOS; esta función solo orquesta):
//   - public.admin_delete_user_precheck con el JWT de quien elimina (staff_04 / rol_03): Master Dev o «Usuarios ·
//     Eliminar», nadie se elimina a sí mismo, el Master Dev no se elimina, una cuenta de TI solo la elimina el Master
//   - public.admin_delete_user_audit (solo service_role, fn_01): bitácora con el actor
//   - auth.admin.deleteUser borra auth.users; cascadas y triggers (staff_list, user_roles...) limpian como el DELETE de
//     delete_user_account
//
// Orden: JWT -> cuerpo -> precheck (con el JWT de quien elimina) -> auditar REQUESTED -> deleteUser
//        -> auditar USER_DELETE | USER_DELETE_FAILED
// Contrato (igual que el gateway local): POST { target_user_id } -> 200 { ok: true, target_id, email, role } | 4xx { error }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// SQLSTATE que lanza la base -> estado HTTP (el mismo mapa que docker/local-db/api/gateway.mjs)
const STATUS_BY_SQLSTATE = {
  '42501': 403, // sin permiso, uno mismo, Master Dev, cuenta de TI sin ser el Master
  '23505': 409,
  '22023': 400,
  P0002: 404, // usuario no encontrado
};

const FAIL = 'No se pudo eliminar al usuario';
const oneLine = (s, max = 300) => String(s ?? '').replace(/[\r\n]+/g, ' ').slice(0, max);

// IP del cliente para la auditoría: cf-connecting-ip si viene; si no, el último salto de x-forwarded-for (el que agregó
// el proxy de Supabase; los anteriores los puede inventar el cliente). Acotada a 64 caracteres.
export const clientIp = (req) => {
  const cf = (req.headers.get('cf-connecting-ip') ?? '').trim();
  const hops = (req.headers.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return oneLine(cf || hops.at(-1) || '', 64) || undefined;
};

// PostgREST rechazó el JWT de quien llama (vencido, firma, rol): es sesión no válida, no un error interno
const isJwtRejected = (status, error) => status === 401 || /^PGRST3/.test(String(error?.code ?? ''));

/**
 * @param {{
 *   env: Record<string, string|undefined>,
 *   createClient: (url: string, key: string, options?: object) => any,
 *   randomUUID?: () => string,
 *   log?: { error: (...a: any[]) => void },
 * }} deps
 */
export const createHandler = ({ env, createClient, randomUUID = () => crypto.randomUUID(), log = console }) => {
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

  const cors = (req) => {
    const headers = {
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
    const origin = req.headers.get('Origin') ?? '';
    if (allowedOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    return headers;
  };

  const json = (req, body, status) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

  const handle = async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: cors(req) });
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

    const url = env.SUPABASE_URL;
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = env.SUPABASE_ANON_KEY;
    if (!url || !serviceKey || !anonKey) {
      log.error('[admin-delete-user] faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY');
      return json(req, { error: 'Internal error' }, 500);
    }

    // 1) Identidad: quien elimina sale del JWT validado por Auth, NUNCA del cuerpo de la petición
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!token) return json(req, { error: 'Sesión no válida' }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: userData, error: authError } = await admin.auth.getUser(token);
    const actor = userData?.user;
    if (authError || !actor?.id) return json(req, { error: 'Sesión no válida' }, 401);

    // 2) Cuerpo
    let body;
    try {
      body = await req.json();
    } catch {
      return json(req, { error: 'Cuerpo JSON invalido' }, 400);
    }
    const targetId = String(body?.target_user_id ?? '');
    if (!UUID_RE.test(targetId)) return json(req, { error: 'target_user_id invalido' }, 400);

    // 3) Reglas de la base con el JWT de quien elimina (auth.uid() / auth.jwt() son los suyos)
    const asUser = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: pre, error: preError, status: preStatus } = await asUser.rpc('admin_delete_user_precheck', { p_target: targetId });
    if (preError && isJwtRejected(preStatus, preError)) return json(req, { error: 'Sesión no válida' }, 401);
    if (preError) {
      const status = STATUS_BY_SQLSTATE[preError.code] ?? 500;
      if (status === 500) log.error('[admin-delete-user] precheck:', preError);
      return json(req, { error: status === 500 ? FAIL : preError.message }, status);
    }
    const info = { target_id: pre?.target_id ?? targetId, email: pre?.email ?? null, role: pre?.role ?? null };

    // 4) Auditoría ANTES de actuar: sin rastro no hay borrado
    const requestId = randomUUID();
    const meta = {
      ip: clientIp(req),
      user_agent: oneLine(req.headers.get('user-agent'), 200) || undefined,
      source: 'admin-delete-user',
    };
    const audit = (event, extra = {}) =>
      admin.rpc('admin_delete_user_audit', {
        p_actor: actor.id,
        p_event: event,
        p_target: targetId,
        p_info: info,
        p_request_id: requestId,
        p_meta: { ...meta, ...extra },
      });

    const { error: reqAuditError } = await audit('USER_DELETE_REQUESTED');
    if (reqAuditError) {
      const status = STATUS_BY_SQLSTATE[reqAuditError.code];
      if (status) return json(req, { error: reqAuditError.message }, status);
      log.error('[admin-delete-user] no se pudo auditar la solicitud:', reqAuditError);
      return json(req, { error: 'No se pudo registrar la auditoria; no se elimino la cuenta', request_id: requestId }, 500);
    }

    // 5) Borrado con la Admin API (cascadas y triggers hacen la limpieza en la base)
    const { error: delError } = await admin.auth.admin.deleteUser(targetId);
    if (delError) {
      const { error: failAuditError } = await audit('USER_DELETE_FAILED', { error: oneLine(delError.message) });
      if (failAuditError) log.error('[admin-delete-user] no se pudo auditar el fallo:', failAuditError);
      log.error('[admin-delete-user] deleteUser:', delError);
      const notFound = delError.status === 404 || /not.?found/i.test(delError.message ?? '');
      return json(req, { error: notFound ? 'Usuario no encontrado' : FAIL, request_id: requestId }, notFound ? 404 : 502);
    }

    // 6) Éxito
    const { error: doneAuditError } = await audit('USER_DELETE');
    if (doneAuditError) {
      // El borrado ya ocurrió y la solicitud sí quedó auditada; se avisa en lugar de fingir un fallo
      log.error('[admin-delete-user] cuenta eliminada pero no se pudo auditar el resultado:', doneAuditError);
    }

    return json(req, { ok: true, ...info, request_id: requestId, ...(doneAuditError ? { audit_recorded: false } : {}) }, 200);
  };

  // Ninguna excepción sale sin respuesta (ni sin CORS)
  return async (req) => {
    try {
      return await handle(req);
    } catch (e) {
      log.error('[admin-delete-user] error inesperado:', e);
      return json(req, { error: FAIL }, 500);
    }
  };
};
