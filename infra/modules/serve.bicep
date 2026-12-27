// Every serve. resource inside the resource group. Called by ../main.bicep.
targetScope = 'resourceGroup'

param location string
param staticWebAppLocation string
param apiImage string
param githubRepos array
param extraCorsOrigins array
param alertEmail string
param monthlyBudget int
param budgetStartDate string
@secure()
param databaseUrl string
@secure()
param secretKey string
param enableAvailabilityTest bool

var tags = {
  app: 'serve'
}
var suffix = uniqueString(resourceGroup().id)

// Built-in role definition IDs (public, the same in every tenant; not secrets)
var contributorRole = 'b24988ac-6180-42a0-ab88-20f7382dd24c' // ggignore
var communicationEmailOwnerRole = '09976791-48a7-449e-bb21-39d1a415f350' // ggignore
var keyVaultSecretsUserRole = '4633458b-17de-408a-b874-0445c86b69e6' // ggignore

// ---------------------------------------------------------------------------
// Logs: one Log Analytics workspace; Application Insights is built on it.
// ---------------------------------------------------------------------------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-serve'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
    // About 4.5 GB a month at most, inside the 5 GB monthly free allowance.
    workspaceCapping: {
      dailyQuotaGb: json('0.15')
    }
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: 'appi-serve'
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
    IngestionMode: 'LogAnalytics'
  }
}

// ---------------------------------------------------------------------------
// Identities
// ---------------------------------------------------------------------------
// The API and the migration job use this identity to read Key Vault secrets.
resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-serve-api'
  location: location
  tags: tags
}

// GitHub Actions signs in as this identity through OIDC: no keys stored in GitHub.
resource deployIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-serve-deploy'
  location: location
  tags: tags
}

// Azure allows only one federated-credential write at a time per identity.
@batchSize(1)
resource githubFederation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = [
  for repo in githubRepos: {
    parent: deployIdentity
    name: 'github-${replace(replace(repo, '/', '-'), '.', '-')}-main'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${repo}:ref:refs/heads/main'
      audiences: [
        'api://AzureADTokenExchange'
      ]
    }
  }
]

// The pipeline may update the apps in this resource group, and nothing outside it.
resource deployContributor 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, deployIdentity.id, contributorRole)
  properties: {
    principalId: deployIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', contributorRole)
  }
}

// ---------------------------------------------------------------------------
// Key Vault: DATABASE_URL and SECRET_KEY live here, never in app settings or GitHub.
// ---------------------------------------------------------------------------
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-serve-${suffix}'
  location: location
  tags: tags
  properties: {
    tenantId: tenant().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

// Written only when a value is passed, so later runs keep what is already there.
resource databaseUrlSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(databaseUrl)) {
  parent: vault
  name: 'database-url'
  properties: {
    value: databaseUrl
  }
}

resource secretKeySecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(secretKey)) {
  parent: vault
  name: 'secret-key'
  properties: {
    value: secretKey
  }
}

resource apiReadsSecrets 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: vault
  name: guid(vault.id, apiIdentity.id, keyVaultSecretsUserRole)
  properties: {
    principalId: apiIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUserRole)
  }
}

// ---------------------------------------------------------------------------
// Front end: Static Web Apps, Free plan.
// ---------------------------------------------------------------------------
resource site 'Microsoft.Web/staticSites@2023-12-01' = {
  name: 'swa-serve'
  location: staticWebAppLocation
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {
    stagingEnvironmentPolicy: 'Disabled'
    allowConfigFileUpdates: true
  }
}

// ---------------------------------------------------------------------------
// Email: Azure Communication Services (CU-1k5vxj9fudk), for password resets.
// The Azure-managed domain needs no DNS but sends at most 10 emails an hour.
// With a custom domain, add it here and link it instead.
// ---------------------------------------------------------------------------
resource emailService 'Microsoft.Communication/emailServices@2023-04-01' = {
  name: 'email-serve-${suffix}'
  location: 'global'
  tags: tags
  properties: {
    dataLocation: 'United States'
  }
}

resource emailDomain 'Microsoft.Communication/emailServices/domains@2023-04-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  tags: tags
  properties: {
    domainManagement: 'AzureManaged'
    userEngagementTracking: 'Disabled'
  }
}

resource communication 'Microsoft.Communication/communicationServices@2023-04-01' = {
  name: 'acs-serve-${suffix}'
  location: 'global'
  tags: tags
  properties: {
    dataLocation: 'United States'
    linkedDomains: [
      emailDomain.id
    ]
  }
}

// The API sends as its managed identity, so there is no key to keep in Key Vault.
resource apiSendsEmail 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: communication
  name: guid(communication.id, apiIdentity.id, communicationEmailOwnerRole)
  properties: {
    principalId: apiIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', communicationEmailOwnerRole)
  }
}

// ---------------------------------------------------------------------------
// API: Container Apps, Consumption plan, scales to zero.
// ---------------------------------------------------------------------------
resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: 'cae-serve'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

var keyVaultSecrets = [
  {
    name: 'database-url'
    keyVaultUrl: '${vault.properties.vaultUri}secrets/database-url'
    identity: apiIdentity.id
  }
  {
    name: 'secret-key'
    keyVaultUrl: '${vault.properties.vaultUri}secrets/secret-key'
    identity: apiIdentity.id
  }
]

var corsOrigins = concat(['https://${site.properties.defaultHostname}'], extraCorsOrigins)

resource api 'Microsoft.App/containerApps@2025-01-01' = {
  name: 'ca-serve-api'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${apiIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3001
        transport: 'auto'
        allowInsecure: false
      }
      secrets: keyVaultSecrets
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'PORT', value: '3001' }
            { name: 'CORS_ORIGIN', value: join(corsOrigins, ',') }
            { name: 'AZURE_CLIENT_ID', value: apiIdentity.properties.clientId }
            { name: 'EMAIL_ENDPOINT', value: 'https://${communication.properties.hostName}' }
            { name: 'EMAIL_SENDER', value: 'DoNotReply@${emailDomain.properties.fromSenderDomain}' }
            { name: 'SITE_URL', value: 'https://${site.properties.defaultHostname}' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'SECRET_KEY', secretRef: 'secret-key' }
          ]
          probes: [
            {
              // Ready only when the database answers.
              type: 'Readiness'
              httpGet: {
                path: '/health'
                port: 3001
              }
              initialDelaySeconds: 2
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              // Restart only if the process stops listening, not when Neon is slow.
              type: 'Liveness'
              tcpSocket: {
                port: 3001
              }
              periodSeconds: 30
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: 2
        cooldownPeriod: 300
        rules: [
          {
            name: 'http'
            http: {
              metadata: {
                concurrentRequests: '20'
              }
            }
          }
        ]
      }
    }
  }
  dependsOn: [
    apiReadsSecrets
    databaseUrlSecret
    secretKeySecret
  ]
}

// Migrations run as a one-off job that the deploy pipeline starts before
// rolling out a new API image.
resource migrateJob 'Microsoft.App/jobs@2025-01-01' = {
  name: 'caj-serve-migrate'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${apiIdentity.id}': {}
    }
  }
  properties: {
    environmentId: environment.id
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      secrets: [
        keyVaultSecrets[0]
      ]
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: apiImage
          command: [
            'node'
            'migrate.js'
            'up'
          ]
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
          ]
        }
      ]
    }
  }
  dependsOn: [
    apiReadsSecrets
    databaseUrlSecret
  ]
}

// ---------------------------------------------------------------------------
// Alerts and guardrails
// ---------------------------------------------------------------------------
resource alertEmailGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: 'ag-serve-email'
  location: 'global'
  tags: tags
  properties: {
    groupShortName: 'serve'
    enabled: true
    emailReceivers: [
      {
        name: 'owner'
        emailAddress: alertEmail
        useCommonAlertSchema: true
      }
    ]
  }
}

// Free (first 10 metric time series are free) and doesn't wake the API:
// fires when real requests start failing.
resource serverErrorsAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'alert-serve-api-5xx'
  location: 'global'
  tags: tags
  properties: {
    description: 'The serve. API returned more than 5 server errors in 15 minutes.'
    severity: 2
    enabled: true
    scopes: [
      api.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    autoMitigate: true
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: 'server-errors'
          metricNamespace: 'Microsoft.App/containerApps'
          metricName: 'Requests'
          dimensions: [
            {
              name: 'statusCodeCategory'
              operator: 'Include'
              values: [
                '5xx'
              ]
            }
          ]
          operator: 'GreaterThan'
          threshold: 5
          timeAggregation: 'Total'
        }
      ]
    }
    actions: [
      {
        actionGroupId: alertEmailGroup.id
      }
    ]
  }
}

// Optional synthetic check of /health every 15 minutes from one location.
resource healthTest 'Microsoft.Insights/webtests@2022-06-15' = if (enableAvailabilityTest) {
  name: 'webtest-serve-health'
  location: location
  tags: union(tags, {
    'hidden-link:${appInsights.id}': 'Resource'
  })
  kind: 'standard'
  properties: {
    SyntheticMonitorId: 'webtest-serve-health'
    Name: 'serve. API /health'
    Enabled: true
    Kind: 'standard'
    Frequency: 900
    Timeout: 30
    RetryEnabled: true
    Locations: [
      {
        Id: 'us-va-ash-azr'
      }
    ]
    Request: {
      RequestUrl: 'https://${api.properties.configuration.ingress.fqdn}/health'
      HttpVerb: 'GET'
      ParseDependentRequests: false
    }
    ValidationRules: {
      ExpectedHttpStatusCode: 200
      SSLCheck: true
      SSLCertRemainingLifetimeCheck: 7
    }
  }
}

resource healthTestAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (enableAvailabilityTest) {
  name: 'alert-serve-api-health'
  location: 'global'
  tags: union(tags, {
    'hidden-link:${appInsights.id}': 'Resource'
    'hidden-link:${healthTest.id}': 'Resource'
  })
  properties: {
    description: 'The serve. API /health check failed.'
    severity: 1
    enabled: true
    scopes: [
      healthTest.id
      appInsights.id
    ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.WebtestLocationAvailabilityCriteria'
      webTestId: healthTest.id
      componentId: appInsights.id
      failedLocationCount: 1
    }
    actions: [
      {
        actionGroupId: alertEmailGroup.id
      }
    ]
  }
}

// Email at 80% of the monthly budget spent, and when the forecast passes 100%.
resource budget 'Microsoft.Consumption/budgets@2023-11-01' = {
  name: 'budget-serve'
  properties: {
    category: 'Cost'
    amount: monthlyBudget
    timeGrain: 'Monthly'
    timePeriod: {
      startDate: budgetStartDate
    }
    notifications: {
      actual80: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 80
        thresholdType: 'Actual'
        contactEmails: [
          alertEmail
        ]
      }
      forecast100: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 100
        thresholdType: 'Forecasted'
        contactEmails: [
          alertEmail
        ]
      }
    }
  }
}

output deployClientId string = deployIdentity.properties.clientId
output apiUrl string = 'https://${api.properties.configuration.ingress.fqdn}'
output siteUrl string = 'https://${site.properties.defaultHostname}'
