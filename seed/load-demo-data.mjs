import { CosmosClient } from "@azure/cosmos";
import { AzureCliCredential } from "@azure/identity";
import models from "./models.json" with { type: "json" };
import devices from "./devices.json" with { type: "json" };

const endpoint = process.env.COSMOS_ENDPOINT;
const databaseName = process.env.COSMOS_DATABASE;

if (!endpoint || !databaseName) {
  throw new Error("Set COSMOS_ENDPOINT and COSMOS_DATABASE before running the seed.");
}

const client = new CosmosClient({
  endpoint,
  aadCredentials: new AzureCliCredential(),
});
const database = client.database(databaseName);
const seedData = [
  { containerName: "models", items: models },
  { containerName: "devices", items: devices },
];

for (const { containerName, items } of seedData) {
  const container = database.container(containerName);

  for (const item of items) {
    await container.items.upsert(item);
    console.log(`Saved ${item.id} to ${containerName}`);
  }
}