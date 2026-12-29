FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /opt/genie
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
USER pwuser
# Set GENIE_ACCESS_CODE when you run this. Scanning stays off without it.
ENV PORT=4600 HOST=0.0.0.0
EXPOSE 4600
CMD ["node", "bin/genie.js", "serve"]
