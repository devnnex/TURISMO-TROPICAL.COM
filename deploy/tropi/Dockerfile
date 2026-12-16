FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir .runtime && chown node:node .runtime
COPY *.html *.js *.css *.cjs *.webmanifest ./
COPY agent ./agent
COPY integration ./integration
COPY assets ./assets
USER node
CMD ["node","server.cjs"]
