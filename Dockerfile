# Image d'OlogicWeb. S'utilise avec docker-compose.yml : ./install.sh --mode docker
FROM node:24-slim AS build
WORKDIR /app
# Les tests ne tournent pas dans l'image : inutile de télécharger MongoDB.
ENV MONGOMS_DISABLE_POSTINSTALL=1
COPY . .
RUN npm ci --no-audit --no-fund && npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
# Les volumes créés par Docker reprennent le propriétaire de ces dossiers.
RUN mkdir -p data backups && chown node:node data backups && chmod 700 data backups
USER node
EXPOSE 3000
CMD ["node", "apps/server/dist/server.js"]
