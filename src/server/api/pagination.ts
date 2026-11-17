import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { idSchema } from "../../contracts/resources.ts";
import { ApiError } from "./errors.ts";

const cursorSchema = z.strictObject({
  v: z.literal(1),
  owner: idSchema,
  filter: z.string().regex(/^[a-f0-9]{64}$/),
  tuple: z
    .array(z.union([z.string().max(320), z.number().finite(), z.null()]))
    .min(1)
    .max(5),
});
type CursorTuple = z.infer<typeof cursorSchema>["tuple"];
function filterHash(filters: Record<string, string | number | null>) {
  return createHash("sha256")
    .update(
      JSON.stringify(
        Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)),
      ),
    )
    .digest("hex");
}
export function createCursorCodec(secret: string) {
  if (secret.length < 32)
    throw new Error("Cursor secret must be at least 32 characters");
  const sign = (body: string) =>
    createHmac("sha256", secret).update(body).digest();
  return {
    encode(
      owner: string,
      filters: Record<string, string | number | null>,
      tuple: CursorTuple,
    ) {
      const body = Buffer.from(
        JSON.stringify(
          cursorSchema.parse({
            v: 1,
            owner,
            filter: filterHash(filters),
            tuple,
          }),
        ),
      ).toString("base64url");
      return `${body}.${sign(body).toString("base64url")}`;
    },
    decode(
      cursor: string,
      owner: string,
      filters: Record<string, string | number | null>,
    ): CursorTuple {
      try {
        if (
          cursor.length > 4096 ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(cursor)
        )
          throw new Error();
        const [body, signature] = cursor.split(".");
        const actual = Buffer.from(signature, "base64url");
        const expected = sign(body);
        if (
          actual.length !== expected.length ||
          !timingSafeEqual(actual, expected)
        )
          throw new Error();
        const payload = cursorSchema.parse(
          JSON.parse(Buffer.from(body, "base64url").toString("utf8")),
        );
        if (payload.owner !== owner || payload.filter !== filterHash(filters))
          throw new Error();
        return payload.tuple;
      } catch {
        throw new ApiError("VALIDATION_ERROR");
      }
    },
  };
}
