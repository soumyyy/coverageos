import Fastify, { FastifyInstance } from "fastify";

export function buildServer(): FastifyInstance {
  const app = Fastify({ logger: false });
  app.get("/health", async () => ({ ok: true, mode: process.env.PINE_MODE ?? "mock" }));
  return app;
}
