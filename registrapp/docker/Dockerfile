# registrApp — versión de demostración (datos ficticios, sin cuentas).
# Se construye con el contexto en la carpeta registrapp (ver docker-compose.yml en esta carpeta).
# 1) Compila la app con Node y 2) la sirve con nginx. La imagen final no lleva código fuente ni claves.

FROM node:22-alpine AS compilar
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx ng build --configuration demo

FROM nginx:1.27-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=compilar /app/dist/registrapp/browser /usr/share/nginx/html
COPY docker/demo.html /usr/share/nginx/html/demo.html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1/demo.html || exit 1
