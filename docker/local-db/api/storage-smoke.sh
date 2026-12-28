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

dx() { MSYS_NO_PATHCONV=1 docker exec "$@"; }  # Git Bash no debe convertir /data/... en rutas de Windows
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
  if [ -n "$DAMAGE" ]; then
    # filas y archivos de todo lo subido bajo el daño de prueba, aunque el endpoint remove haya fallado
    psql_ -c "delete from storage.objects where bucket_id='damage-photos' and name like '$PROJECT/$DAMAGE/%'" >/dev/null 2>&1
    dx avances-norm-gateway rm -rf "/data/damage-photos/$PROJECT/$DAMAGE" "/data/.meta/damage-photos/$PROJECT/$DAMAGE" >/dev/null 2>&1
    psql_ -c "delete from public.repair_damages where id='$DAMAGE'" >/dev/null 2>&1
  fi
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
for BAD in "..%2F..%2Fx.jpg" "a%5Cb.jpg" "%2Fabs.jpg"; do
  CODE=$(curl -s --path-as-is -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/$BAD" \
    -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
  [ "$CODE" = 400 ]; step "ruta insegura $BAD llega a safeName -> 400 (HTTP $CODE)" $?
done

# 4c) HEAD autenticado
CODE=$(curl -s -I -o /dev/null -w '%{http_code}' "$API/storage/v1/object/damage-photos/$NAME" -H "authorization: Bearer $PT")
[ "$CODE" = 200 ]; step "HEAD autenticado -> 200 (HTTP $CODE)" $?

# 4d) tokens firmados: caducado, falsificado y de otro nombre
JWT_SECRET="$(dx avances-norm-gateway printenv JWT_SECRET)"
stoken() { # stoken bucket name exp secret
  node -e "const c=require('crypto');const b=Buffer.from(JSON.stringify({b:process.argv[1],n:process.argv[2],e:+process.argv[3]})).toString('base64url');console.log(b+'.'+c.createHmac('sha256',process.argv[4]).update('storage:'+b).digest('base64url'))" "$@"
}
NOW=$(date +%s)
for CASE in "caducado:$(stoken damage-photos "$NAME" $((NOW - 10)) "$JWT_SECRET")" \
            "falsificado:$(stoken damage-photos "$NAME" $((NOW + 600)) otro-secreto)" \
            "de otro nombre:$(stoken damage-photos "$PROJECT/$DAMAGE/otro.jpg" $((NOW + 600)) "$JWT_SECRET")"; do
  CODE=$(curl -s -o /dev/null -w '%{http_code}' "$API/storage/v1/object/sign/damage-photos/$NAME?token=${CASE#*:}")
  [ "$CODE" = 400 ]; step "token ${CASE%%:*} -> 400 (HTTP $CODE)" $?
done
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$API/storage/v1/object/sign/damage-photos/$NAME?token=a.b")
[ "$CODE" = 400 ]; step "token mal formado -> 400 (HTTP $CODE)" $?

# 4e) JWT con payload no JSON -> 401 (no 500)
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/j.jpg" \
  -H "authorization: Bearer $(node -e "const c=require('crypto');const h=Buffer.from('{\"alg\":\"HS256\"}').toString('base64url'),p=Buffer.from('no-json').toString('base64url');console.log(h+'.'+p+'.'+c.createHmac('sha256',process.argv[1]).update(h+'.'+p).digest('base64url'))" "$JWT_SECRET")" \
  -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 401 ]; step "JWT con payload corrupto -> 401 (HTTP $CODE)" $?

# 4f) nombre con espacio y acento, codificado como storage-js: encodeURI(url + signedURL)
SPECIAL="$PROJECT/$DAMAGE/foto ñ.jpg"
ENC="$(node -e "console.log(encodeURI(process.argv[1]))" "$SPECIAL")"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$ENC" \
  -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 200 ]; step "subir nombre con espacio y acento -> 200 (HTTP $CODE)" $?
SIGNED="$(curl -s -X POST "$API/storage/v1/object/sign/damage-photos/$ENC" -H "authorization: Bearer $PT" \
  -H 'content-type: application/json' -d '{"expiresIn":60}' | json .signedURL)"
URL="$(node -e "console.log(encodeURI(process.argv[1]+process.argv[2]))" "$API/storage/v1" "$SIGNED")"
curl -s -o "$WORK/out3.bin" "$URL"
cmp -s "$WORK/in.bin" "$WORK/out3.bin"; step "GET firmado con nombre especial (sin doble codificación) = mismos bytes" $?

# 4g) sin filas huérfanas: a.jpg y luego a.jpg/b.jpg (padre es archivo) -> error y sin fila
curl -s -o /dev/null -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/a.jpg" -H "authorization: Bearer $PT" \
  -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/a.jpg/b.jpg" \
  -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 409 ]; step "a.jpg/b.jpg con a.jpg archivo -> 409 (HTTP $CODE)" $?
[ "$(psql_ -c "select count(*) from storage.objects where bucket_id='damage-photos' and name='$PROJECT/$DAMAGE/a.jpg/b.jpg'")" = 0 ]
step "no queda fila huérfana de a.jpg/b.jpg" $?
# y al revés: a/b.jpg y luego a (destino es carpeta)
curl -s -o /dev/null -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/d/e.jpg" -H "authorization: Bearer $PT" \
  -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/d" \
  -H "authorization: Bearer $PT" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 409 ]; step "subir sobre una carpeta -> 409 (HTTP $CODE)" $?
[ "$(psql_ -c "select count(*) from storage.objects where bucket_id='damage-photos' and name='$PROJECT/$DAMAGE/d'")" = 0 ]
step "no queda fila huérfana de la carpeta" $?

# 4h) subida denegada no deja archivo en disco
dx avances-norm-gateway sh -c "test ! -e '/data/damage-photos/$PROJECT/$DAMAGE/ajeno.jpg'"; step "la subida denegada no dejó archivo" $?

# 4i) service role: sube sin fila en la base; anon -> 401
SVC="$(node -e "const c=require('crypto');const b=(o)=>Buffer.from(JSON.stringify(o)).toString('base64url');const h=b({alg:'HS256',typ:'JWT'})+'.'+b({iss:'local-dev',role:'service_role',exp:4102444800});console.log(h+'.'+c.createHmac('sha256',process.argv[1]).update(h).digest('base64url'))" "$JWT_SECRET")"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/svc.jpg" \
  -H "authorization: Bearer $SVC" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 200 ]; step "service role sube -> 200 (HTTP $CODE)" $?
curl -s -o "$WORK/svc.bin" "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/svc.jpg" -H "authorization: Bearer $SVC"
cmp -s "$WORK/in.bin" "$WORK/svc.bin"; step "service role descarga los mismos bytes" $?
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/anon.jpg" \
  -H "authorization: Bearer $(dx avances-norm-gateway sh -c "node /app/gateway.mjs --print-anon-key")" -H 'content-type: image/jpeg' --data-binary "@$WORK/in.bin")
[ "$CODE" = 401 ]; step "anon -> 401 (HTTP $CODE)" $?

# 4j) cuerpo demasiado grande -> 413
head -c 52428800 /dev/zero > "$WORK/big.bin"; head -c 1048577 /dev/zero >> "$WORK/big.bin"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$API/storage/v1/object/damage-photos/$PROJECT/$DAMAGE/big.jpg" \
  -H "authorization: Bearer $PT" -H "Expect:" -H "content-type: image/jpeg" --data-binary "@$WORK/big.bin")
[ "$CODE" = 413 ]; step "más de 50 MB -> 413 (HTTP $CODE)" $?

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
