FROM postgres:17-alpine AS app
RUN apk add --no-cache nodejs npm openssl
WORKDIR /shop
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build
CMD ["node","server/main.js"]

FROM nginx:alpine AS web
RUN apk add --no-cache openssl && openssl req -x509 -nodes -newkey rsa:2048 -days 365 -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost,DNS:web,IP:127.0.0.1' -keyout /etc/nginx/local.key -out /etc/nginx/local.crt
RUN mkdir -p /trust && cp /etc/nginx/local.crt /trust/web.crt
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=app /shop/public /usr/share/nginx/html
