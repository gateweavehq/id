/** The preview's browser-test port, and the stand-in app's on the next one. */
export const E2E_PORT = Number(process.env.ID_E2E_PORT) || 4732;
export const APP_PORT = E2E_PORT + 1;
