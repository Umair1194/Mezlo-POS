FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir -p /app/data && chown node:node /app/data
COPY src ./src
COPY public ./public
COPY migrations ./migrations
USER node
ENV HOST=0.0.0.0 PORT=4545 QR_DEMO=0 QR_DB=/app/data/qr-table.sqlite
EXPOSE 4545
CMD ["npm","start"]
