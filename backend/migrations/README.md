# Migrations

Database migration tooling is intentionally not configured yet.

Current manual schema:

```txt
000001_initial_domain.sql
000002_prompts_git_audit.sql
```

Apply manually for local development:

```sh
psql "$DATABASE_URL" -f migrations/000001_initial_domain.sql
psql "$DATABASE_URL" -f migrations/000002_prompts_git_audit.sql
```

Before adding migration tooling, confirm:

- migration runner: `goose` or `golang-migrate`
- how migrations run in Cloud Run deploys versus admin jobs
