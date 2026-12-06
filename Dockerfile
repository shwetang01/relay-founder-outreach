FROM node:22-slim

WORKDIR /app

ENV NODE_ENV=production \
    PUBLIC_MODE=true \
    TRUST_PROXY=true \
    DISABLE_LOCAL_LLM=true \
    NODE_LLAMA_CPP_SKIP_DOWNLOAD=true \
    PORT=4173 \
    HOST=0.0.0.0

COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

COPY . .
RUN npm run build

EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "start"]
