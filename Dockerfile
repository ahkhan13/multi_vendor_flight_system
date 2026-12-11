FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY scripts ./scripts

RUN mkdir -p /app/.secrets && chown node:node /app/.secrets

ENV NODE_ENV=production
EXPOSE 3000
USER node

CMD ["node", "src/server.js"]
