FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY data ./data
RUN mkdir -p /app/storage && chown -R node:node /app
USER node
ENV PORT=8080 DB_PATH=/app/storage/twiggy.sqlite
EXPOSE 8080
CMD ["node","src/server.js"]
