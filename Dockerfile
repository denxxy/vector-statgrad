FROM node:24-bookworm-slim AS client
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY src/build-client.js ./src/
COPY public/ ./public/
RUN npm run build

FROM node:24-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4173 DB_FILE=/app/data/school.sqlite

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && install -d -m 0700 -o node -g node /app/data

COPY --from=client /app/dist/ ./dist/
COPY src/ ./src/
COPY public/ ./public/
COPY output/fipi-math-index.json output/fipi-topic-index.json ./output/
COPY scripts/bootstrap.js ./scripts/

USER node
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then(res => { process.exitCode = Number(!res.ok); }).catch(() => { process.exitCode = 1; });"]
CMD ["node", "src/server.js"]
