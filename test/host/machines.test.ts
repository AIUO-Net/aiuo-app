import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket as NodeWebSocket } from "ws";

import { newId } from "@/lib/id";
import { mergeRecent } from "@/machines/catalog";
import { MachineLink } from "@/machines/link";
import { pairFailure, pairMachine, readPairing } from "@/machines/pairing";
import { RemoteConversation, type ConversationState } from "@/machines/remote-conversation";
import type { Machine } from "@/machines/types";
import { base64urlnopad, generateNoiseKeyPair } from "@/racp";

import { startModel, type Script } from "../support/model";
import { address, canRunHost, startAiuoHost, type AiuoHost } from "../support/aiuo-host";

const WebSocket = NodeWebSocket as unknown as typeof globalThis.WebSocket;
const client = { name: "aiuo-app-test", version: "1" };
const until = <T>(check: () => T, timeout = 20_000) => vi.waitFor(check, { timeout, interval: 25 });

/** The model does what the request says. */
const script: Script = ({ user, toolResult }) => {
  if (toolResult !== null) return { text: [`Result: ${toolResult.slice(0, 200)}`] };
  if (user.startsWith("run ")) return { tools: [{ name: "Bash", args: { command: user.slice(4), description: "Test command" } }] };
  if (user === "ask") return { tools: [{ name: "asktool", args: { questions: [{ question: "Which one?", options: ["Red", { label: "Blue", description: "Like the sky" }] }] } }] };
  if (user === "wait") return { text: ["Thinking"], hang: true };
  return { text: ["One ", "two ", "three."], gapMs: 60 };
};

type Computer = { host: AiuoHost; machine: Machine; token: string; link: MachineLink; projectId: string };

describe.skipIf(!canRunHost || !address)("real computers", () => {
  let model: Awaited<ReturnType<typeof startModel>>;
  let mini: Computer;
  let server: Computer;
  const links: MachineLink[] = [];

  function connect(machine: Machine, token: string | null): MachineLink {
    const link = new MachineLink(machine, { client, WebSocket, token: async () => token });
    links.push(link);
    void link.start();
    return link;
  }
  async function addComputer(name: string): Promise<Computer> {
    const host = await startAiuoHost({ projects: [name] });
    const { machine: paired, token } = await pairMachine(readPairing(await host.pairingCode())!, { label: "Test phone", client, WebSocket });
    const machine: Machine = { ...paired, name, kind: "mini" };
    const link = connect(machine, token);
    await until(() => expect(link.state.get()).toMatchObject({ status: "online", loaded: true }));
    await link.call("project/register", { path: host.projects[name]! });
    await link.call("provider/create", { name: "Script", authKind: "api_key", baseUrl: model.baseUrl, secretValue: "sk-test", apiStyle: "chat_completions", defaultModelId: "steady", models: [{ id: "steady" }, { id: "swift" }] as never });
    const [project] = (await link.call("project/catalog", {})).items;
    return { host, machine, token, link, projectId: project!.id };
  }
  async function talk({ link, projectId }: Computer) {
    const id = await link.createSession(projectId, newId());
    const conversation = new RemoteConversation(link, id);
    const leave = conversation.open();
    await until(() => expect(conversation.state.get().phase).toBe("ready"));
    return { conversation, id, leave, texts: () => conversation.state.get().messages.map(({ role, text }) => `${role}: ${text}`) };
  }
  const idle = (conversation: RemoteConversation) => until(() => expect(conversation.state.get().view?.activeTurnId).toBeNull());

  beforeAll(async () => {
    model = await startModel(script);
    [mini, server] = await Promise.all([addComputer("mini"), addComputer("server")]);
  });
  afterAll(async () => {
    await Promise.all(links.map((link) => link.stop()));
    await Promise.all([mini?.host.dispose(), server?.host.dispose()]);
    await model?.stop();
  });

  it("spends a code once", async () => {
    const code = readPairing(await mini.host.pairingCode())!;
    await pairMachine(code, { label: "Once", client, WebSocket });
    const failure = await pairMachine(code, { label: "Twice", client, WebSocket }).catch((error: unknown) => error);
    expect(pairFailure(failure)).toBe("refused");
  });

  it("starts one conversation per key, in the project the list names", async () => {
    const key = newId();
    const [first, again] = [await mini.link.createSession(mini.projectId, key), await mini.link.createSession(mini.projectId, key)];
    expect(again).toBe(first);
    const { items } = await mini.link.call("session/catalog", { projectId: mini.projectId });
    expect(items.map(({ id }) => id)).toEqual([first]);
    const loose = await mini.link.createSession(null, newId());
    expect((await mini.link.call("session/catalog", {})).items.find(({ id }) => id === loose)?.projectId).toBeNull();
    await expect(mini.link.createSession("missing", newId())).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("streams an answer and shows both computers in one list", async () => {
    const a = await talk(mini);
    const b = await talk(server);
    const seen = new Set<string | null>();
    a.conversation.state.subscribe(() => seen.add(a.conversation.state.get().live));
    await Promise.all([a.conversation.send("hello mini"), b.conversation.send("hello server")]);
    await until(() => expect(a.texts()).toEqual(["user: hello mini", "assistant: One two three."]));
    await until(() => expect(b.texts()).toEqual(["user: hello server", "assistant: One two three."]));
    expect([...seen].some((text) => text !== null && text !== "" && text.length < "One two three.".length)).toBe(true);
    await until(() => expect(a.conversation.state.get()).toMatchObject({ live: null, pending: [] }));
    const merged = () => mergeRecent([mini, server].map(({ machine, link }) => ({ machineId: machine.name, sessions: link.state.get().sessions, hasMore: link.state.get().nextCursor !== null })));
    await until(() => expect(merged().rows.map(({ machineId }) => machineId)).toEqual(expect.arrayContaining(["mini", "server"])));
    a.leave(); b.leave();
  });

  it("hears a conversation that was open before the computer answered", async () => {
    const id = await mini.link.createSession(mini.projectId, newId());
    const link = connect(mini.machine, mini.token);
    const conversation = new RemoteConversation(link, id);
    const leave = conversation.open();
    await until(() => expect(conversation.state.get().phase).toBe("ready"));
    await conversation.send("hello again");
    await until(() => expect(conversation.state.get().messages.at(-1)).toMatchObject({ role: "assistant", text: "One two three." }));
    leave();
  });

  it("asks before a command runs, runs it once allowed, and lists it as waiting meanwhile", async () => {
    const { conversation, id, leave } = await talk(mini);
    await conversation.send("run printf approved > made.txt");
    const request = await until(() => { const found = conversation.state.get().view?.toolApproval; expect(found).toBeTruthy(); return found!; });
    expect(request).toMatchObject({ toolName: "Bash", details: expect.arrayContaining([{ name: "command", text: "printf approved > made.txt" }]) });
    expect(mini.link.state.get().waiting[id]).toMatchObject({ kind: "tool", title: "Bash", detail: "printf approved > made.txt" });
    await conversation.decide(request.requestId, "allow-once");
    await idle(conversation);
    expect(await readFile(join(mini.host.projects.mini!, "made.txt"), "utf8")).toBe("approved");
    expect(mini.link.state.get().waiting).not.toHaveProperty(id);
    await expect(conversation.decide(request.requestId, "deny")).rejects.toMatchObject({ code: expect.stringMatching(/NOT_FOUND|APPROVAL_STALE|APPROVAL_EXPIRED/) });
    leave();
  });

  it("finds what waits without an open conversation", async () => {
    const { conversation, id, leave } = await talk(server);
    leave();
    server.link.watchWaiting(true);
    await conversation.send("run touch denied.txt");
    await until(() => expect(server.link.state.get().waiting[id]).toMatchObject({ kind: "tool", detail: "touch denied.txt" }));
    const { toolApproval } = await server.link.call("session/conversation", { sessionId: id });
    await conversation.decide(toolApproval!.requestId, "deny");
    await until(() => expect(server.link.state.get().waiting).not.toHaveProperty(id));
    server.link.watchWaiting(false);
    await expect(readFile(join(server.host.projects.server!, "denied.txt"))).rejects.toThrow();
  });

  it("answers a question", async () => {
    const { conversation, leave, texts } = await talk(mini);
    await conversation.send("ask");
    const input = await until(() => { const found = conversation.state.get().view?.input; expect(found).toBeTruthy(); return found!; });
    expect(input.questions).toEqual([{ question: "Which one?", multiSelect: false, options: [{ label: "Red" }, { label: "Blue", description: "Like the sky" }] }]);
    await conversation.answer(input.inputId, [["Blue"]]);
    await idle(conversation);
    await until(() => expect(texts().at(-1)).toContain("Blue"));
    leave();
  });

  it("queues what is said meanwhile, takes it back, and stops", async () => {
    const { conversation, leave, texts } = await talk(mini);
    await conversation.send("wait");
    await until(() => expect(conversation.state.get().live).toBe("Thinking"));
    await conversation.send("later");
    await conversation.send("never");
    const queue = await until(() => { const items = conversation.state.get().view!.queue; expect(items.map(({ text }) => text)).toEqual(["later", "never"]); return items; });
    expect(conversation.state.get().pending).toEqual([]);
    await conversation.cancelQueued(queue[1]!.id);
    await conversation.stop();
    await until(() => expect(texts().slice(-2)).toEqual(["user: later", "assistant: One two three."]));
    expect(texts()).not.toContain("user: never");
    leave();
  });

  it("chooses a model and organizes", async () => {
    const { conversation, leave } = await talk(mini);
    const catalog = await conversation.models();
    expect(catalog.items.map(({ modelId }) => modelId).sort()).toEqual(["steady", "swift"]);
    await conversation.selectModel({ providerId: catalog.items[0]!.providerId, modelId: "swift", revision: catalog.revision });
    expect(conversation.state.get().view?.modelLabel).toBe("swift");
    await conversation.organize({ name: "Renamed" });
    await conversation.organize({ pinned: true });
    expect(conversation.state.get().view?.session).toMatchObject({ title: "Renamed", pinned: true });
    await conversation.organize({ archived: true });
    expect(conversation.state.get().view?.session.archived).toBe(true);
    leave();
  });

  it("keeps a message that could not be sent, and sends it once when tried again", async () => {
    const { conversation, leave, texts } = await talk(server);
    await server.host.stop();
    await until(() => expect(server.link.state.get().status).not.toBe("online"));
    await conversation.send("after restart");
    expect(conversation.state.get().pending).toMatchObject([{ text: "after restart", state: "failed" }]);
    await server.host.start();
    await until(() => expect(server.link.state.get().status).toBe("online"), 40_000);
    await conversation.retry(conversation.state.get().pending[0]!.id);
    await until(() => expect(texts()).toEqual(["user: after restart", "assistant: One two three."]));
    leave();
  });

  it("releases its connection in the background and continues in front", async () => {
    const { conversation, leave, texts } = await talk(mini);
    mini.link.suspend();
    expect(mini.link.state.get().status).toBe("connecting");
    mini.link.wake();
    await until(() => expect(mini.link.state.get().status).toBe("online"));
    await conversation.send("back again");
    await until(() => expect(texts()).toEqual(["user: back again", "assistant: One two three."]));
    leave();
  });

  it("tries the other addresses of a computer and remembers the one that answered", async () => {
    const [endpoint] = mini.machine.endpoints;
    const reached: string[] = [];
    const link = new MachineLink({ ...mini.machine, endpoints: [`ws://${address}:9/v1/racp/ws`, endpoint!] }, { client, WebSocket, token: async () => mini.token, reached: (_id, url) => reached.push(url) });
    links.push(link);
    void link.start();
    await until(() => expect(link.state.get().status).toBe("online"));
    expect(reached).toEqual([endpoint]);
  });

  it("stops at a computer with another key, without a credential, and after being removed", async () => {
    const stranger = connect({ ...mini.machine, hostPublicKey: base64urlnopad.encode(generateNoiseKeyPair().publicKey) }, mini.token);
    await until(() => expect(stranger.state.get().status).toBe("refused"));
    const empty = connect(mini.machine, null);
    await until(() => expect(empty.state.get().status).toBe("refused"));
    const states: Array<ConversationState["phase"] | string> = [];
    mini.link.state.subscribe(() => states.push(mini.link.state.get().status));
    await mini.link.call("device/revoke", { deviceId: mini.machine.deviceId });
    await until(() => expect(mini.link.state.get().status).toBe("refused"));
  });
});
