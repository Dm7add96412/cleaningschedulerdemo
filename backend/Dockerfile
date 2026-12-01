# Built from the repository root, so that shared/ is available.
FROM node:22-alpine
WORKDIR /app/backend

COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY backend/tsconfig.json ./
COPY backend/drizzle ./drizzle
COPY backend/src ./src
COPY shared /app/shared

USER node
EXPOSE 3000
# tsx runs the TypeScript directly. Starting node itself, not npm, lets stop signals reach it.
CMD ["node", "--import", "tsx", "src/server.ts"]
