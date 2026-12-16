const assert = require("node:assert/strict");
const test = require("node:test");
const {
  readReservationModelId,
} = require("../dist/src/reservations/read-reservation-model-id.js");

test("reads the model ID and trims surrounding spaces", () => {
  const body = { modelId: " dell-latitude-5440 " };

  assert.equal(readReservationModelId(body), "dell-latitude-5440");
});

test("rejects a missing, blank or non-text model ID", () => {
  for (const body of [null, {}, { modelId: " " }, { modelId: 123 }]) {
    assert.equal(readReservationModelId(body), undefined);
  }
});