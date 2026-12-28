#!/usr/bin/env bash
# Humo del almacenamiento LOCAL del gateway (/storage/v1): solo Docker, nunca nube. No deja nada: crea un daño de
# prueba como postgres y al final borra el objeto (endpoint remove) y el daño.
# Uso: bash docker/local-db/api/storage-smoke.sh      (requiere el entorno norm arriba y 02_storage_local.sql aplicado)
set -u
API="${API:-http://127.0.0.1:54351}"
DB=avances-norm-db
PROJECT="${PROJECT:-f0f00000-0000-4000-8000-000000000001}"
PLANNER="${PLANNER:-planner_palas@vindgroup.test}"
OUTSIDER="${OUTSIDER:-almacen@vindgroup.test}"
FAILS=0
WORK="$(mktemp -d)"
trap 'cleanup' EXIT

psql_() { docker exec -i "$DB" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }
step() { # step "nombre" <codigo 0=ok>
  if [ "$2" -eq 0 ]; then echo "PASS  $1"; else echo "FAIL  $1"; FAILS=$((FAILS + 1)); fi
}
json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);console.log(eval('o'+process.argv[1]))}catch{console.log('')}})" "$1"; }
token() {
  curl -s -X POST "$API/auth/v1/token?grant_type=password" -H 'content-type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"local-dev\"}" | json .access_token
}

DAMAGE=""
NAME=""
cleanup() {
  if [ -n "$NAME" ] && [ -n "${PT:-}" ]; then
    curl -s -o /dev/null -X DELETE "$API/storage/v1/object/damage-photos" -H "authorization: Bearer $PT" \
      -H 'content-type: application/json' -d "{\"prefixes\":[\"$NAME\"]}"
    psql_ -c "delete from storage.objects where bucket_id='damage-photos' and name='$NAME'" >/dev/null 2>&1
  fi
  [ -n "$DAMAGE" ] && psql_ -c "delete from public.repair_damages where id='$DAMAGE'" >/dev/null 2>&1
  rm -rf "$WORK"
}

PT="$(token "$PLANNER")"
OT="$(token "$OUTSIDER")"
[ -n "$PT" ] && [ -n "$OT" ]; step "tokens de $PLANNER y $OUTSIDER" $?
[ -n "$PT" ] || exit 1

DAMAGE="$(psql_ -c "insert into public.repair_damages (project_id) values ('$PROJECT') returning id")"
[ -n "$DAMAGE" ]; step "daño de prueba creado" $?
NAME="$PROJECT/$DAMAGE/smoke.jpg"
printf 'bytes-de-prueba-\x00\xff\x10-fin' > "$WORK/in.bin"
cd "$WORK"  # curl de Windows no traduce /tmp dentro de -F: ruta relativa

# 1) subir (FormData, como storage-js con Blob) -> 200
CODE=$(curl -s -o "$WORK/up.json" -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$NAME" \
  -H "authorization: Bearer $PT" -H 'x-upsert: false' -F "cacheControl=3600" -F "file=@in.bin;type=image/jpeg;filename=smoke.jpg")
[ "$CODE" = 200 ]; step "subir como planner -> 200 (HTTP $CODE)" $?

# 1b) duplicado sin upsert -> 409
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$NAME" \
  -H "authorization: Bearer $PT" -H 'x-upsert: false' -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 409 ]; step "subir de nuevo sin upsert -> 409 (HTTP $CODE)" $?

# 2) firmar y descargar: mismos bytes y content-type
SIGNED="$(curl -s -X POST "$API/storage/v1/object/sign/damage-photos/$NAME" -H "authorization: Bearer $PT" \
  -H 'content-type: application/json' -d '{"expiresIn":60}' | json .signedURL)"
case "$SIGNED" in /object/sign/damage-photos/*token=*) OK=0 ;; *) OK=1 ;; esac
step "firmar -> signedURL relativo ($SIGNED)" $OK
if [ -n "$SIGNED" ]; then
  CTYPE=$(curl -s -D - -o "$WORK/out.bin" "$API/storage/v1$SIGNED" | tr -d '\r' | sed -n 's/^content-type: //Ip')
  cmp -s "$WORK/in.bin" "$WORK/out.bin"; step "GET firmado devuelve los mismos bytes" $?
  [ "$CTYPE" = image/jpeg ]; step "content-type image/jpeg ($CTYPE)" $?
  CODE=$(curl -s -o /dev/null -w '%{http_code}' "$API/storage/v1${SIGNED%token=*}token=basura")
  [ "$CODE" = 400 ]; step "token inválido -> 400 (HTTP $CODE)" $?
fi

# 2b) firmar varias
OUT="$(curl -s -X POST "$API/storage/v1/object/sign/damage-photos" -H "authorization: Bearer $PT" \
  -H 'content-type: application/json' -d "{\"expiresIn\":60,\"paths\":[\"$NAME\",\"$PROJECT/$DAMAGE/no-existe.jpg\"]}")"
[ "$(echo "$OUT" | json '[0].error')" = null ] && [ -n "$(echo "$OUT" | json '[1].error')" ] && [ "$(echo "$OUT" | json '[1].signedURL')" = null ]
step "firmar varias: la existente ok, la otra con error" $?

# 2c) descarga autenticada
curl -s -o "$WORK/out2.bin" "$API/storage/v1/object/damage-photos/$NAME" -H "authorization: Bearer $PT"
cmp -s "$WORK/in.bin" "$WORK/out2.bin"; step "descarga autenticada = mismos bytes" $?

# 3) ajeno no puede firmar ni descargar
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/sign/damage-photos/$NAME" \
  -H "authorization: Bearer $OT" -H 'content-type: application/json' -d '{"expiresIn":60}')
case "$CODE" in 400|403|404) OK=0 ;; *) OK=1 ;; esac
step "ajeno no puede firmar (HTTP $CODE)" $OK

# 4) subir a un proyecto no visible / daño inexistente -> 403
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST \
  "$API/storage/v1/object/damage-photos/00000000-0000-4000-8000-0000000000aa/00000000-0000-4000-8000-0000000000bb/x.jpg" \
  -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 403 ]; step "subir a proyecto no visible -> 403 (HTTP $CODE)" $?

# 4b) el ajeno tampoco puede subir al daño; anon -> 401; ruta con ..
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/ajeno.jpg" \
  -H "authorization: Bearer $OT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 403 ]; step "ajeno no puede subir -> 403 (HTTP $CODE)" $?
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/x.jpg")
[ "$CODE" = 401 ]; step "sin sesión -> 401 (HTTP $CODE)" $?
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/%2e%2e/%2e%2e/x.jpg" \
  -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 400 ]; step "ruta con .. -> 400 (HTTP $CODE)" $?

# 5) borrar con el endpoint remove (la RLS permite borrar solo objetos sin referencia: aquí no hay fila de foto)
OUT="$(curl -s -X DELETE "$API/storage/v1/object/damage-photos" -H "authorization: Bearer $PT" \
  -H 'content-type: application/json' -d "{\"prefixes\":[\"$NAME\"]}")"
[ "$(echo "$OUT" | json '[0].name')" = "$NAME" ]; step "remove devuelve el objeto borrado" $?
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$API/storage/v1/object/damage-photos/$NAME" -H "authorization: Bearer $PT")
[ "$CODE" = 404 ]; step "tras borrar -> 404 (HTTP $CODE)" $?
[ "$(psql_ -c "select count(*) from storage.objects where bucket_id='damage-photos' and name='$NAME'")" = 0 ]; step "la fila de storage.objects ya no existe" $?

echo
if [ "$FAILS" -eq 0 ]; then echo "PASS: todo verde"; else echo "FAIL: $FAILS paso(s) fallaron"; fi
exit $((FAILS > 0))
