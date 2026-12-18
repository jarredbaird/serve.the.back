// serve. on Azure: everything the app needs, defined as code (CU-86bd5gn2a, CU-86bd5gn2c).
// Architecture and costs: docs/adr/0001-azure-architecture.md. How to run: infra/README.md.
//
//   az deployment sub create -l eastus -f infra/main.bicep -p infra/main.bicepparam
//
// Re-running it with the same parameters changes nothing.
targetScope = 'subscription'

@description('Azure region for the resource group and most resources.')
param location string = 'eastus'

@description('Static Web Apps (Free) is only offered in a few regions.')
@allowed(['centralus', 'eastus2', 'westus2', 'westeurope', 'eastasia'])
param staticWebAppLocation string = 'eastus2'

@description('Resource group that holds everything.')
param resourceGroupName string = 'rg-serve'

@description('API image. The deploy pipeline replaces it with the image for each commit.')
param apiImage string = 'ghcr.io/jarredbaird/serve.the.back:main'

@description('GitHub repositories whose main branch may deploy (OIDC federated credentials).')
param githubRepos array = [
  'jarredbaird/serve.the.back'
  'jarredbaird/serve.the.front'
]

@description('Extra browser origins the API accepts besides the Static Web App, e.g. the Render site during cut-over.')
param extraCorsOrigins array = []

@description('Email for the budget and alert notifications.')
param alertEmail string

@description('Monthly budget in USD; you get an email at 80% actual and 100% forecast.')
param monthlyBudget int = 5

@description('First day of the month the budget starts counting from (YYYY-MM-01). Leave it unchanged after the first run.')
param budgetStartDate string = '2026-12-01'

@description('Neon connection string. Only needed on the first run or to change it; an empty value keeps the one in Key Vault.')
@secure()
param databaseUrl string = ''

@description('JWT signing secret. Only needed on the first run or to change it; an empty value keeps the one in Key Vault.')
@secure()
param secretKey string = ''

@description('Synthetic availability test on /health. Off by default: it wakes the scaled-to-zero API and costs money (see infra/README.md).')
param enableAvailabilityTest bool = false

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: resourceGroupName
  location: location
  tags: {
    app: 'serve'
  }
}

module serve 'modules/serve.bicep' = {
  scope: rg
  name: 'serve'
  params: {
    location: location
    staticWebAppLocation: staticWebAppLocation
    apiImage: apiImage
    githubRepos: githubRepos
    extraCorsOrigins: extraCorsOrigins
    alertEmail: alertEmail
    monthlyBudget: monthlyBudget
    budgetStartDate: budgetStartDate
    databaseUrl: databaseUrl
    secretKey: secretKey
    enableAvailabilityTest: enableAvailabilityTest
  }
}

// Paste these three into the GitHub repos' Actions *variables* (not secrets).
output AZURE_CLIENT_ID string = serve.outputs.deployClientId
output AZURE_TENANT_ID string = tenant().tenantId
output AZURE_SUBSCRIPTION_ID string = subscription().subscriptionId

output resourceGroup string = rg.name
output apiUrl string = serve.outputs.apiUrl
output siteUrl string = serve.outputs.siteUrl
