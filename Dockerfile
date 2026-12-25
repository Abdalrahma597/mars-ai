FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0

WORKDIR /app

# Create persistent data directory owned by non-root user
RUN mkdir -p /app/data && chown -R node:node /app

# Copy application files (zero external npm dependencies needed)
COPY --chown=node:node package.json server.js index.html manifest.webmanifest sw.js ./
COPY --chown=node:node assets ./assets

USER node

EXPOSE 8080

VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "const p=process.env.PORT||8080;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
