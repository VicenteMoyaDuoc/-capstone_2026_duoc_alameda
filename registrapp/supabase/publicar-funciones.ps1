# Publica las 6 Edge Functions de registrApp en un proyecto de Supabase.
#
# Uso (PowerShell, desde la carpeta registrapp):
#   .\supabase\publicar-funciones.ps1 -Proyecto cyvkeqjakynfhludgrry
#   .\supabase\publicar-funciones.ps1 -Proyecto cyvkeqjakynfhludgrry -AppUrl https://mi-app.vercel.app
#
# Necesita Node.js. La primera vez abre el navegador para iniciar sesión en Supabase
# con la cuenta dueña del proyecto (nadie más ve esa sesión).

param(
  [Parameter(Mandatory = $true)][string]$Proyecto,
  # Dirección pública de la app (si ya está publicada). Sin ella, las funciones solo aceptan http://localhost:4200.
  [string]$AppUrl = ''
)

$ErrorActionPreference = 'Stop'
$cli = 'supabase@3.4.0'

Write-Host "`n1/3  Sesión en Supabase" -ForegroundColor Cyan
npx -y $cli projects list *> $null
if ($LASTEXITCODE -ne 0) {
  # --agent no: sin esto, en la terminal de VS Code la herramienta cree que la usa un agente y no permite el login.
  npx -y $cli login --agent no --output-format text
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo iniciar sesión en Supabase.' }
}

Write-Host "`n2/3  Ajustes (secrets) de las funciones" -ForegroundColor Cyan
$secretos = npx -y $cli secrets list --project-ref $Proyecto 2>&1 | Out-String
if ($secretos -notmatch 'QR_SIGNING_SECRET') {
  # Clave aleatoria para firmar los QR. Solo se crea si no existe: cambiarla invalida los QR que estén activos.
  $bytes = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $clave = [Convert]::ToBase64String($bytes)
  npx -y $cli secrets set "QR_SIGNING_SECRET=$clave" --project-ref $Proyecto --yes
  Write-Host '     QR_SIGNING_SECRET creado.'
} else {
  Write-Host '     QR_SIGNING_SECRET ya existe (no se cambia).'
}
if ($AppUrl) {
  npx -y $cli secrets set "APP_URL=$($AppUrl.TrimEnd('/'))" --project-ref $Proyecto --yes
  Write-Host "     APP_URL = $AppUrl"
}

Write-Host "`n3/3  Publicando funciones" -ForegroundColor Cyan
foreach ($f in 'crear-institucion', 'crear-usuario', 'actualizar-usuario', 'sesion-asistencia', 'registrar-asistencia') {
  npx -y $cli functions deploy $f --project-ref $Proyecto --use-api --yes
  if ($LASTEXITCODE -ne 0) { throw "Falló la publicación de $f." }
}
# La pantalla fija del QR automático no lleva sesión de usuario: se autentica con la clave de su enlace.
npx -y $cli functions deploy pantalla-qr --project-ref $Proyecto --use-api --no-verify-jwt --yes
if ($LASTEXITCODE -ne 0) { throw 'Falló la publicación de pantalla-qr.' }

Write-Host "`nListo: las 6 funciones están publicadas en $Proyecto." -ForegroundColor Green
