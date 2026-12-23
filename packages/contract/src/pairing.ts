import { z } from 'zod';

/**
 * Which browser extensions may use the service: any extension in the browser can reach a local port. The first
 * Memory-Catch extension that connects is accepted; any further one waits until the user allows it. Every
 * extension identifies itself with a secret it made up when it was installed (header EXTENSION_TOKEN_HEADER:
 * `<extension id>.<secret>`), so the same extension in two browsers counts as two.
 */
export const ConnectedExtension = z.object({
  /** Handle for the routes below. */
  id: z.string(),
  /** The browser it runs in, as far as that can be told ("Microsoft Edge"). */
  browser: z.string().nullable(),
  state: z.enum(['allowed', 'waiting', 'blocked']),
  /** When it was allowed or blocked, or first asked. */
  since: z.string(),
  lastSeenAt: z.string().nullable(),
  /** From before 0.2: it cannot introduce itself, so it has to be updated before it can be allowed. */
  outdated: z.boolean(),
});
export type ConnectedExtension = z.infer<typeof ConnectedExtension>;

/** Waiting ones first. */
export const PairingStatus = z.object({ extensions: z.array(ConnectedExtension) });
export type PairingStatus = z.infer<typeof PairingStatus>;

/** `allow: false` blocks it for good; DELETE forgets it, so that it can ask again. */
export const AnswerPairingRequest = z.object({ allow: z.boolean() });
export type AnswerPairingRequest = z.infer<typeof AnswerPairingRequest>;
