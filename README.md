# device-loan-api

## Seed the development database

Open the repository in the Dev Container. Sign in to Azure CLI with an
account that has the Cosmos DB Built-in Data Contributor role on both
the `models` and `devices` containers.

```bash
npm ci

export COSMOS_ENDPOINT="$(az cosmosdb show \
  --resource-group rg-device-loan-dev \
  --name cosmos-device-loan-dev-gv \
  --query documentEndpoint \
  --output tsv)"

COSMOS_DATABASE=device-loan node seed/load-demo-data.mjs
```

The script loads two models and three devices. Expect five `Saved` lines.
Running it again updates the demo records using the same IDs.