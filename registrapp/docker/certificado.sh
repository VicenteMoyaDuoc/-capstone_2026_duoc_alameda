#!/bin/sh
# Crea el certificado HTTPS de la demostración (autofirmado). Los celulares necesitan HTTPS para usar la
# cámara y la ubicación; la primera vez el navegador mostrará una advertencia que se debe aceptar.
set -e
mkdir -p /etc/nginx/certs
NOMBRES="DNS:localhost,IP:127.0.0.1"
if [ -n "$LAN_IP" ]; then NOMBRES="$NOMBRES,IP:$LAN_IP"; fi
openssl req -x509 -newkey rsa:2048 -nodes -days 30 \
  -keyout /etc/nginx/certs/demo.key -out /etc/nginx/certs/demo.crt \
  -subj "/CN=registrApp demo" -addext "subjectAltName=$NOMBRES" 2>/dev/null
echo "Certificado de la demostración creado ($NOMBRES)"
