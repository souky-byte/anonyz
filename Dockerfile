# Sestavení: jen tady se stahuje z internetu (balíčky a model, obojí s ověřeným otiskem).
FROM node:24-alpine AS sestaveni
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY scripts/vendor.mjs scripts/
RUN node scripts/vendor.mjs
COPY . .
# Po sestavení zůstanou jen balíčky, které server potřebuje. ONNX Runtime a písmo stránky mezi ně nepatří.
RUN node build.mjs && npm prune --omit=dev --ignore-scripts --no-audit --no-fund && rm -rf node_modules/@fontsource-variable && find node_modules -type d -name onnxruntime-web -prune -exec rm -rf {} + && find node_modules -name '*.map' -delete

FROM node:24-alpine
ENV NODE_ENV=production ANONYZ_HOST=0.0.0.0
WORKDIR /app
COPY package.json LICENSE NOTICE THIRD_PARTY_LICENSES.txt ./
COPY --from=sestaveni /app/node_modules node_modules
COPY --from=sestaveni /app/dist/server dist/server
# Hromadné zpracování: docker run ... anonyz anonyz /vstup --vystup /vystup
RUN printf '#!/bin/sh\nexec node /app/dist/server/cli.js "$@"\n' > /usr/local/bin/anonyz && chmod 755 /usr/local/bin/anonyz
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=20s CMD ["node", "/app/dist/server/index.js", "--health"]
CMD ["node", "/app/dist/server/index.js"]
