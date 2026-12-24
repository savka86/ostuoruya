FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund --ignore-scripts
COPY art-source.txt build.cjs books.js layout.js reader.js app.js index.html styles.css legal.css offer.html privacy.html consent.html ./
COPY server/ server/
COPY tests/*.test.cjs tests/
COPY api/ api/
RUN npm run build && npm test
FROM base AS runtime
ENV NODE_ENV=production BIND_ADDRESS=0.0.0.0 DATA_DIR=/var/lib/ostuoruya
RUN mkdir -p /var/lib/ostuoruya && chown node:node /var/lib/ostuoruya && chmod 700 /var/lib/ostuoruya
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/layout.js /app/books.js ./
USER node
EXPOSE 8080
CMD ["node","server/main.js"]
