# Card Scanner backend for Google Cloud Run.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY tsconfig.json ./
# Cloud Run sets PORT. The server stores nothing: user data goes to each user's own Google Drive.
USER node
CMD ["node_modules/.bin/tsx", "src/server.ts"]
