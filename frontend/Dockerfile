# Dev image for the frontend (Vite + React, Bun).
#
# Bakes in dependencies only; source is bind-mounted at runtime (see
# ../docker-compose.yml) so the Vite dev server hot-reloads on code changes
# without a rebuild. Rebuild only when package.json/bun.lock change.
#
# NOTE: this is a dev image (Vite dev server). A production image (static
# build served by nginx/similar) is out of scope here.
FROM oven/bun:1

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .

EXPOSE 5173

# --host so the dev server accepts connections from outside the container
# (the browser on the host hitting the published port).
CMD ["bun", "run", "dev", "--", "--host", "0.0.0.0"]
