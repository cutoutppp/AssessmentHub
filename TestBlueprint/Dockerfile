# MCP ข้อสอบ (วผ.29) — Cloud Run
# build context = รากของ repo (AssessmentHub/)   Dockerfile = TestBlueprint/Dockerfile
# ใช้กับ Cloud Run "Continuously deploy from a repository" ได้เลย (สร้างข้อมูลวิชาเองตอน build)

# ---- ขั้น 1: สร้าง courses.json แบบ allowlist (ไฟล์ต้นทางมีชื่อครู — อยู่แค่ในขั้นนี้ ไม่ติดไปกับ image จริง)
FROM node:22-slim AS data
WORKDIR /src
COPY assessment-plan/data/courses_2_2569.json assessment-plan/data/courses_2_2569.json
COPY TestBlueprint/data/assessment_plan_sync.js TestBlueprint/data/assessment_plan_sync.js
COPY TestBlueprint/js/ TestBlueprint/js/
COPY TestBlueprint/mcp/build-data.mjs TestBlueprint/mcp/build-data.mjs
RUN node TestBlueprint/mcp/build-data.mjs

# ---- ขั้น 2: image ที่รันจริง
FROM node:22-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY TestBlueprint/js/ ./js/
COPY TestBlueprint/mcp/package.json TestBlueprint/mcp/package-lock.json ./mcp/
RUN cd mcp && npm ci --omit=dev --no-audit --no-fund
COPY TestBlueprint/mcp/*.mjs TestBlueprint/mcp/instructions.md ./mcp/
COPY --from=data /src/TestBlueprint/mcp/data/courses.json ./mcp/data/courses.json
USER node
EXPOSE 8080
CMD ["node", "mcp/server.mjs"]
