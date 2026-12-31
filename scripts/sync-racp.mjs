/**
 * Vendors the RACP client from a PI-Desktop checkout into `vendor/racp`.
 *
 *   node scripts/sync-racp.mjs [path/to/PI-Desktop]
 *
 * PI-Desktop does not publish its packages. The protocol code is copied as one
 * bundle with its types, so this app never carries a second implementation.
 */
import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { rollup } from "rollup";
import { dts } from "rollup-plugin-dts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const desktop = resolve(process.argv[2] ?? join(app, "../PI-Desktop"));
const client = join(desktop, "packages/racp-client/src");
const shared = join(desktop, "packages/shared/src");
const out = join(app, "vendor/racp");
const cache = join(app, "node_modules/.cache/sync-racp");

const git = (...args) => execFileSync("git", ["-C", desktop, ...args], { encoding: "utf8" }).trim();
const changed = git("status", "--porcelain", "--", "packages/racp-client", "packages/shared");
if (changed) throw new Error(`PI-Desktop has uncommitted protocol changes:\n${changed}`);

const aliases = {
  "@pi-desktop/shared/racp": join(shared, "racp.ts"),
  "@pi-desktop/shared/racp-jsonrpc": join(shared, "racp/jsonrpc.ts"),
};
const external = [/^typebox/, /^@noble\//];

await rm(cache, { recursive: true, force: true });
await mkdir(cache, { recursive: true });
await mkdir(out, { recursive: true });
const entry = join(cache, "entry.ts");
await writeFile(entry, `
export * from ${JSON.stringify(join(client, "index.ts"))};
export { RACP_CHUNK_BYTES, rolesAllowOperation } from ${JSON.stringify(aliases["@pi-desktop/shared/racp"])};
export type {
  RacpApprovalResult, RacpEventEnvelope, RacpInitializeResult, RacpOperation, RacpParams, RacpPermissionMode,
  RacpResult, RacpRole, RacpSession, RacpTurn,
} from ${JSON.stringify(aliases["@pi-desktop/shared/racp"])};
export { LAN_TEMPORARY_PROJECT, deviceAccessLevel, mayApprove } from ${JSON.stringify(join(shared, "lan-webui.ts"))};
export type {
  DeviceAccessLevel, LanConversation, LanExpertConfirmation, LanInputRequest, LanMessage, LanModelCatalog, LanModelOption,
  LanPage, LanProject, LanProposal, LanSession, LanThinking, LanToolApproval,
} from ${JSON.stringify(join(shared, "lan-webui.ts"))};
`);

await build({
  entryPoints: [entry], outfile: join(out, "index.js"), bundle: true, format: "esm", platform: "neutral", target: "es2022",
  alias: aliases, logLevel: "warning", legalComments: "none",
  plugins: [{ name: "external", setup: (context) => context.onResolve({ filter: /^(typebox|@noble\/)/ }, ({ path }) => ({ path, external: true })) }],
});

const types = await rollup({
  input: entry,
  external,
  plugins: [dts({
    compilerOptions: {
      baseUrl: desktop, moduleResolution: 100, module: 99, target: 9, skipLibCheck: true, allowImportingTsExtensions: true, noEmit: true,
      ignoreDeprecations: "6.0", paths: Object.fromEntries(Object.entries(aliases).map(([name, path]) => [name, [path]])),
    },
  })],
});
await types.write({ file: join(out, "index.d.ts"), format: "es" });
await types.close();

const source = { repository: "PI-Desktop", commit: git("rev-parse", "HEAD"), date: git("log", "-1", "--format=%cs") };
await writeFile(join(out, "SOURCE.json"), `${JSON.stringify(source, null, 2)}\n`);
console.log(`vendor/racp ← PI-Desktop ${source.commit.slice(0, 9)}`);
