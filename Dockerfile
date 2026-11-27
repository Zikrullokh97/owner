FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV TRUST_PROXY=1

EXPOSE 3000

# Mount persistent volume at /app/data to preserve SQLite DB, PDFs, and MP3/WAV bells
VOLUME ["/app/data"]

CMD ["node", "dist-server/index.js"]
