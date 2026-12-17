#!/usr/bin/env bash
# Ensayo de los registros HSE: base `prodlike` (la de rehearsal.sh) + estructura Salvacon (prod_03/prod_04, solo si falta project_teams)
# + migraciones 2026121710*_hse_*.sql (cada una dos veces: idempotencia) + pruebas 0{6,7,8}_hse_*.sql. Solo base local, sin --load.
# Uso: bash docker/local-db/hse_rehearsal.sh
# Requiere el contenedor arriba (docker compose -f docker/local-db/docker-compose.yml up -d).
set -euo pipefail
C=avances-local-db
DB=prodlike
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
mig="$root/supabase/migrations"
prop="$root/supabase/proposals"
psqlx() { docker exec -i "$C" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 "$@"; }
runq() { local out; out="$(psqlx -q -f - < "$1" 2>&1)" || { echo "$out" | grep -v NOTICE >&2; echo "ERROR aplicando $1" >&2; exit 1; }; }
exists() { [[ "$(psqlx -Atq -c "SELECT to_regclass('$1') IS NOT NULL")" == "t" ]]; }

# Bloques OK que debe imprimir cada archivo de pruebas.
declare -A EXPECTED=( [06]=30 [07]=12 [08]=7 )

echo "== base prodlike (rehearsal.sh)"; bash "$here/rehearsal.sh" | tail -3

if ! exists public.project_teams; then
  echo "== estructura Salvacon (prod_03) y políticas de registros (prod_04)"
  runq "$prop/prod_03_salvacon_structure.sql"
  runq "$prop/prod_04_registry_policies.sql"
fi
exists public.project_teams || { echo "ERROR: public.project_teams no existe tras aplicar prod_03" >&2; exit 1; }

shopt -s nullglob
for f in "$mig"/2026121710*_hse_*.sql; do
  echo "== migración $(basename "$f")"
  runq "$f"
  echo "== idempotencia: segunda aplicación"
  runq "$f"
done

fail=0
out="$(mktemp)"; trap 'rm -f "$out"' EXIT
for n in 06 07 08; do
  for t in "$here"/tests/${n}_hse_*.sql; do
    echo "== pruebas $n ($(basename "$t"))"
    # El script termina en ROLLBACK; los errores de SQL no deben abortar el ensayo (se cuentan abajo).
    psqlx -q -f - < "$t" 2>&1 | grep -v "^SET\|^ROLLBACK\|^BEGIN\|^CREATE\|^INSERT\|^DO$\|^DELETE\|^UPDATE" | tee "$out" || true
    n_ok=$(grep -c "NOTICE:  OK " "$out" || true)
    if grep -q "ERROR" "$out" || [[ "$n_ok" -ne "${EXPECTED[$n]}" ]]; then
      echo "FALLO $n: se esperaban ${EXPECTED[$n]} bloques OK y hubo $n_ok (o hay ERROR)" >&2; fail=1
    else
      echo "== $n: $n_ok/${EXPECTED[$n]} bloques OK"
    fi
  done
done
exit $fail
