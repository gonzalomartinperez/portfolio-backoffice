# syntax=docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e
# Canonical Next.js image (ecosystem standard 8; master plan ci-cd.md section 7). Base images are
# build arguments so the Node 26 flip (E10) and the weekly dependency PR change one line each.
ARG NODE_IMAGE=node:24.22.3-trixie-slim@sha256:af02d57b57719b9657a45199a79264a9437940cd55b3c7b3fc99615654f124a0
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs24-debian13:nonroot@sha256:8beef58914f2d015cc01f24e8b004761363b7613163049cb7b751eb475cfe5a7

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci --ignore-scripts --no-audit --no-fund
COPY next.config.ts next-env.d.ts tsconfig.json .postcssrc.json ./
COPY src ./src
COPY contracts/assistant-api/operations.types.d.ts contracts/assistant-api/product-analytics.types.d.ts contracts/assistant-api/feedback.types.d.ts ./contracts/assistant-api/
COPY contracts/assistant-api/product-analytics-v2.types.d.ts contracts/assistant-api/product-analytics-v2.schema.json ./contracts/assistant-api/
COPY contracts/assistant-api/feedback.schema.json contracts/assistant-api/operations.schema.json contracts/assistant-api/product-analytics.schema.json ./contracts/assistant-api/
COPY public ./public
COPY scripts/auth-migrate.ts scripts/prepare-runtime.ts ./scripts/
COPY migrations ./migrations
RUN npm run build && mkdir -p .next/standalone/.next/cache

# Signed Debian security patch not yet present in the pinned distroless base (libssl3t64
# 3.5.9-1~deb13u1; fixed in 3.5.10-1~deb13u1). The runtime has no apt or shell, so install the exact
# fixed package here and copy its files plus dpkg metadata into the runtime. Drop this stage and the
# two COPY lines below once the runtime digest ships libssl3t64 3.5.10 or later.
FROM ${NODE_IMAGE} AS libssl
RUN apt-get -o Acquire::Retries=2 -o Acquire::http::Timeout=30 update \
    && apt-get install -y --no-install-recommends libssl3t64=3.5.10-1~deb13u1 \
    && rm -rf /var/lib/apt/lists/*
# Stage the package payload (regular files and links only) and a distroless-style status.d entry (no Status line).
RUN set -eu; \
    mkdir -p /patched/var/lib/dpkg/status.d; \
    dpkg -L libssl3t64 > /tmp/files.txt; \
    while read -r f; do \
        if [ -f "$f" ] || [ -L "$f" ]; then cp --parents -P "$f" /patched; fi; \
    done < /tmp/files.txt; \
    dpkg-query -s libssl3t64 > /tmp/status.txt; \
    grep -v '^Status:' /tmp/status.txt > /patched/var/lib/dpkg/status.d/libssl3t64; \
    cp /var/lib/dpkg/info/libssl3t64:amd64.md5sums /patched/var/lib/dpkg/status.d/libssl3t64.md5sums

FROM ${RUNTIME_IMAGE} AS runtime
WORKDIR /app
# Patched libssl3t64 (see the libssl stage); replaces the base copy and its dpkg metadata.
COPY --from=libssl /patched/usr/ /usr/
COPY --from=libssl /patched/var/lib/dpkg/status.d/ /var/lib/dpkg/status.d/
COPY LICENSE ./LICENSE
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
ENV PATH=/nodejs/bin:/usr/local/bin:/usr/bin:/bin
COPY --from=build --chown=65532:65532 /app/.next/standalone ./
COPY --from=build --chown=65532:65532 /app/.next/static ./.next/static
COPY --from=build --chown=65532:65532 /app/public ./public
# Version stamp from non-secret build arguments only (provenance mode=max records build args).
# Last, so a new commit changes only these metadata layers, not the build cache.
ARG APP_VERSION=0.0.0
ARG APP_REVISION=unknown
ARG BUILD_DATE=1970-01-01T00:00:00Z
LABEL org.opencontainers.image.title="portfolio-backoffice" \
      org.opencontainers.image.description="Private operations console for the portfolio assistant" \
      org.opencontainers.image.documentation="https://github.com/gonzalomartinperez/portfolio-backoffice/tree/main/docs" \
      org.opencontainers.image.source="https://github.com/gonzalomartinperez/portfolio-backoffice" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_REVISION}" \
      org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.licenses="MIT"
ENV APP_VERSION=${APP_VERSION} APP_REVISION=${APP_REVISION}
USER 65532:65532
# Deviation from the canonical row: keep an empty entrypoint so `docker run <image> node
# scripts/auth-migrate.ts` (the vps-ops migration command) and `node server.js` stay explicit.
ENTRYPOINT []
STOPSIGNAL SIGTERM
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/ready',{signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
