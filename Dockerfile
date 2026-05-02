# ── Stage 1: build / install ──────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Install OS deps for sharp (image processing)
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm ci --only=production

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime

WORKDIR /app

# Non-root user for security
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=builder /app/node_modules ./node_modules
COPY src/ ./src/

USER appuser

# Default port — override with -e PORT=3002
EXPOSE 3001

ENV NODE_ENV=production

CMD ["node", "src/server.js"]
