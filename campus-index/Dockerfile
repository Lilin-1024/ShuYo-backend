ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE}
WORKDIR /opt/campus-index
COPY package.json package-lock.json ./
RUN command -v flock && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY columns.json parser.mjs collector.mjs run.mjs ./
USER 10001:10001
CMD ["flock", "-n", "-F", "/state/worker.lock", "node", "--max-old-space-size=96", "run.mjs"]
