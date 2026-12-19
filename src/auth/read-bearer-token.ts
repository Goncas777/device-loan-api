import type { HttpRequest } from "@azure/functions";

export function readBearerToken(request: HttpRequest): string | undefined {
  const authorization = request.headers.get("authorization");
  if (!authorization) {
    return undefined;
  }

  const match = /^Bearer +([a-z0-9._~+\/-]+=*)$/i.exec(authorization);
  return match?.[1];
}
