import "server-only";
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { ApiError } from "../api/errors.ts";

const derive = promisify(argon2);
const cost = { memory: 19 * 1024, passes: 2, parallelism: 1, tagLength: 32 };
const prefix = "$argon2id$v=19$m=19456,t=2,p=1$";
const dummySalt = Buffer.from("82c19afd3690fc6b0d4d176fa6b7b768", "hex");
let inFlight = 0;

async function derivePassword(message: string, nonce: Buffer): Promise<Buffer> {
  // Bound worker-pool work and per-process memory even across distinct IPs.
  if (inFlight >= 4) throw new ApiError("RATE_LIMITED", {}, 1);
  inFlight++;
  try {
    return await derive("argon2id", { ...cost, message, nonce });
  } finally {
    inFlight--;
  }
}

const encode = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const tag = await derivePassword(password, salt);
  return `${prefix}${encode(salt)}$${encode(tag)}`;
}

export async function verifyPassword(
  password: string,
  hash?: string,
): Promise<boolean> {
  const encoded =
    hash?.startsWith(prefix) &&
    /^([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/.exec(
      hash.slice(prefix.length),
    );
  const salt = encoded ? Buffer.from(encoded[1], "base64") : dummySalt;
  const expected = encoded
    ? Buffer.from(encoded[2], "base64")
    : Buffer.alloc(cost.tagLength);
  const tag = await derivePassword(password, salt);
  return timingSafeEqual(expected, tag) && Boolean(encoded);
}
