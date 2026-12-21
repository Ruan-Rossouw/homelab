# Built from the repository root (compose sets the context), because the
# tablet view reuses the wall-panel card from services/home-assistant.
FROM node:24-slim AS build
WORKDIR /repo/services/hub
COPY services/hub/package.json services/hub/package-lock.json ./
RUN npm ci --ignore-scripts
COPY services/home-assistant/custom-cards/src /repo/services/home-assistant/custom-cards/src
COPY services/hub ./
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /repo/services/hub
COPY --from=build /repo/services/home-assistant/custom-cards/src/lib /repo/services/home-assistant/custom-cards/src/lib
RUN echo '{"type":"module"}' > /repo/services/home-assistant/custom-cards/src/lib/package.json
COPY --from=build /repo/services/hub/server ./server
COPY --from=build /repo/services/hub/guard ./guard
COPY --from=build /repo/services/hub/fixtures ./fixtures
COPY --from=build /repo/services/hub/panel.json ./panel.json
COPY --from=build /repo/services/hub/dist ./dist
# The docker-proxy service overrides this user in compose.
USER node
EXPOSE 8180 8181
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8180/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/index.js"]
