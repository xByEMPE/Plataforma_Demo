import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"
import { createHandler } from "./handler.js"

// Eliminar una cuenta (Master Dev o RH) con la Admin API de Auth. Toda la lógica está en handler.js (probado con
// vitest) y en la base (admin_delete_user_precheck de staff_04 / rol_03, admin_delete_user_audit de fn_01).
//
// Secretos: SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase.
// Opcional: ALLOWED_ORIGINS (orígenes de navegador permitidos, separados por comas).
serve(createHandler({
  env: Deno.env.toObject(),
  createClient,
}))
