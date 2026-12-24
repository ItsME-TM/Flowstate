/** A real secret is 64 characters; anything outside these lengths isn't worth asking the database about. */
const MIN_SECRET = 32;
const MAX_SECRET = 200;

/**
 * The secret from "Authorization: Bearer <secret>", or null. Only the header counts: one in the
 * address would end up in logs and browser history.
 */
export function bearerSecret(authorization: string | null): string | null {
  const secret = authorization?.match(/^Bearer\s+([\x21-\x7e]+)$/i)?.[1];
  if (!secret || secret.length < MIN_SECRET || secret.length > MAX_SECRET) return null;
  return secret;
}
