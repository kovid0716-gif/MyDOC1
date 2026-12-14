FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY *.mjs ./
ENV NODE_ENV=production
USER node
EXPOSE 8080
CMD ["node", "index.mjs"]
