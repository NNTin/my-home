# syntax=mirror.gcr.io/docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM mirror.gcr.io/library/node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS statements
ARG ENVIRONMENT
WORKDIR /app
COPY tools/android tools/android
COPY apps/android/apps.json apps/android/apps.json
RUN mkdir -p /out/.well-known \
    && node tools/android/cli.mjs statements "${ENVIRONMENT:?the environment whose statements this image serves}" \
       > /out/.well-known/assetlinks.json

FROM mirror.gcr.io/nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6 AS runtime
COPY apps/android/distribution/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=statements /out /srv
COPY apps/android/distribution/release-set/ /srv/
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:8080/healthz || exit 1
