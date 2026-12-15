#!/usr/bin/env bash
# Ensayo del consumo de materiales por daño: base `prodlike` (la de rehearsal.sh) + estructura Salvacon (prod_03/prod_04, solo si faltan)
# + esquema F5 (repair_damages, solo si falta) + migración 20261215100000 + pruebas 05. Solo base local.
# Uso: bash docker/local-db/materials_rehearsal.sh [--load <archivo.sql>]
#   --load: aplica además el SQL generado por tools/materials (histórico del Excel; ver docker/local-db/generated/, fuera de git).
# F5_SCHEMA: f5_esquema.sql no está versionado; por defecto se lee de la carpeta de trabajo de AVANCES (se puede cambiar por entorno).
# Requiere el contenedor arriba (docker compose -f docker/local-db/docker-compose.yml up -d).
set -euo pipefail
C=avances-local-db
DB=prodlike
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
mig="$root/supabase/migrations"
prop="$root/supabase/proposals"
# f5_esquema.sql vive en docker/salvacon/work/ del checkout principal (sin versionar): en un worktree hay que definir F5_SCHEMA.
F5_SCHEMA="${F5_SCHEMA:-$root/docker/salvacon/work/f5_esquema.sql}"
psqlx() { docker exec -i "$C" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 "$@"; }
runq() { local out; out="$(psqlx -q -f - < "$1" 2>&1)" || { echo "$out" | grep -v NOTICE >&2; echo "ERROR aplicando $1" >&2; exit 1; }; }
exists() { [[ "$(psqlx -Atq -c "SELECT to_regclass('$1') IS NOT NULL")" == "t" ]]; }

LOAD=""
if [[ "${1:-}" == "--load" ]]; then
  LOAD="${2:?--load necesita un archivo .sql}"
  [[ -f "$LOAD" ]] || { echo "No existe $LOAD" >&2; exit 1; }
fi

echo "== base prodlike (rehearsal.sh)"; bash "$here/rehearsal.sh" | tail -3

if ! exists public.repair_damages; then
  if ! exists public.materials; then
    echo "== estructura Salvacon (prod_03) y políticas de registros (prod_04)"
    runq "$prop/prod_03_salvacon_structure.sql"
    runq "$prop/prod_04_registry_policies.sql"
  fi
  [[ -f "$F5_SCHEMA" ]] || { echo "ERROR: no se encuentra el esquema F5 en $F5_SCHEMA. Está sin versionar en docker/salvacon/work/ del checkout principal: defina F5_SCHEMA=<ruta a f5_esquema.sql>." >&2; exit 1; }
  echo "== esquema F5 (repair_damages, ...)"; runq "$F5_SCHEMA"
fi
exists public.repair_damages || { echo "ERROR: public.repair_damages no existe tras aplicar F5" >&2; exit 1; }

echo "== migración 20261215100000_repair_material_consumptions"
runq "$mig/20261215100000_repair_material_consumptions.sql"
echo "== idempotencia: segunda aplicación"
runq "$mig/20261215100000_repair_material_consumptions.sql"

echo "== pruebas 05"
out05="$(mktemp)"; trap 'rm -f "$out05"' EXIT
psqlx -q -f - < "$here/tests/05_material_consumptions.sql" 2>&1 | grep -v "^SET\|^ROLLBACK\|^BEGIN\|^CREATE\|^INSERT\|^DO$\|^DELETE\|^UPDATE" | tee "$out05"
n_ok=$(grep -c "NOTICE:  OK " "$out05" || true)
if grep -q "ERROR" "$out05" || [[ "$n_ok" -ne 12 ]]; then
  echo "FALLO: se esperaban 12 bloques OK y hubo $n_ok (o hay ERROR)" >&2; exit 1
fi
echo "== 12/12 bloques OK"

if [[ -n "$LOAD" ]]; then
  echo "== carga del histórico: $LOAD"; runq "$LOAD"
fi
