# registrApp — versión de demostración (datos ficticios, sin cuentas).
# Se construye desde la raíz del repositorio (ver docker-compose.yml en esta carpeta).
#   · compilar:   compila la app con Node
#   · sincroniza: servidor que comparte los datos ficticios entre el computador y los celulares
#   · web:        nginx que sirve la app por HTTP (este equipo) y HTTPS (celulares en la red local)

FROM node:22-alpine AS compilar
WORKDIR /app
COPY registrapp/package.json registrapp/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY registrapp/ .
RUN npx ng build --configuration demo

FROM node:22-alpine AS sincroniza
COPY docker/servidor-demo.mjs /srv/servidor-demo.mjs
USER node
CMD ["node", "/srv/servidor-demo.mjs"]

FROM nginx:1.27-alpine AS web
RUN apk add --no-cache openssl
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/certificado.sh /docker-entrypoint.d/40-certificado.sh
# por si el archivo se descargó en Windows con fines de línea CRLF
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-certificado.sh && chmod +x /docker-entrypoint.d/40-certificado.sh
COPY --from=compilar /app/dist/registrapp/browser /usr/share/nginx/html
EXPOSE 80 443
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/index.html || exit 1
