FROM node:24-bookworm-slim
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY requirements.txt ./
RUN python3 -m venv /opt/muty-python && /opt/muty-python/bin/pip install --no-cache-dir -r requirements.txt
ENV MUTY_PYTHON=/opt/muty-python/bin/python MUTY_RUNTIME=standalone MUTY_HTTP_HOST=0.0.0.0

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
RUN mkdir -p cloud-dist && chown node:node cloud-dist
USER node
RUN node scripts/build-cloud.mjs

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=45s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["sh","-c","node scripts/build-cloud.mjs && exec node server/cloud-http.js"]
