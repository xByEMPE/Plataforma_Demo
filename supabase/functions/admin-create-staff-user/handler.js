// Lógica de la Edge Function `admin-create-staff-user`: RH o TI dan de alta una cuenta de personal con su rol fino.
// En Docker la imita el gateway local con la RPC register_staff_with_key; en la nube la cuenta la crea Auth (Admin API).
//
// Sin dependencias de Deno (los clientes llegan inyectados) para poder probarla con vitest.
//
// Reglas (en la BASE DE DATOS, supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql; esta función solo orquesta):
//   - quién da de alta (Usuarios · Dar de alta, solo el Master Dev da de alta TI), rol, nombre, correo y correo repetido
//     -> public.admin_create_staff_precheck (las mismas validaciones, mensajes y SQLSTATE de register_staff_with_key)
//   - la contraseña inicial: 8+ caracteres, mayúscula, minúscula y un caracter especial (mismo mensaje que la RPC)
//   - handle_new_user crea staff_members y user_roles a partir de app_metadata.role_key (solo lo escribe el service role)
//   - public.admin_create_staff_finalize exige el alta completa, anota quién la hizo y la audita
//
// Orden: JWT -> cuerpo -> precheck -> contraseña -> auth.admin.createUser -> finalize (si falla: se borra la cuenta)
// Contrato (igual que el gateway local): POST { email, full_name, role_key, password } -> 200 { user_id } | 4xx { error }

// SQLSTATE que lanza la base -> estado HTTP (el mismo mapa que docker/local-db/api/gateway.mjs)
const STATUS_BY_SQLSTATE = {
  '42501': 403, // sin permiso, rol de TI sin ser el Master, correo reservado
  '23505': 409, // el correo ya tiene cuenta o invitación de otro rol
  '22023': 400, // dato inválido (rol, nombre, correo, contraseña)
  P0002: 404, // no encontrado
};

const PASSWORD_ERROR = 'La contrasena inicial debe tener 8+ caracteres, mayuscula, minuscula y un caracter especial';
const FAIL = 'No se pudo registrar al usuario';

// Igual que register_staff_with_key: length >= 8, [A-Z], [a-z] y [^A-Za-z0-9]
export const isValidInitialPassword = (p) =>
  typeof p === 'string' && p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /[^A-Za-z0-9]/.test(p);

const str = (v) => (v === undefined || v === null ? null : String(v));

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

  const dbError = (req, where, error) => {
    const status = STATUS_BY_SQLSTATE[error?.code] ?? 500;
    if (status === 500) log.error(`[admin-create-staff-user] ${where}:`, error);
    return json(req, { error: status === 500 ? FAIL : error.message }, status);
  };

  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: cors(req) });
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

    const url = env.SUPABASE_URL;
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      log.error('[admin-create-staff-user] faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
      return json(req, { error: 'Internal error' }, 500);
    }

    // 1) Identidad: quien da de alta sale del JWT validado por Auth, NUNCA del cuerpo de la petición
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
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(req, { error: 'Cuerpo JSON invalido' }, 400);

    // 3) Reglas de la base (permiso de quien da de alta, rol, nombre, correo, correo repetido)
    const { data: pre, error: preError } = await admin.rpc('admin_create_staff_precheck', {
      p_actor: actor.id,
      p_email: str(body.email),
      p_full_name: str(body.full_name),
      p_role_key: str(body.role_key),
    });
    if (preError) return dbError(req, 'precheck', preError);

    // 4) Contraseña inicial (la RPC la validaba al final; aquí también, para no mandarla a la base)
    const password = body.password;
    if (!isValidInitialPassword(password)) return json(req, { error: PASSWORD_ERROR }, 400);

    // 5) La cuenta la crea Auth: confirmada, con el rol fino en app_metadata (handle_new_user crea la ficha y el rol)
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: pre.email,
      password,
      email_confirm: true,
      app_metadata: { role_key: pre.role_key },
      user_metadata: { full_name: pre.full_name },
    });
    const newId = created?.user?.id;
    if (createError || !newId) {
      const msg = createError?.message ?? '';
      if (createError?.code === 'email_exists' || /already|registered|exists|duplicate/i.test(msg)) {
        return json(req, { error: 'Ese correo ya tiene cuenta' }, 409);
      }
      if (createError?.code === 'weak_password' || /password/i.test(msg)) {
        return json(req, { error: PASSWORD_ERROR }, 400);
      }
      log.error('[admin-create-staff-user] createUser:', createError);
      return json(req, { error: FAIL }, 502);
    }

    // 6) Lo que queda en la base: alta completa, quién la hizo y auditoría. Si falla, la cuenta no se queda a medias.
    const { error: finError } = await admin.rpc('admin_create_staff_finalize', {
      p_actor: actor.id,
      p_user: newId,
      p_role_key: pre.role_key,
      p_meta: {
        source: 'admin-create-staff-user',
        request_id: randomUUID(),
        ip: (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || undefined,
      },
    });
    if (finError) {
      const { error: delError } = await admin.auth.admin.deleteUser(newId);
      if (delError) {
        log.error('[admin-create-staff-user] la base falló y NO se pudo borrar la cuenta creada', newId, delError);
        return json(req, { error: FAIL, user_id: newId, rolled_back: false }, 500);
      }
      return dbError(req, 'finalize', finError);
    }

    return json(req, { user_id: newId }, 200);
  };
};
