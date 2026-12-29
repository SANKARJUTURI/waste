FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production BIND_HOST=0.0.0.0 SECURE_COOKIE=1 DATA_DIR=/data
COPY package.json server.js app.js style.css waste.html srkr-emblem.png ./
CMD ["node", "server.js"]
