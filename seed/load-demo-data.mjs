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
const modelsContainer = database.container("models");

for (const model of models) {
  await modelsContainer.items.upsert(model);
  console.log(`Saved ${model.id} to models`);
}

const loanStateContainer = database.container("loan-state");

for (const device of devices) {
  try {
    await loanStateContainer.items.create({
      ...device,
      type: "device",
      poolId: "main-campus",
    });
    console.log(`Created ${device.id} in loan-state`);
  } catch (error) {
    if (Number(error?.code) !== 409) {
      throw error;
    }

    console.log(`Already exists: ${device.id}`);
  }
}