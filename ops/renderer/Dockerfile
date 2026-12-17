FROM node:24-bookworm-slim
ENV PUPPETEER_SKIP_DOWNLOAD=true PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium RENDERER_HOST=0.0.0.0 RENDERER_PORT=8080
RUN apt-get update && apt-get install -y --no-install-recommends chromium chromium-sandbox ca-certificates fonts-noto-cjk && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm install --omit=dev --no-fund --no-audit --ignore-scripts puppeteer@25.19.0
COPY scripts/ scripts/
COPY dist/ dist/
USER node
CMD ["node","scripts/render.mjs"]
