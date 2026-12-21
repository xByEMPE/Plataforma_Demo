#!/usr/bin/env bash
# Restaura la base local avances-norm-db desde la copia de entrega. Solo Docker local, nunca la nube.
# Uso (desde la raíz del repo, en Git Bash):  bash docker/local-db/entrega/restaurar.sh <ruta-del-.dump>
set -euo pipefail

DUMP="${1:?Falta la ruta del archivo .dump}"
COMPOSE="docker/local-db/docker-compose.norm.yml"

if docker exec avances-norm-db psql -U postgres -d postgres -Atc "select to_regclass('public.projects_backoffice')" 2>/dev/null | grep -q projects_backoffice; then
  echo "La base avances-norm-db ya tiene datos. Para empezar de cero: docker compose -f $COMPOSE down -v (borra la base local)." >&2
  exit 1
fi

docker compose -f "$COMPOSE" up -d db
until docker exec avances-norm-db pg_isready -U postgres -d postgres >/dev/null 2>&1; do sleep 2; done

docker exec -i avances-norm-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < docker/local-db/entrega/roles.sql
docker exec -i avances-norm-db pg_restore -U postgres -d postgres --no-owner < "$DUMP"

docker compose -f "$COMPOSE" up -d
echo "Listo: base en 127.0.0.1:54350 y gateway en 127.0.0.1:54351."
