# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM mirror.gcr.io/library/node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS statements
ARG ENVIRONMENT
WORKDIR /app
COPY tools/android tools/android
COPY apps/android/apps.json apps/android/apps.json
RUN mkdir -p /out/.well-known \
    && node tools/android/cli.mjs statements "${ENVIRONMENT:?the environment whose statements this image serves}" \
       > /out/.well-known/assetlinks.json

FROM mirror.gcr.io/nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e AS runtime
COPY apps/android/distribution/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=statements /out /srv
COPY apps/android/distribution/release-set/ /srv/
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
