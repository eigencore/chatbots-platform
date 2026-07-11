# Migrations

Migrations are plain SQL files run by [golang-migrate](https://github.com/golang-migrate/migrate).

Naming: `NNNNNN_short_description.up.sql` plus a matching `.down.sql`. Never edit an applied migration — schema changes always go in a new numbered pair.

```txt
000001_initial_domain.up.sql / .down.sql
000002_prompts_git_audit.up.sql / .down.sql
```

## Local development

`docker compose up` runs the `migrate` service automatically after Postgres is healthy and before the backend starts. Nothing manual is required.

Run migrations by hand (CLI or Docker image):

```sh
# with the migrate CLI installed (brew install golang-migrate)
migrate -path backend/migrations -database "$DATABASE_URL" up

# or without installing anything
docker compose run --rm migrate up
```

Roll back the most recent migration:

```sh
migrate -path backend/migrations -database "$DATABASE_URL" down 1
```

Check the current version:

```sh
migrate -path backend/migrations -database "$DATABASE_URL" version
```

golang-migrate tracks state in the `schema_migrations` table. If a migration fails halfway, the version is marked dirty and must be resolved manually (`migrate ... force <version>`) after fixing the database.

## Deploys

In Cloud Run deploys, run the same `migrate up` as a release step (admin job) before rolling the new revision. Do not run migrations from the serving binary.
