FROM mcr.microsoft.com/playwright:v1.66.1-noble
# The live sandbox starts Android phones with this. See the README.
COPY --from=docker:29-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker:29-cli /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/docker-buildx
WORKDIR /opt/genie
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir /cache && chown pwuser /cache
USER pwuser
# Set GENIE_ACCESS_CODE when you run this. Genie stays locked without it.
ENV PORT=4600 HOST=0.0.0.0
EXPOSE 4600
CMD ["node", "bin/genie.js", "serve"]
