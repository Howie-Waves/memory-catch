import { fileURLToPath } from 'node:url';

/** The real-world run uses its own port and a throw-away library, so it never touches your Memory-Catch. */
export const REAL_PORT = 17849;
export const REAL_SERVER = `http://127.0.0.1:${REAL_PORT}`;
export const REAL_TMP = fileURLToPath(new URL('../.tmp/real', import.meta.url));
