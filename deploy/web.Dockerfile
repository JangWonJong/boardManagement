FROM node:22-alpine AS front-build
WORKDIR /app
COPY package.json package-lock.json ./
COPY front/package.json ./front/package.json
RUN npm ci --workspace front --no-audit --no-fund
COPY front/ ./front/
RUN npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=front-build /app/front/dist/ /srv/
