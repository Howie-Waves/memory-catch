/**
 * Ports used by the end-to-end run (kept away from a real Memory-Catch on 7749). With another
 * MC_E2E_PORT, parts of the suite can run at the same time, each with its own service and data.
 */
export const SERVER_PORT = Number(process.env.MC_E2E_PORT ?? 17749);
export const SITE_PORT = SERVER_PORT + 1;
export const SERVER = `http://127.0.0.1:${SERVER_PORT}`;
export const SITE = `http://127.0.0.1:${SITE_PORT}`;
