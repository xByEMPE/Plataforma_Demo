# Prueba de correo (SMTP) de Supabase de PRUEBAS: llama a notify-inspection-complete con la service_role.
# Manda UN correo de «Inspección completada» (proyecto DEMO) a quienes tienen Inspecciones · Crear y editar
# (hoy solo la cuenta del Master Dev).
# La llave se pide al correr, no se muestra, no se guarda y no sale de esta ventana.
# Dónde está la llave: panel de Supabase del proyecto de pruebas → Settings → API Keys → «Legacy API keys» → service_role.
#   powershell -ExecutionPolicy Bypass -File docker\local-db\nube\probar_correo.ps1

$url = 'https://tddtfhmkjlpbcqtahcgf.supabase.co/functions/v1/notify-inspection-complete'
$cuerpo = '{"turbineId":"8c18f5f1-78f9-48e1-a5e7-65473666c1a7"}'

$seguro = Read-Host -AsSecureString 'Pega la llave service_role (legacy) del proyecto de pruebas'
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
try {
  $llave = [Runtime.InteropServices.Marshal]::PtrToStringAuto($ptr).Trim()
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}
if (-not $llave.StartsWith('eyJ')) {
  Write-Host 'Esa no parece la llave legacy service_role (empieza con eyJ). No se envio nada.'
  exit 1
}

# Muestra solo el rol y el proyecto de la llave (no son secretos), para saber si es la correcta
try {
  $p = $llave.Split('.')[1].Replace('-', '+').Replace('_', '/')
  while ($p.Length % 4) { $p += '=' }
  $datos = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p)) | ConvertFrom-Json
  Write-Host "Llave: rol = $($datos.role), proyecto = $($datos.ref)"
  if ($datos.role -ne 'service_role' -or $datos.ref -ne 'tddtfhmkjlpbcqtahcgf') {
    Write-Host 'No es la llave service_role del proyecto de pruebas (tddtfhmkjlpbcqtahcgf). No se envio nada.'
    exit 1
  }
} catch {
  Write-Host 'No se pudo leer la llave. No se envio nada.'
  exit 1
}

$headers = @{ Authorization = "Bearer $llave"; apikey = $llave }
try {
  $r = Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/json' -Body $cuerpo -TimeoutSec 60
  Write-Host 'Respuesta:' ($r | ConvertTo-Json -Compress)
} catch {
  $estado = $_.Exception.Response.StatusCode.value__
  $detalle = $_.ErrorDetails.Message
  Write-Host "Error HTTP $estado : $detalle"
} finally {
  $llave = $null; $headers = $null
}
