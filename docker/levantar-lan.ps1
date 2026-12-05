# Levanta la demostración para usarla también desde celulares en la misma red (LAN o Wi-Fi).
# Uso, desde la carpeta docker del repositorio:
#   powershell -File .\levantar-lan.ps1
#   powershell -File .\levantar-lan.ps1 -Ip 192.168.1.50     (si detecta la IP equivocada)
param([string]$Ip = '')

Set-Location $PSScriptRoot   # funciona aunque se ejecute desde otra carpeta

if (-not $Ip) {
  $red = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
  if ($red) { $Ip = $red.IPv4Address[0].IPAddress }
}
if (-not $Ip) {
  Write-Host 'No se detectó la IP de la red. Conéctate a la red y vuelve a intentar, o usa: -Ip 192.168.x.x' -ForegroundColor Red
  exit 1
}

$env:LAN_IP = $Ip
Write-Host "IP de este computador en la red: $Ip" -ForegroundColor Cyan
docker compose up --build -d
if ($LASTEXITCODE -ne 0) { Write-Host 'No se pudo levantar. ¿Está abierto Docker Desktop?' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host "En este computador:  http://localhost:8080" -ForegroundColor Green
Write-Host "En los celulares:    https://${Ip}:8443" -ForegroundColor Green
Write-Host ''
Write-Host 'Si el celular no abre la página, el firewall de Windows puede estar bloqueando el puerto 8443 (ver README.md).'
