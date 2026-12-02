import { expect, it, vi } from "vitest";
import express from "express";
import { withTestServer } from "./helpers/test-server.js";

it("IPv4 루프백에서 응답하고 서버를 닫는다", async () => {
  const app = express();
  app.get("/", (req, res) => res.send(req.socket.localAddress));
  const listen = vi.spyOn(app, "listen");

  const response = await withTestServer(app, (request) => request.get("/"));

  expect(response.status).toBe(200);
  expect(response.text).toBe("127.0.0.1");
  expect(listen.mock.results[0].value.address()).toBeNull();
});

it("요청 검증이 실패해도 서버를 닫는다", async () => {
  const app = express();
  const listen = vi.spyOn(app, "listen");

  await expect(withTestServer(app, (request) => request.get("/").expect(200)))
    .rejects.toThrow("404");

  expect(listen.mock.results[0].value.address()).toBeNull();
});
