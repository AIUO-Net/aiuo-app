import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

type Message = { role: string; content: unknown; tool_call_id?: string };
export type Reply = {
  /** Sent piece by piece. */
  text?: string[];
  tools?: Array<{ name: string; args: unknown }>;
  /** Pause between pieces. */
  gapMs?: number;
  /** Keep the answer open until the client goes away. */
  hang?: boolean;
};
/** Decides an answer from the last thing said: a request, or the result of a tool. */
export type Script = (input: { user: string; toolResult: string | null; messages: Message[] }) => Reply;

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => (part as { text?: string }).text ?? "").join("") : "";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An OpenAI-compatible service whose answers a script writes. */
export async function startModel(script: Script, options: { host?: string; port?: number; models?: string[]; key?: string } = {}) {
  const models = options.models ?? ["steady", "swift"];
  let calls = 0;
  const server: Server = createServer((request, response) => {
    void (async () => {
      let body = "";
      for await (const chunk of request) body += String(chunk);
      if (options.key && request.headers.authorization !== `Bearer ${options.key}`) {
        response.writeHead(401, { "Content-Type": "application/json" });
        return response.end(JSON.stringify({ error: { message: "Incorrect API key provided" } }));
      }
      if (request.url?.endsWith("/models")) {
        response.writeHead(200, { "Content-Type": "application/json" });
        return response.end(JSON.stringify({ data: models.map((id) => ({ id, object: "model" })) }));
      }
      const { model, messages } = JSON.parse(body) as { model: string; messages: Message[] };
      const last = messages.at(-1);
      const user = textOf(messages.findLast(({ role }) => role === "user")?.content);
      await answer(response, model, script({ user, toolResult: last?.role === "tool" ? textOf(last.content) : null, messages }));
    })().catch(() => response.destroy());
  });
  async function answer(response: ServerResponse, model: string, reply: Reply) {
    calls += 1;
    const id = `answer-${calls}`;
    const frame = (delta: object, finish: string | null = null) => response.write(`data: ${JSON.stringify({
      id, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    frame({ role: "assistant" });
    for (const content of reply.text ?? []) {
      if (response.destroyed) return;
      frame({ content });
      await pause(reply.gapMs ?? 5);
    }
    if (reply.hang) return;
    (reply.tools ?? []).forEach(({ name, args }, index) => frame({
      tool_calls: [{ index, id: `${id}-${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } }],
    }));
    frame({}, reply.tools?.length ? "tool_calls" : "stop");
    response.end("data: [DONE]\n\n");
  }
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, options.host ?? "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://${options.host ?? "127.0.0.1"}:${port}/v1`,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
