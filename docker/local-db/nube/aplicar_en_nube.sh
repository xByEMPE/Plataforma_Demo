#!/usr/bin/env bash
# Aplica la migración a Supabase de PRUEBAS (tddtfhmkjlpbcqtahcgf): respaldo + cadena completa (docs/MIGRACION_NUBE_PRUEBAS.md).
# Se corre desde la raíz del repo, dentro de un contenedor postgres:17 (PowerShell):
#   docker run --rm -it -v "${PWD}:/work" -w /work postgres:17 bash docker/local-db/nube/aplicar_en_nube.sh
# Para retomar tras un error en el paso N (lo anterior ya quedó aplicado), sin repetir el respaldo:
#   docker run --rm -it -v "${PWD}:/work" -w /work postgres:17 bash docker/local-db/nube/aplicar_en_nube.sh N
# La contraseña se escribe al inicio, no se muestra ni se guarda. Respaldo y bitácora quedan en docker/local-db/backups/
# (fuera de git).
set -euo pipefail

URI="postgresql://postgres.tddtfhmkjlpbcqtahcgf@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
DIR=/work/docker/local-db/backups
CADENA=docker/local-db/nube/cadena_nube.sql
TS=$(date -u +%Y%m%d_%H%M)
DESDE="${1:-}"
mkdir -p "$DIR"

printf 'Contraseña de la base de Supabase de pruebas (no se muestra): '
stty -echo; read -r PGPASSWORD; stty echo; echo
export PGPASSWORD

psql "$URI" -Atqc "select 'Conectado a ' || current_database() || ' como ' || current_user" \
  || { echo 'No se pudo conectar (¿contraseña?). No se aplicó nada.'; exit 1; }

if [ -z "$DESDE" ]; then
  echo "1/2 Respaldo completo antes de tocar nada → $DIR/nube_pruebas_antes_cadena_$TS.dump"
  pg_dump "$URI" -Fc -f "$DIR/nube_pruebas_antes_cadena_$TS.dump"
  ls -la "$DIR/nube_pruebas_antes_cadena_$TS.dump"
  ARCHIVO="$CADENA"
else
  echo "Retomando desde el paso $DESDE (sin respaldo nuevo)"
  ARCHIVO=/tmp/cadena_desde.sql
  awk -v d="$DESDE" '
    /^\\echo .== / && !go { if (index($0, "== " d " ") > 0) go = 1 }
    NR <= 7 || go' "$CADENA" > "$ARCHIVO"
  grep -q "^\\\\echo '== $DESDE " "$ARCHIVO" || { echo "No existe el paso $DESDE en la cadena"; exit 1; }
fi

echo "2/2 Cadena → bitácora $DIR/cadena_nube_$TS.log"
set +e
psql "$URI" -v nube=1 -f "$ARCHIVO" 2>&1 | tee "$DIR/cadena_nube_$TS.log"
RC=${PIPESTATUS[0]}
set -e
if [ "$RC" -eq 0 ] && grep -q '^== CADENA COMPLETA' "$DIR/cadena_nube_$TS.log"; then
  echo "TERMINÓ SIN ERRORES"
else
  echo "SE DETUVO CON ERROR (código $RC). Último paso iniciado:"
  grep '^== ' "$DIR/cadena_nube_$TS.log" | tail -1
fi
