import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential } from "@azure/identity";

let client: CosmosClient | undefined;

export function getCosmosDatabase() {
  const endpoint = process.env.COSMOS_ENDPOINT;
  const databaseName = process.env.COSMOS_DATABASE;

  if (!endpoint || !databaseName) {
    return undefined;
  }

  client ??= new CosmosClient({
    endpoint,
    aadCredentials: new AzureCliCredential(),
  });

  return client.database(databaseName);
}