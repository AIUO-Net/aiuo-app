import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

/** A PI-Desktop checkout with built packages; see its `scripts/e2e-remote-host.mjs` for what it needs. */
export const DESKTOP = resolve(process.env.PI_DESKTOP_DIR ?? join(import.meta.dirname, "../../../PI-Desktop"));
const cli = join(DESKTOP, "apps/aiuo-host/dist/cli.js");
const sidecar = join(DESKTOP, "packages/agent-runtime/dist-bundle/sidecar.js");
const hostCore = process.env.PI_DESKTOP_HOST_BIN ?? join(DESKTOP, "target/debug/pi-desktop-host-core");
export const canRunHost = [cli, sidecar, hostCore].every((path) => existsSync(path));

/** Phones are served on a network address only, never on loopback. */
export const address = Object.values(networkInterfaces()).flat().find((entry) => entry && !entry.internal && entry.family === "IPv4")?.address;

export type AiuoHost = Awaited<ReturnType<typeof startAiuoHost>>;

/** A real computer as a phone sees it: `aiuo-host` on this machine's address, with a folder of its own. */
export async function startAiuoHost(options: { projects?: string[]; port?: number } = {}) {
  // Short on purpose: the Host's admin socket path has a system limit.
  const dir = await realpath(await mkdtemp(join(tmpdir(), "aiuo-")));
  const projects = Object.fromEntries((options.projects ?? ["project"]).map((name) => [name, join(dir, name)]));
  for (const [name, path] of Object.entries(projects)) {
    await mkdir(path);
    await writeFile(join(path, "README.md"), `# ${name}\n`);
  }
  const env = { ...process.env, HOME: dir, USERPROFILE: dir };
  let child: ReturnType<typeof spawn> | null = null;
  let port = options.port ?? 0;

  async function start(): Promise<void> {
    const started = spawn(process.execPath, [cli, "--data-dir", dir, "--host", address!, "--port", String(port), "--host-core", hostCore, "--sidecar", sidecar, "--browse-root", dir, "--log-level", "error"],
      { stdio: ["ignore", "pipe", process.env.DEBUG_HOST ? "inherit" : "ignore"], env });
    child = started;
    port = await new Promise<number>((ready, fail) => {
      let output = "";
      started.once("exit", (code) => fail(new Error(`aiuo-host exited with ${code}: ${output}`)));
      started.stdout!.on("data", (chunk) => {
        output += String(chunk);
        const line = output.split("\n").find((entry) => entry.startsWith("AIUO_HOST_READY ") && entry.endsWith("}"));
        if (line) ready((JSON.parse(line.slice("AIUO_HOST_READY ".length)) as { port: number }).port);
      });
    });
  }
  async function stop(): Promise<void> {
    const running = child;
    child = null;
    if (!running || running.exitCode !== null) return;
    await new Promise<void>((done) => {
      const force = setTimeout(() => running.kill("SIGKILL"), 8_000);
      running.once("exit", () => { clearTimeout(force); done(); });
      running.kill("SIGTERM");
    });
  }
  await start();
  return {
    projects,
    get port() { return port; },
    start,
    stop,
    /** What the owner of the computer runs to show a code. */
    async pairingCode(): Promise<string> {
      const { stdout } = await promisify(execFile)(process.execPath, [cli, "pair", "--data-dir", dir], { env });
      return stdout.trim();
    },
    async dispose() {
      await stop();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
