// Values come from environment variables so nothing private is committed.
//   export ALERT_EMAIL=you@example.com
//   export SERVE_DATABASE_URL='postgresql://...neon.tech/...?sslmode=require'   # first run only
//   export SERVE_SECRET_KEY="$(openssl rand -hex 32)"                          # first run only
using 'main.bicep'

param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
param databaseUrl = readEnvironmentVariable('SERVE_DATABASE_URL', '')
param secretKey = readEnvironmentVariable('SERVE_SECRET_KEY', '')
