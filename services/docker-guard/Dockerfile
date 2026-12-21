# Built from the repository root. Just the guard: a few dozen lines of Node,
# no dependencies. The code is shared with the Hub (services/hub/guard).
FROM node:24-slim
WORKDIR /app
RUN echo '{"type":"module"}' > package.json
COPY services/hub/guard/guard.js ./guard/guard.js
# The Docker socket is root-only, so this runs as root with no capabilities (see compose.yml).
CMD ["node", "guard/guard.js"]
