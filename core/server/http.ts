// The Express plumbing every tool needs: async handlers, errors that become 400/404 responses,
// serving the built client, and starting on a localhost port (from Iris's server/index.ts).
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type { Express, NextFunction, Request, Response } from "express";
import express from "express";

export class NotFoundError extends Error {}
export class BadRequestError extends Error {}

type Handler = (req: Request, res: Response) => unknown | Promise<unknown>;

/** Wraps an async handler so a rejection reaches the error handler. */
export const h =
  (fn: Handler) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res)).catch(next);
  };

export const param = (req: Request, name: string) => String(req.params[name]);

/** Runs `work` until it resolves or the client closes the request (the user cancelled). */
export async function untilClosed<T>(req: Request, res: Response, work: (signal: AbortSignal) => Promise<T>): Promise<T | undefined> {
  const abort = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) abort.abort();
  });
  try {
    return await work(abort.signal);
  } catch (err) {
    // The user cancelled: nobody is waiting for the answer.
    if (abort.signal.aborted) return undefined;
    throw err;
  }
}

export function openBrowser(url: string) {
  const cmd = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

/**
 * Serves the built client (for every path outside /api), adds the error handler, and listens on
 * 127.0.0.1 only. `--open` on the command line opens the app in the browser.
 */
export function startApp(app: Express, opts: { port: number; clientDir: string; name: string; onShutdown?: () => void }) {
  if (fs.existsSync(opts.clientDir)) {
    app.use(express.static(opts.clientDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(opts.clientDir, "index.html")));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof NotFoundError) {
      res.status(404).json({ error: err.message });
      return;
    }
    if (err instanceof BadRequestError) {
      res.status(400).json({ error: err.message });
      return;
    }
    if ((err as { type?: string }).type === "entity.too.large") {
      res.status(413).json({ error: "The request is too large." });
      return;
    }
    console.error(err);
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  });

  const server = app.listen(opts.port, "127.0.0.1", () => {
    const url = `http://localhost:${opts.port}`;
    console.log(`${opts.name} running at ${url}`);
    if (process.argv.includes("--open")) openBrowser(url);
  });
  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${opts.port} is in use: is ${opts.name} already running? Open http://localhost:${opts.port}, or set PORT to use another port.`);
      process.exit(1);
    }
    throw err;
  });
  // Browsers try "localhost" as IPv6 (::1) first. Where nothing answers there, Windows retries the
  // connection instead of refusing it, so every new connection waited ~0.3 s before falling back to
  // 127.0.0.1. Answering on ::1 too makes them immediate. Machines without IPv6 just skip it.
  const v6 = http.createServer(app).listen(opts.port, "::1");
  v6.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code !== "EADDRNOTAVAIL" && err.code !== "EAFNOSUPPORT") console.warn(`Not answering on [::1]:${opts.port} (${err.code}); localhost may be slower.`);
  });

  const shutdown = () => {
    opts.onShutdown?.();
    server.close();
    v6.close();
    setTimeout(() => process.exit(0), 300);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return server;
}
