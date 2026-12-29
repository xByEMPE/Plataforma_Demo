import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"
import { createHandler } from "./handler.js"

// Alta de personal (RH y TI) con la Admin API de Auth. Toda la lógica está en handler.js (probado con vitest) y en la
// base (admin_create_staff_precheck / admin_create_staff_finalize de fn_01, trigger handle_new_user).
//
// Secretos: SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase.
// Opcional: ALLOWED_ORIGINS (orígenes de navegador permitidos, separados por comas).
serve(createHandler({
  env: Deno.env.toObject(),
  createClient,
}))
