FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
EXPOSE 8080 8883
# Creates or updates the tables, then starts. The schema can be applied again safely.
CMD ["sh", "-c", "node scripts/migrate.js && exec node src/server.js"]
