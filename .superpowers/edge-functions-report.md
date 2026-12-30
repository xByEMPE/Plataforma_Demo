# Edge Functions de la nube: `admin-create-staff-user` y `admin-delete-user`

Solo código; no se desplegó nada ni se tocó la nube. El gateway local (`docker/local-db/api/gateway.mjs`) y las RPC locales
(`register_staff_with_key`, `delete_user_account`) no cambiaron.

## Archivos

| Archivo | Qué es |
|---|---|
| `supabase/functions/admin-create-staff-user/{index.ts,handler.js,deno.json}` | Alta de personal con la Admin API |
| `supabase/functions/admin-delete-user/{index.ts,handler.js,deno.json}` | Baja de cuenta con la Admin API |
| `supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql` | La parte de base (solo agrega funciones; solo `service_role`) |
| `docker/local-db/tests/99_fn_01_alta_y_baja_de_cuentas.sql` | Prueba BEGIN…ROLLBACK (en seco y ya aplicada en `avances-norm-db`: OK) |
| `src/test/admin-create-staff-user.test.js`, `src/test/admin-delete-user.test.js` | 54 pruebas vitest de los handlers |

## admin-create-staff-user

`POST { email, full_name, role_key, password }` → `200 { user_id }` | `4xx { error }` (mismo contrato que el gateway).

1. Valida el JWT de quien llama con `auth.getUser(token)` (el actor nunca sale del cuerpo).
2. `admin_create_staff_precheck(p_actor, ...)` (service role): las mismas validaciones, orden, mensajes y SQLSTATE que
   la versión vigente de `register_staff_with_key` (rol_04): Master Dev o permiso `users:create`; correo del Master
   reservado; `role_key` existe y no es `client` ni `ti_lead`; `ti_dev` solo lo da de alta el Master; nombre de 2 a 120;
   correo válido; correo sin cuenta. Agregado: rechaza (23505) un correo con invitación pendiente de OTRO rol.
3. Contraseña: la misma regla y el mismo mensaje de la RPC (8+, mayúscula, minúscula, especial), en la función, después
   del precheck (mismo orden de errores). La contraseña no pasa por la base.
4. `auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role_key }, user_metadata: { full_name } })`.
   El trigger `handle_new_user` crea `staff_members` y `user_roles` a partir de `app_metadata.role_key`.
5. `admin_create_staff_finalize(p_actor, p_user, p_role_key, p_meta)`: vuelve a revisar el permiso, exige la ficha y el
   rol (P0001 si no), pone `staff_members.invited_by` y `user_roles.assigned_by` = actor y audita `STAFF_CREATE`.
   Si falla, la función borra la cuenta recién creada con `auth.admin.deleteUser` (si eso también falla: 500 con
   `rolled_back: false` y `user_id`, y queda en el log).

Errores de Auth: correo ya registrado → 409; contraseña rechazada por la política de Auth → 400; otro → 502.

## admin-delete-user

`POST { target_user_id }` → `200 { ok: true, target_id, email, role, request_id }` | `4xx { error }`.

1. JWT de quien llama (`auth.getUser`).
2. `admin_delete_user_precheck(p_target)` con el JWT de quien elimina (cliente con la anon key + `Authorization`), la
   función que ya existe (staff_04 / rol_03): Master Dev o `users:delete`; nadie se elimina a sí mismo; el Master no se
   elimina; una cuenta de TI solo la elimina el Master.
3. `admin_delete_user_audit(..., 'USER_DELETE_REQUESTED')` (service role, vuelve a revisar el permiso). Sin auditoría no
   hay borrado.
4. `auth.admin.deleteUser(target)`. La limpieza es la misma que hacía el `DELETE FROM auth.users` de la RPC: cascadas y
   triggers (`staff_list`, `user_roles`, `project_access`, etc.).
5. Audita `USER_DELETE` o `USER_DELETE_FAILED` (502; 404 si Auth ya no tiene la cuenta).

## Mapa de errores (igual que el gateway)

42501 → 403 · 23505 → 409 · 22023 → 400 · P0002 → 404 · otros → 500 con un mensaje genérico (el detalle solo al log).
Cuerpo inválido → 400 · sin JWT o JWT inválido → 401 · método distinto de POST → 405.

## Secretos y entorno

- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (ambas) y `SUPABASE_ANON_KEY` (solo `admin-delete-user`) los inyecta Supabase.
  No hay ninguna clave en el código.
- `ALLOWED_ORIGINS` (opcional, comas): orígenes del portal para CORS. Si falta, el navegador bloquea las respuestas.
  Hay que ponerlo: `supabase secrets set ALLOWED_ORIGINS=https://<portal>`.

## Cómo desplegar (cuando se apruebe; nada de esto se ha hecho)

1. En la nube de pruebas, después de la lista de propuestas y ANTES del paso 110, aplicar
   `supabase/proposals/fn_01_alta_y_baja_de_cuentas.sql` (requiere staff_04, rol_03/rol_04, per_05: `role_keys`,
   `user_roles`, `role_permissions`, `private.actor_identity`, `handle_new_user` con `role_key`). Ensayarlo antes en el
   clon y correr la prueba 99 ahí.
2. `supabase functions deploy admin-create-staff-user` y `supabase functions deploy admin-delete-user`
   (verify_jwt por defecto = true; igual que `admin-change-user-email`).
3. `supabase secrets set ALLOWED_ORIGINS=...`.
4. Probar con una cuenta de RH: alta, baja, y los rechazos (supervisor → 403, RH dando de alta `ti_dev` → 403).
5. Paso 110: revocar `register_staff_with_key` y `delete_user_account` para `authenticated`.

## Pendientes y notas

- No hay Deno instalado aquí: `index.ts` no se comprobó con `deno check` (es el mismo patrón de `admin-change-user-email`).
- `password` es obligatoria (como en la RPC). Si el portal quiere altas sin contraseña (invitación), es otro flujo.
- En la nube, las filas que crean/borran los triggers dentro de Auth quedan en `audit_logs` con `user_id` NULL (Auth no
  trae JWT del actor); por eso las funciones agregan `STAFF_CREATE` / `USER_DELETE_*` con el actor.
- Alta y finalize no son una sola transacción (Auth y la base van por separado): la compensación es borrar la cuenta.
- La prueba 57 (rol_04) falla hoy en T4 (`wtgmFile`, cuenta de filas) por datos de Docker; no tiene relación con fn_01.

## Ronda 1 (revisión de 8e0f5e4)

| # | Cambio |
|---|---|
| 1 | `admin-create-staff-user`: todo lo que pasa después de `createUser` está protegido; ante cualquier error o excepción se registra la reversa y se borra la cuenta. Los dos handlers envuelven todo en try/catch: una excepción responde `500 { error }` con CORS. |
| 2 | Errores de Auth según `status` y mensajes concretos de GoTrue (supabase-js 2.38 no trae `code`; si viene, también se usa): ya registrado → 409; política de contraseña («Password should…», «known to be weak») → 400 con el mensaje de la RPC; «Unable to validate email address» → 400 «Correo no valido»; 429 → 429; otro 400/422 → 400 genérico; el resto → 502. Un mensaje que solo menciona «password» ya no se toma como la política. Las pruebas simulan errores SIN `code`. |
| 3 | IP de la auditoría: `cf-connecting-ip` si viene; si no, el ÚLTIMO salto de `x-forwarded-for`; acotada a 64 caracteres (`clientIp`, en los dos handlers). |
| 4 | Nueva `public.admin_create_staff_rollback(actor, usuario, correo, meta)` (solo service_role): antes de borrar una cuenta cuya alta falló, devuelve a pendiente la invitación que consumió `handle_new_user` (`accepted_at`/`accepted_user_id` = NULL) y audita `STAFF_CREATE_ROLLED_BACK` con el actor. No exige el permiso (hay que limpiar aunque el actor lo haya perdido), pero solo actúa sobre una cuenta de hace ≤10 min con el correo esperado. |
| 5 | `admin_create_staff_finalize(actor, usuario, correo, rol, meta)` (firma nueva; la vieja se borra con `DROP FUNCTION IF EXISTS`): repite las reglas del rol (no `client`/`ti_lead`, existe, `ti_dev` solo el Master) y exige que la cuenta sea de hace ≤10 min y con el correo esperado (22023 si no). |
| 6 | `admin-delete-user`: si PostgREST rechaza el JWT de quien llama (HTTP 401 o código `PGRST3xx`) → 401 «Sesión no válida». |
| 7 | Prueba 99 T1: `private.actor_is_master` y `private.actor_can` (y las 4 públicas) no las ejecutan `authenticated` ni `anon`; la firma vieja de finalize ya no existe. Nuevas T5 (correo distinto, cuenta vieja, reglas del rol) y T5b (reversa con invitación). `supabase/config.toml` existe: se agregaron `[functions.admin-create-staff-user]` y `[functions.admin-delete-user]` con `verify_jwt = true`, `import_map` y `entrypoint`. |

Pruebas: vitest 72 de las dos funciones (99 con `admin-change-user-email`) en verde; prueba 99 en seco y luego fn_01 re-aplicada en `avances-norm-db`: OK.

Despliegue: igual que arriba; `supabase functions deploy` ya toma `verify_jwt = true` de `config.toml`. Si la reversa no logra borrar la cuenta, la respuesta trae `rolled_back: false` y `user_id` y queda en el log (la auditoría `STAFF_CREATE_ROLLED_BACK` se escribe ANTES del borrado, así que en ese caso dice «revertida» aunque la cuenta siga: revisar el log).
