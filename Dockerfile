FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /opt/genie
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /home/pwuser/.genie && chown -R pwuser:pwuser /home/pwuser/.genie
USER pwuser
ENV PORT=4600
EXPOSE 4600
CMD ["node", "bin/genie.js", "serve"]
