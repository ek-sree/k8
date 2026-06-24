# Pinned Node version (not "latest") so every machine builds identically.
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
# RUN npm ci --omit=dev   # uncomment in a real app that has dependencies
COPY . .
EXPOSE 4001
CMD ["node", "app.js"]
