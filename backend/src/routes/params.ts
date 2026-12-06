import type { Request } from "express";
import { toId } from "../http/ids";
import { notFound } from "../services/simulations";

/** A numeric route parameter; anything malformed answers 404 like a missing record. */
export function idParam(req: Request, name: string): number {
  const id = toId(req.params[name]);
  if (id === null) throw notFound();
  return id;
}
