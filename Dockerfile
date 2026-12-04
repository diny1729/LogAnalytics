# Step 1: Install all dependencies & build application
FROM node:22-alpine AS build
WORKDIR /app

# Copy root workspace manifests
COPY package.json package-lock.json* ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json

# Install dependencies for both workspaces
RUN npm install --no-audit

# Copy source code and build dist bundles
COPY server server
COPY client client
RUN npm run build

# Prune devDependencies to keep only production packages
RUN npm prune --omit=dev --no-audit

# Step 2: Production Runtime
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

# Copy production node_modules from build stage with non-root ownership
COPY --from=build --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=build --chown=1000:1000 /app/package.json ./package.json
COPY --from=build --chown=1000:1000 /app/server ./server
COPY --from=build --chown=1000:1000 /app/client/dist ./client/dist

# Security: Run as numeric non-root UID/GID (node user = 1000:1000) for Kubernetes runAsNonRoot compatibility
USER 1000:1000

WORKDIR /app/server
EXPOSE 8080

CMD ["node", "dist/index.js"]
