// JSON request bodies. Bytes that aren't UTF-8 are read as Windows-1252: on Windows, curl gets its
// command line in that code page, so a "2×" in `curl -d` arrives as a lone 0xD7 byte, not UTF-8.
import express from "express";
import { BadRequestError } from "../core/server/http.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });
const cp1252 = new TextDecoder("windows-1252");

/** The body's JSON; none for an empty body. */
export function parseJsonBody(raw: Buffer): unknown {
  if (!raw.length) return undefined;
  let text: string;
  try {
    text = utf8.decode(raw);
  } catch {
    text = cp1252.decode(raw);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new BadRequestError(`The body isn't JSON: ${(err as Error).message}`);
  }
}

/** Reads JSON bodies: those sent as application/json, or with `anyType`, whatever their type. */
export const jsonBody = (anyType: boolean): express.RequestHandler[] => [
  express.raw({ type: anyType ? () => true : "application/json", limit: "2mb" }),
  (req, _res, next) => {
    if (!Buffer.isBuffer(req.body)) return next();
    try {
      req.body = parseJsonBody(req.body);
      next();
    } catch (err) {
      next(err);
    }
  },
];
