FROM node:22-alpine AS builder
WORKDIR /workspace

COPY packages/crash-engine/package.json ./packages/crash-engine/
COPY packages/crash-engine/tsconfig.json ./packages/crash-engine/
COPY packages/crash-engine/src ./packages/crash-engine/src
RUN cd packages/crash-engine && npm install && npm run build

COPY self-api/package.json ./self-api/
COPY self-api/tsconfig.json ./self-api/
COPY self-api/src ./self-api/src
COPY self-api/migrations ./self-api/migrations
COPY self-api/scripts ./self-api/scripts
RUN cd self-api && npm install && npm run build

FROM node:22-alpine AS runner
WORKDIR /app/self-api
ENV NODE_ENV=production

COPY --from=builder /workspace/packages/crash-engine /app/packages/crash-engine
COPY --from=builder /workspace/self-api /app/self-api

EXPOSE 3001
CMD ["node", "dist/server.js"]
