# Build stage
FROM node:20-alpine AS builder

# Install build dependencies for native modules (better-sqlite3)
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Install all dependencies (including devDependencies for tsc)
COPY package.json package-lock.json ./
RUN npm ci

# Copy source and build
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# Production dependencies stage (same platform, same native binaries)
FROM builder AS deps
RUN rm -rf node_modules
RUN npm ci --only=production

# Production stage — clean, no build tools
FROM node:20-alpine AS runner

WORKDIR /app

# Ensure /app is owned by node
RUN chown -R node:node /app

# Create non-root user
USER node

# Copy production node_modules from deps stage (includes pre-built native modules)
COPY --chown=node:node --from=deps /app/node_modules ./node_modules

# Copy package.json (needed for runtime)
COPY --chown=node:node package.json ./

# Copy built artifacts
COPY --chown=node:node --from=builder /app/dist ./dist

# Create data directory
RUN mkdir -p data && chown -R node:node data

# Environment setup
ENV NODE_ENV=production
ENV DB_PATH=/app/data/mastermind.db

# Start command
CMD ["node", "dist/bot.js"]
