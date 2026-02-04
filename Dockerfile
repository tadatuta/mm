# Build stage
FROM node:20-alpine AS builder

# Install build dependencies for native modules (better-sqlite3)
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Install dependencies first
COPY package.json package-lock.json ./
RUN npm install

# Copy source and build
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# Production stage
FROM node:20-alpine AS runner

# Install runtime dependencies for native modules
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Ensure /app is owned by node
RUN chown -R node:node /app

# Create non-root user
USER node

# Copy package files
COPY --chown=node:node package.json package-lock.json ./

# Install ONLY production dependencies
RUN npm ci --only=production

# Copy built artifacts
COPY --chown=node:node --from=builder /app/dist ./dist

# Create config/data directories
RUN mkdir -p data && chown -R node:node data

# Environment setup
ENV NODE_ENV=production
ENV DB_PATH=/app/data/mastermind.db

# Start command
CMD ["node", "dist/bot.js"]
