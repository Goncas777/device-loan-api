import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential, ManagedIdentityCredential } from "@azure/identity";

let client: CosmosClient | undefined;

export function isAzureHost() {
  return Boolean(process.env.WEBSITE_INSTANCE_ID || process.env.IDENTITY_ENDPOINT);
}

export function getCosmosDatabase() {
  const endpoint = process.env.COSMOS_ENDPOINT;
  const databaseName = process.env.COSMOS_DATABASE;

  if (!endpoint || !databaseName) {
    return undefined;
  }

  if (!client) {
    const clientId = process.env.AZURE_CLIENT_ID?.trim();
    const hosted = isAzureHost();
    if (hosted && !clientId) return undefined;

    client = new CosmosClient({
      endpoint,
      aadCredentials: hosted ? new ManagedIdentityCredential({ clientId }) : new AzureCliCredential(),
    });
  }

  return client.database(databaseName);
}
