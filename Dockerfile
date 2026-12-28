FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . ./
RUN npm test && npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY game ./game
COPY server ./server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=2015
RUN mkdir data && chown node:node data
USER node
EXPOSE 2015
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:2015/').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "server/main.ts"]
