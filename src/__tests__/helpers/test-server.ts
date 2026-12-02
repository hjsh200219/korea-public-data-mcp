import { once } from "node:events";
import type { Express } from "express";
import supertest, { type Response } from "supertest";

export async function withTestServer(
  app: Express,
  send: (request: ReturnType<typeof supertest>) => PromiseLike<Response>,
): Promise<Response> {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await send(supertest(server));
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
}
