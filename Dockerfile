FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm test && npm prune --omit=dev && rm -rf dist/__tests__

FROM node:24-bookworm-slim
ARG CODEX_VERSION=latest
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g "@openai/codex@${CODEX_VERSION}" \
    && npm cache clean --force \
    && install -d -o node -g node -m 700 /home/node/.codex
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json LICENSE ./
ENV NODE_ENV=production CODEX_HOME=/home/node/.codex CODEX_PROXY_HOST=0.0.0.0
USER node
RUN codex --version && codex app-server --help > /dev/null
EXPOSE 3466
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3466/health',{headers:{Authorization:'Bearer '+process.env.CODEX_PROXY_API_KEY.trim()}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "dist/server/standalone.js"]
