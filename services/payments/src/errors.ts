import type { FastifyInstance } from "fastify";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) { super(message); }
}

export const envelope = (code: string, message: string, details: Record<string, unknown> = {}) =>
  ({ error: { code, message, details } });

export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: Error, _req, reply) => {
    if (err instanceof AppError) return reply.status(err.status).send(envelope(err.code, err.message, err.details));
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) return reply.status(status).send(envelope("INVALID_REQUEST", err.message));
    return reply.status(500).send(envelope("INTERNAL_ERROR", "unexpected error"));
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send(envelope("NOT_FOUND", "route not found")));
}
