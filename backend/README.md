# The Guy API

The API builds independently of Expo. Run these commands in PowerShell from
`backend/` with Node 24 and a dedicated PostgreSQL database.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd test
Copy-Item .env.example .env
```

Set your local database URL in `.env`. Then apply the migrations and start the API.

```powershell
npm.cmd run db:migrate
npm.cmd start
```

The default address is `http://127.0.0.1:3000`. `/health/live` checks the
listener. `/health/ready` returns `503` if the database is unreachable or its
migration history differs from this build. Run migrations before starting a new
release. An applied migration is immutable. Add the next numbered SQL file for
schema changes.

Set `TEST_DATABASE_URL` to a separate, disposable PostgreSQL database and run
`npm.cmd run test:integration` to exercise the migrations on a real database.

Build the NAS image with `docker build -t wditgf-api:local .` from `backend/`.
Set `DATABASE_URL_FILE` to a mounted secret containing the connection URL.
Keep the API HTTP listener and PostgreSQL on the private deployment network.
The NAS HTTPS proxy provides the public-facing API URL.
