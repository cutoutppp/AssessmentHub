# MCP ข้อสอบ (วผ.29) — Cloud Run   ก่อน deploy ต้องรัน: node mcp/build-data.mjs
FROM node:22-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY js/ ./js/
COPY mcp/package.json mcp/package-lock.json ./mcp/
RUN cd mcp && npm ci --omit=dev --no-audit --no-fund
COPY mcp/*.mjs mcp/instructions.md ./mcp/
COPY mcp/data/courses.json ./mcp/data/courses.json
USER node
EXPOSE 8080
CMD ["node", "mcp/server.mjs"]
