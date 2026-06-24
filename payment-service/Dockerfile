FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
# RUN npm ci --omit=dev   # uncomment in a real app that has dependencies
COPY . .
EXPOSE 4004
CMD ["node", "app.js"]
