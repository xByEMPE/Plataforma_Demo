#!/usr/bin/env bash
# Prepara la API local: rol `authenticator`, usuario dev.local@vindgroup.test y arranque de PostgREST + gateway.
# Uso: bash docker/local-db/api/apply_api.sh   (la base ya debe tener el esquema: apply_cloud_replica.sh)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
docker exec -i avances-local-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$HERE/01_api_roles_and_user.sql"
# Almacenamiento local (/storage/v1 del gateway): para el entorno norm se aplica 02_storage_local.sql a mano:
#   docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < "$HERE/02_storage_local.sql"
cd "$HERE/.."
docker compose up -d postgrest gateway
docker compose restart postgrest >/dev/null
echo "API local en http://127.0.0.1:54341 (usuario dev.local@vindgroup.test, contraseña local-dev)"
