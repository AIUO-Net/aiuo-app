import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Against real computers: `aiuo-host` from a built PI-Desktop checkout beside this one, or at `PI_DESKTOP_DIR`. */
const src = fileURLToPath(new URL("./src", import.meta.url));
export default defineConfig({ resolve: { alias: { "@": src } }, test: { include: ["test/host/*.test.ts"], testTimeout: 60_000, hookTimeout: 120_000 } });
