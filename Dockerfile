FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY vendor/pi-ui/ ./vendor/pi-ui/
RUN npm ci --ignore-scripts --install-links --no-audit --no-fund
COPY tsconfig.json index.html vite.config.ts ./
COPY src/ ./src/
COPY public/ ./public/
COPY qa/ ./qa/
COPY tests/ ./tests/
RUN npm test -- --maxWorkers=2 && npm run build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist/ /srv/
USER 65532:65532
EXPOSE 4173
