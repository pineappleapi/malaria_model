FROM node:22-bookworm-slim AS dashboard
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM python:3.11-slim
WORKDIR /app
COPY pyproject.toml README.md ./
COPY engine/malaria_sim/ engine/malaria_sim/
COPY api/ api/
COPY web/src/theme/tokens.json web/src/theme/tokens.json
RUN pip install --no-cache-dir ".[api]"
COPY --from=dashboard /src/web/dist web/dist
ARG ENGINE_REVISION
ENV MALARIA_ENGINE_REVISION=$ENGINE_REVISION
EXPOSE 8000
CMD ["python","-m","uvicorn","api.main:app","--host","0.0.0.0","--port","8000"]
