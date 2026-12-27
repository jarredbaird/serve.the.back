# serve. on Azure: infrastructure as code

Everything serve. needs in Azure is defined in Bicep here, following [ADR 0001](../docs/adr/0001-azure-architecture.md). One command creates it, and running it again changes nothing.

| File | What it defines |
|---|---|
| [`main.bicep`](main.bicep) | Subscription level: the `rg-serve` resource group, then the module below. Prints the values GitHub needs. |
| [`modules/serve.bicep`](modules/serve.bicep) | Log Analytics + Application Insights, Key Vault and its secrets, the API Container App and its migration job, the Static Web App, the deploy identity for GitHub Actions (OIDC), alerts and the $5 budget. |
| [`main.bicepparam`](main.bicepparam) | Parameters, read from environment variables so nothing private is committed. |

## What gets created

| Resource | Name | Notes |
|---|---|---|
| Resource group | `rg-serve` | Everything below lives here, so deleting it removes all of it. |
| Log Analytics workspace | `log-serve` | 30-day retention, daily cap 0.15 GB (inside the 5 GB/month free allowance). |
| Application Insights | `appi-serve` | Workspace-based, on `log-serve`. |
| Key Vault | `kv-serve-<unique>` | RBAC mode. Holds `database-url` (Neon) and `secret-key` (JWT). |
| Managed identity | `id-serve-api` | Lets the API and migration job read the two secrets (Key Vault Secrets User), and the API send email (Communication and Email Service Owner on `acs-serve-<unique>`). |
| Managed identity | `id-serve-deploy` | GitHub Actions signs in as this through OIDC federated credentials for `main` of both repos. Contributor on `rg-serve` only. |
| Container Apps environment | `cae-serve` | Consumption plan; container logs go to `log-serve`. |
| Container App | `ca-serve-api` | The API image from ghcr.io, 0.25 vCPU / 0.5 GiB, scales 0 to 2, readiness probe on `/health`. |
| Container Apps job | `caj-serve-migrate` | Runs `node migrate.js up`; the deploy pipeline starts it before each rollout. |
| Static Web App | `swa-serve` | Free plan, in `eastus2` (Free is only offered in a few regions). |
| Communication Services + email domain | `acs-serve-<unique>`, `email-serve-<unique>` | Sends password reset emails from an Azure-managed `azurecomm.net` address. No key: the API signs in as `id-serve-api`. Limits: 5 emails a minute, 10 an hour. |
| Action group + alerts | `ag-serve-email`, `alert-serve-api-5xx` | Email when the API returns more than 5 server errors in 15 minutes. |
| Budget | `budget-serve` | $5/month: email at 80% actual and at 100% forecast. |

Optional (`enableAvailabilityTest=true`): a standard availability test on `/health` every 15 minutes from one location, with an alert. It is **off by default**, see Cost.

## Cost

Prices checked 2026-12-18 (Container Apps: $0.000024 per vCPU-second and $0.000003 per GiB-second after a free monthly grant of 180,000 vCPU-s, 360,000 GiB-s and 2M requests per subscription). Re-check with the [pricing calculator](https://azure.microsoft.com/pricing/calculator/) before applying.

| Resource | Expected monthly cost |
|---|---|
| Container App + migration job (scale to zero) | $0, inside the free grant at church-volunteer traffic |
| Static Web App (Free) | $0 |
| Log Analytics / App Insights (capped below 5 GB) | $0 |
| Key Vault (a few thousand secret reads) | under $0.10 |
| Email ($0.00025 each plus $0.00012 per MB, checked 2026-12-27) | under $0.01 |
| Metric alert on 5xx (1 time series; first 10 free) | $0 |
| Budget, identities, role assignments | $0 |
| **Total** | **about $0 to $1** |

Why the availability test is off: each check wakes the API, which then stays up for the 5-minute cooldown. Every 15 minutes that is about a third of the month awake, roughly 237,000 vCPU-seconds, so about **$1.70 of Container Apps time over the free grant plus about $1.70 for the test runs** (2,880 runs at roughly $0.0006 each). It also wakes Neon each time. The 5xx alert covers real failures for free; the pipeline smoke-tests `/health` on every deploy.

## Run it

Needs the Azure CLI (`az login`) with **Owner** (or Contributor + User Access Administrator) on the subscription, because it creates role assignments.

```bash
export ALERT_EMAIL=you@example.com
# First run only (later runs keep what's in Key Vault when these are unset):
export SERVE_DATABASE_URL='postgresql://...neon.tech/...?sslmode=require'
export SERVE_SECRET_KEY="$(openssl rand -hex 32)"

az deployment sub what-if  -l eastus -f infra/main.bicep -p infra/main.bicepparam   # preview
az deployment sub create   -l eastus -f infra/main.bicep -p infra/main.bicepparam   # apply
```

Before the first run, the API image must exist: merge the Docker and deploy pipeline pull requests so `ghcr.io/jarredbaird/serve.the.back:main` is published (public, like the repo).

Then copy the `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` outputs into **Actions secrets** (Settings > Secrets and variables > Actions > Secrets) in both repos. They are identifiers rather than passwords, but both repos are public, and GitHub prints variables in the run logs while it hides secrets. The pipelines skip the Azure steps until they're set.

Changing a secret later: set the matching `SERVE_...` variable and re-run, or `az keyvault secret set`. The API picks up new values on its next revision.

Notes:
- A changed `SECRET_KEY` signs everyone out.
- Re-running sets the API image back to `:main`, which is the newest main build, so it only starts a new revision.
- Key Vault keeps deleted vaults for 7 days. To recreate from scratch within that window, purge it: `az keyvault purge -n kv-serve-<unique>`.
- If the first run fails with a Key Vault access error, the new role assignment hadn't reached Key Vault yet; run it again.

## Read-only access (Azure overview)

The [Azure overview](../.github/workflows/azure-overview.yml) workflow lists the subscription's resource groups and resources and the state of the API and the site, so you (or Claude) can look at Azure without the portal. Run it from Actions > Azure overview > **Run workflow**; the result is in the run's summary.

It signs in as its own identity, `id-serve-reader`, which has only the **Reader** role on the subscription. Reader can't change anything and can't read Key Vault secrets, keys or connection strings. It's kept apart from the deploy identity:

- It lives in its own resource group, `rg-serve-reader`, so the deploy identity (Contributor on `rg-serve`) can't change it.
- Its federated credential trusts only the `azure-read` GitHub environment (`repo:jarredbaird/serve.the.back:environment:azure-read`), which only this workflow uses. The deploy identity trusts only `ref:refs/heads/main`, so neither workflow can sign in as the other's identity.

This repo is public, so anyone can read a run's log. The workflow prints names, types, regions and states only. The ids it signs in with are Actions secrets, so GitHub hides them in the log.

Set it up once, with Owner (or User Access Administrator) on the subscription:

```bash
SUBSCRIPTION_ID=$(az account show --query id -o tsv)

az group create -n rg-serve-reader -l eastus
az identity create -g rg-serve-reader -n id-serve-reader

PRINCIPAL_ID=$(az identity show -g rg-serve-reader -n id-serve-reader --query principalId -o tsv)
READER_CLIENT_ID=$(az identity show -g rg-serve-reader -n id-serve-reader --query clientId -o tsv)

az role assignment create \
  --assignee-object-id "$PRINCIPAL_ID" --assignee-principal-type ServicePrincipal \
  --role Reader --scope "/subscriptions/$SUBSCRIPTION_ID"

az identity federated-credential create \
  -g rg-serve-reader --identity-name id-serve-reader -n github-serve-the-back-azure-read \
  --issuer https://token.actions.githubusercontent.com \
  --subject repo:jarredbaird/serve.the.back:environment:azure-read \
  --audiences api://AzureADTokenExchange

echo "$READER_CLIENT_ID"
```

Then add the printed client id as the **`AZURE_READER_CLIENT_ID`** Actions secret in this repo (Settings > Secrets and variables > Actions > Secrets), or run `gh secret set AZURE_READER_CLIENT_ID -R jarredbaird/serve.the.back -b "$READER_CLIENT_ID"`. It's an identifier, but as a secret GitHub keeps it out of the public log. The workflow also reads the `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` secrets the deploy already uses. GitHub creates the `azure-read` environment on the first run.

A new role assignment can take a few minutes to apply, so a run right after setup may fail to sign in once.

To remove it all: `az group delete -n rg-serve-reader` (deleting the identity also ends its role assignment, which you can tidy with `az role assignment list --role Reader --scope "/subscriptions/$SUBSCRIPTION_ID"`).
