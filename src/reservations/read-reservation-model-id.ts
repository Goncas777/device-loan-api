export function readReservationModelId(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("modelId" in body)) {
    return undefined;
  }

  const modelId = body.modelId;

  if (typeof modelId !== "string") {
    return undefined;
  }

  return modelId.trim() || undefined;
}