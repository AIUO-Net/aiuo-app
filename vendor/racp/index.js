// ../PI-Desktop/packages/racp-client/src/base64.ts
var ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
var base64urlnopad = {
  encode(bytes) {
    let text = "";
    for (let index = 0; index < bytes.length; index += 3) {
      const group = bytes[index] << 16 | (bytes[index + 1] ?? 0) << 8 | (bytes[index + 2] ?? 0);
      const chars = [18, 12, 6, 0].map((shift) => ALPHABET[group >> shift & 63]).join("");
      text += chars.slice(0, Math.min(4, bytes.length - index + 1));
    }
    return text;
  },
  decode(text) {
    if (text.length % 4 === 1) throw new Error("invalid base64url");
    const bytes = new Uint8Array(Math.floor(text.length * 3 / 4));
    let buffer = 0;
    let bits = 0;
    let offset = 0;
    for (const char of text) {
      const value = ALPHABET.indexOf(char);
      if (value < 0) throw new Error("invalid base64url");
      buffer = (buffer << 6 | value) & 65535;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes[offset++] = buffer >> bits & 255;
      }
    }
    return bytes;
  }
};

// ../PI-Desktop/packages/shared/src/racp/core.ts
import Type from "typebox";
var RACP_PROTOCOL_VERSION = "1.1";
var RACP_CHUNK_BYTES = 512 * 1024;
var RACP_WS_SUBPROTOCOL = "pi-racp.v1.jsonrpc";
var RACP_NOISE_SUBPROTOCOL = "pi-racp.v1.noise";
var RacpRoleSchema = Type.Union([Type.Literal("viewer"), Type.Literal("controller"), Type.Literal("approver"), Type.Literal("owner")]);
var RacpPermissionModeSchema = Type.Union([Type.Literal("ask"), Type.Literal("accept-edits"), Type.Literal("auto")]);
var RacpSessionModeSchema = Type.Union([Type.Literal("agent"), Type.Literal("ptc"), Type.Literal("plan"), Type.Literal("goal")]);
var RacpSessionStatusSchema = Type.Union([Type.Literal("idle"), Type.Literal("running"), Type.Literal("waiting_permission"), Type.Literal("aborted"), Type.Literal("error")]);
var RacpPlanningStateSchema = Type.Union([Type.Literal("inactive"), Type.Literal("planning"), Type.Literal("awaiting_approval")]);
var RacpTurnStatusSchema = Type.Union([Type.Literal("queued"), Type.Literal("running"), Type.Literal("waiting_approval"), Type.Literal("waiting_input"), Type.Literal("completed"), Type.Literal("interrupted"), Type.Literal("failed"), Type.Literal("canceled")]);
var RacpTurnAdmissionSchema = Type.Union([Type.Literal("reject_if_busy"), Type.Literal("queue")]);
var RacpItemTypeSchema = Type.Union([Type.Literal("message"), Type.Literal("tool"), Type.Literal("compaction")]);
var RacpRequestContextSchema = Type.Object({
  requestId: Type.String({ minLength: 1 }),
  idempotencyKey: Type.Optional(Type.String({ minLength: 1 })),
  expectedRevision: Type.Optional(Type.Integer({ minimum: 0 })),
  traceparent: Type.Optional(Type.String())
});
var RacpCursorSchema = Type.Object({
  epoch: Type.String({ minLength: 1 }),
  sequence: Type.Integer({ minimum: 0 })
});

// ../PI-Desktop/packages/shared/src/racp/errors.ts
var RACP_ERROR_CODES = {
  UNAUTHORIZED: { retriable: false },
  PAIRING_FAILED: { retriable: false },
  PAIRING_TOKEN_EXPIRED: { retriable: false },
  CAPABILITY_UNAVAILABLE: { retriable: false },
  REMOTE_PATH_NOT_FOUND: { retriable: false },
  REMOTE_PATH_FORBIDDEN: { retriable: false },
  FORBIDDEN: { retriable: false },
  PROTOCOL_MISMATCH: { retriable: false },
  METHOD_NOT_FOUND: { retriable: false },
  INVALID_ARGUMENT: { retriable: false },
  NOT_FOUND: { retriable: false },
  AGENT_UNAVAILABLE: { retriable: true },
  AGENT_BUSY: { retriable: false },
  CONFLICT: { retriable: true },
  IDEMPOTENCY_CONFLICT: { retriable: false },
  CURSOR_EXPIRED: { retriable: false },
  CLIENT_TOO_SLOW: { retriable: true },
  APPROVAL_EXPIRED: { retriable: false },
  APPROVAL_STALE: { retriable: false },
  PAYLOAD_TOO_LARGE: { retriable: false },
  RATE_LIMITED: { retriable: true },
  TOOL_FAILED: { retriable: false },
  INTERNAL: { retriable: "maybe" }
};

// ../PI-Desktop/packages/shared/src/racp/events.ts
import Type2 from "typebox";
var RacpEventScopeSchema = Type2.Union([Type2.Literal("session"), Type2.Literal("host")]);
var RacpEventKindSchema = Type2.Union([Type2.Literal("session.created"), Type2.Literal("session.changed"), Type2.Literal("session.archived"), Type2.Literal("host.changed"), Type2.Literal("turn.queued"), Type2.Literal("turn.started"), Type2.Literal("turn.completed"), Type2.Literal("turn.interrupted"), Type2.Literal("turn.failed"), Type2.Literal("turn.canceled"), Type2.Literal("turn.activity"), Type2.Literal("item.started"), Type2.Literal("item.delta"), Type2.Literal("item.completed"), Type2.Literal("tool.progress"), Type2.Literal("terminal.changed"), Type2.Literal("terminal.output"), Type2.Literal("approval.requested"), Type2.Literal("approval.resolved"), Type2.Literal("input.requested"), Type2.Literal("input.resolved"), Type2.Literal("resync.required")]);
var RACP_EPHEMERAL_EVENT_KINDS = [
  "turn.activity",
  "item.delta",
  "tool.progress",
  "terminal.output"
];
function isDurableEventKind(kind) {
  return !RACP_EPHEMERAL_EVENT_KINDS.includes(kind);
}
var RacpEventEnvelopeSchema = Type2.Object({
  eventId: Type2.String({ minLength: 1 }),
  scope: RacpEventScopeSchema,
  sessionId: Type2.Optional(Type2.String()),
  turnId: Type2.Optional(Type2.String()),
  epoch: Type2.String({ minLength: 1 }),
  /** Present on durable events only. */
  sequence: Type2.Optional(Type2.Integer({ minimum: 1 })),
  /** Present on ephemeral events only: the last durable sequence they follow. */
  afterSequence: Type2.Optional(Type2.Integer({ minimum: 0 })),
  revision: Type2.Integer({ minimum: 0 }),
  kind: RacpEventKindSchema,
  occurredAt: Type2.String(),
  parentToolCallId: Type2.Optional(Type2.String()),
  nestedParentToolCallId: Type2.Optional(Type2.String()),
  agentName: Type2.Optional(Type2.String()),
  payload: Type2.Unknown()
});

// ../PI-Desktop/packages/shared/src/racp/initialize.ts
import Type3 from "typebox";
var RacpClientCapabilitiesSchema = Type3.Object({
  eventReplay: Type3.Optional(Type3.Boolean()),
  approvals: Type3.Optional(Type3.Boolean()),
  inputRequests: Type3.Optional(Type3.Boolean()),
  attachments: Type3.Optional(Type3.Boolean()),
  turnQueue: Type3.Optional(Type3.Boolean()),
  hostEvents: Type3.Optional(Type3.Boolean()),
  history: Type3.Optional(Type3.Boolean()),
  toolRelay: Type3.Optional(Type3.Boolean()),
  terminal: Type3.Optional(Type3.Boolean())
});
var RacpServerCapabilitiesSchema = Type3.Object({
  eventReplay: Type3.Boolean(),
  snapshot: Type3.Boolean(),
  approvals: Type3.Boolean(),
  inputRequests: Type3.Boolean(),
  attachments: Type3.Boolean(),
  serverRequests: Type3.Boolean(),
  turnQueue: Type3.Boolean(),
  hostEvents: Type3.Boolean(),
  history: Type3.Boolean(),
  remoteHostProfile: Type3.Boolean(),
  toolRelay: Type3.Boolean(),
  terminal: Type3.Boolean(),
  workspaceTools: Type3.Optional(Type3.Boolean()),
  workspaceFiles: Type3.Optional(Type3.Boolean()),
  workspacePluginFiles: Type3.Optional(Type3.Boolean()),
  notifications: Type3.Boolean(),
  bindings: Type3.Array(Type3.Union([Type3.Literal("RACP-WS"), Type3.Literal("RACP-HTTP"), Type3.Literal("RACP-GRPC")]))
});
var RacpLimitsSchema = Type3.Object({
  maxFrameBytes: Type3.Integer({ minimum: 1 }),
  maxPromptBytes: Type3.Integer({ minimum: 1 }),
  maxAttachmentBytes: Type3.Integer({ minimum: 1 }),
  maxSubscriptionsPerConnection: Type3.Integer({ minimum: 1 }),
  maxQueuedTurnsPerSession: Type3.Integer({ minimum: 0 }),
  replayWindowEvents: Type3.Integer({ minimum: 1 }),
  replayWindowMs: Type3.Integer({ minimum: 1 }),
  maxConnectedClients: Type3.Integer({ minimum: 1 }),
  terminalReplayRingBytes: Type3.Integer({ minimum: 0 }),
  maxOpenTerminalsPerSession: Type3.Integer({ minimum: 0 })
});
var RACP_DEFAULT_LIMITS = {
  maxFrameBytes: 1024 * 1024,
  maxPromptBytes: 256 * 1024,
  maxAttachmentBytes: 50 * 1024 * 1024,
  maxSubscriptionsPerConnection: 8,
  maxQueuedTurnsPerSession: 8,
  replayWindowEvents: 1e4,
  replayWindowMs: 24 * 60 * 60 * 1e3,
  maxConnectedClients: 16,
  terminalReplayRingBytes: 128 * 1024,
  maxOpenTerminalsPerSession: 2
};
var RacpPolicySchema = Type3.Object({
  remoteMaxPermissionMode: RacpPermissionModeSchema,
  applyCeilingToPairedDevices: Type3.Boolean(),
  approvalLifetimeMs: Type3.Integer({ minimum: 1 })
});
var RACP_REMOTE_APPROVAL_LIFETIME_MS = 30 * 60 * 1e3;
var RacpInitializeParamsSchema = Type3.Object({
  protocolVersion: Type3.String({ minLength: 1 }),
  client: Type3.Object({ name: Type3.String(), version: Type3.String() }),
  bindings: Type3.Array(Type3.Union([Type3.Literal("RACP-WS"), Type3.Literal("RACP-HTTP"), Type3.Literal("RACP-GRPC")])),
  capabilities: RacpClientCapabilitiesSchema,
  maxReceiveBytes: Type3.Optional(Type3.Integer({ minimum: 1 }))
});
var RacpHostKindSchema = Type3.Union([Type3.Literal("desktop"), Type3.Literal("pi-host")]);
var RacpInitializeResultSchema = Type3.Object({
  protocolVersion: Type3.String({ minLength: 1 }),
  server: Type3.Object({
    name: Type3.String(),
    version: Type3.String(),
    /** Stable identity of this Host, minted once at first start (D448). */
    hostId: Type3.Optional(Type3.String({ minLength: 1 })),
    /** Absent on a 1.0 Host. For display only: clients decide from `operations`. */
    kind: Type3.Optional(RacpHostKindSchema)
  }),
  /** Operations this Host can perform now; absent on a 1.0 Host (spec §3.1). */
  operations: Type3.Optional(Type3.Array(Type3.String())),
  connectionId: Type3.String({ minLength: 1 }),
  principal: Type3.Object({
    subject: Type3.String({ minLength: 1 }),
    roles: Type3.Array(Type3.Union([Type3.Literal("viewer"), Type3.Literal("controller"), Type3.Literal("approver"), Type3.Literal("owner")]))
  }),
  capabilities: RacpServerCapabilitiesSchema,
  limits: RacpLimitsSchema,
  policy: RacpPolicySchema
});

// ../PI-Desktop/packages/shared/src/racp/operations/admin.ts
import Type16 from "typebox";

// ../PI-Desktop/packages/shared/src/secret-refs.ts
var JEV_API_KEY_SECRET_REF = "secret:app:typesafe-jev";

// ../PI-Desktop/packages/shared/src/racp/operations/capabilities.ts
import Type5 from "typebox";

// ../PI-Desktop/packages/shared/src/racp/operations/common.ts
import Type4 from "typebox";
var strict = { additionalProperties: false };
var Id = Type4.String({ minLength: 1 });
var SessionIdParams = Type4.Object({ sessionId: Id });
var EmptyParams = Type4.Object({});
var OkResult = Type4.Object({ ok: Type4.Boolean() });
var typed = () => Type4.Unsafe({});

// ../PI-Desktop/packages/shared/src/racp/operations/define.ts
function defineOperation(definition) {
  return definition;
}

// ../PI-Desktop/packages/shared/src/racp/operations/capabilities.ts
var record = () => Type5.Unsafe({ type: "object" });
var Text = Type5.String({ maxLength: 8192 });
var Level = Type5.Union([Type5.Literal("global"), Type5.Literal("project")]);
var place = { level: Type5.Optional(Level), projectPath: Type5.Optional(Text) };
var Place = Type5.Object(place, strict);
var Named = Type5.Object({ id: Id, ...place }, strict);
var Switch = Type5.Object({ id: Id, enabled: Type5.Boolean(), ...place }, strict);
var Scope = Type5.Object({ id: Id, scope: record() }, strict);
var Target = Type5.Object({ level: Level, projectPath: Type5.Optional(Text) }, strict);
var Move = Type5.Object({ id: Id, from: Target, to: Target }, strict);
var read = { role: "owner", idempotency: "none" };
var write = { role: "owner", idempotency: "natural" };
var create = { role: "owner", idempotency: "key" };
var ImportRun = Type5.Object({
  level: Type5.Optional(Level),
  projectPath: Type5.Optional(Text),
  mode: Type5.Optional(Type5.Union([Type5.Literal("copy"), Type5.Literal("link")])),
  items: Type5.Array(record(), { maxItems: 500 })
}, strict);
var capabilityOperations = {
  "projectGroup/list": defineOperation({ ...read, params: EmptyParams, result: typed() }),
  "mcp/list": defineOperation({
    ...read,
    params: Type5.Object({ ...place, catalogOnly: Type5.Optional(Type5.Boolean()) }, strict),
    result: typed()
  }),
  "mcp/upsert": defineOperation({
    ...write,
    params: Type5.Object({ server: record() }, strict),
    result: typed()
  }),
  "mcp/remove": defineOperation({ ...write, params: Named, result: OkResult }),
  "mcp/setEnabled": defineOperation({ ...write, params: Switch, result: OkResult }),
  "mcp/setScope": defineOperation({ ...write, params: Scope, result: OkResult }),
  "mcp/transfer": defineOperation({ ...create, params: Move, result: typed() }),
  "mcp/test": defineOperation({ ...read, params: Named, result: typed() }),
  "mcp/marketSearch": defineOperation({
    ...read,
    params: Type5.Object({ query: Text, sources: Type5.Array(record(), { maxItems: 32 }), more: Type5.Optional(Type5.Boolean()) }, strict),
    result: typed()
  }),
  "mcp/importScan": defineOperation({ ...read, params: Place, result: typed() }),
  "mcp/importRun": defineOperation({ ...create, params: ImportRun, result: typed() }),
  /** The Host opens no browser: the device shows the sign-in page itself. */
  "mcp/oauthStart": defineOperation({ ...create, params: Named, result: Type5.Object({ loginId: Type5.String() }) }),
  /** Progress after the first `after` events, for the device that started the sign-in. */
  "mcp/oauthEvents": defineOperation({
    ...read,
    params: Type5.Object({ loginId: Id, after: Type5.Integer({ minimum: 0 }) }, strict),
    result: typed()
  }),
  /** The address the browser was sent to in the end; `false` when it does not belong to this sign-in. */
  "mcp/oauthRespond": defineOperation({
    ...write,
    params: Type5.Object({ loginId: Id, url: Type5.String({ maxLength: 16384 }) }, strict),
    result: OkResult
  }),
  "mcp/oauthCancel": defineOperation({ ...write, params: Type5.Object({ loginId: Id }, strict), result: OkResult }),
  "skill/list": defineOperation({ ...read, params: Place, result: typed() }),
  "skill/builtinList": defineOperation({ ...read, params: EmptyParams, result: typed() }),
  "skill/builtinSetEnabled": defineOperation({
    ...write,
    params: Type5.Object({ id: Id, enabled: Type5.Boolean() }, strict),
    result: typed()
  }),
  "skill/read": defineOperation({ ...read, params: Named, result: typed() }),
  "skill/create": defineOperation({
    ...create,
    params: Type5.Object({ skill: record() }, strict),
    result: typed()
  }),
  "skill/update": defineOperation({
    ...write,
    params: Type5.Object({ id: Id, skill: record() }, strict),
    result: typed()
  }),
  "skill/remove": defineOperation({ ...write, params: Named, result: OkResult }),
  "skill/setEnabled": defineOperation({ ...write, params: Switch, result: OkResult }),
  "skill/setScope": defineOperation({ ...write, params: Scope, result: OkResult }),
  "skill/transfer": defineOperation({ ...create, params: Move, result: typed() }),
  "skill/marketSearch": defineOperation({
    ...read,
    params: Type5.Object({ query: Text, sources: Type5.Array(record(), { maxItems: 32 }) }, strict),
    result: typed()
  }),
  "skill/marketFetch": defineOperation({
    ...read,
    params: Type5.Object({ entry: record() }, strict),
    result: typed()
  }),
  /** One Markdown document, uploaded without a session. */
  "skill/import": defineOperation({
    ...create,
    params: Type5.Object({ attachmentId: Id, ...place }, strict),
    result: typed()
  }),
  "skill/importScan": defineOperation({ ...read, params: Place, result: typed() }),
  "skill/importRun": defineOperation({ ...create, params: ImportRun, result: typed() }),
  "subagent/list": defineOperation({ ...read, params: EmptyParams, result: typed() }),
  "subagent/catalog": defineOperation({
    ...read,
    params: Type5.Object({ sessionId: Type5.Optional(Id), mode: Type5.Optional(Text) }, strict),
    result: typed()
  }),
  "subagent/read": defineOperation({
    ...read,
    params: Type5.Object({ id: Id }, strict),
    result: typed()
  }),
  "subagent/create": defineOperation({
    ...create,
    params: Type5.Object({ subagent: record() }, strict),
    result: typed()
  }),
  "subagent/update": defineOperation({
    ...write,
    params: Type5.Object({ id: Id, subagent: record() }, strict),
    result: typed()
  }),
  "subagent/remove": defineOperation({ ...write, params: Type5.Object({ id: Id }, strict), result: OkResult }),
  "subagent/setEnabled": defineOperation({ ...write, params: Type5.Object({ id: Id, enabled: Type5.Boolean() }, strict), result: OkResult }),
  "subagent/setBuiltinEnabled": defineOperation({
    ...write,
    params: Type5.Object({ id: Id, enabled: Type5.Boolean() }, strict),
    result: typed()
  }),
  "subagent/setScope": defineOperation({ ...write, params: Scope, result: OkResult }),
  "agent/instructionsGet": defineOperation({
    ...read,
    params: Type5.Object({ projectPath: Type5.Optional(Text) }, strict),
    result: typed()
  }),
  "agent/instructionsSave": defineOperation({
    ...write,
    params: Type5.Object({ scope: Level, content: Type5.String({ maxLength: 1e6 }), projectPath: Type5.Optional(Text) }, strict),
    result: typed()
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/plugins.ts
import Type6 from "typebox";
var record2 = () => Type6.Unsafe({ type: "object" });
var Text2 = Type6.String({ maxLength: 8192 });
var ById = Type6.Object({ id: Id }, strict);
var Ids = Type6.Object({ pluginIds: Type6.Array(Id, { maxItems: 1e3 }) }, strict);
var Permissions = Type6.Array(Text2, { maxItems: 500 });
var read2 = { role: "owner", idempotency: "none" };
var write2 = { role: "owner", idempotency: "natural" };
var create2 = { role: "owner", idempotency: "key" };
var pluginOperations = {
  "plugin/list": defineOperation({ ...read2, params: EmptyParams, result: typed() }),
  "plugin/services": defineOperation({ ...read2, params: EmptyParams, result: typed() }),
  "plugin/themes": defineOperation({ ...read2, params: EmptyParams, result: typed() }),
  "plugin/scenicThemesDestinations": defineOperation({ ...read2, params: EmptyParams, result: typed() }),
  "plugin/scenicThemesSetBlur": defineOperation({ ...write2, params: Type6.Object({ pluginId: Id, themeId: Id, blur: Type6.Integer({ minimum: 0, maximum: 20 }) }, strict), result: OkResult }),
  "plugin/enable": defineOperation({ ...write2, params: ById, result: OkResult }),
  "plugin/disable": defineOperation({ ...write2, params: ById, result: OkResult }),
  "plugin/uninstall": defineOperation({ ...write2, params: ById, result: OkResult }),
  "plugin/setAutoUpdate": defineOperation({ ...write2, params: Type6.Object({ id: Id, enabled: Type6.Boolean() }, strict), result: OkResult }),
  "plugin/setScope": defineOperation({ ...write2, params: Type6.Object({ id: Id, scope: record2() }, strict), result: OkResult }),
  "plugin/settingsGet": defineOperation({ ...read2, params: ById, result: typed() }),
  "plugin/settingsSet": defineOperation({
    ...write2,
    params: Type6.Object({ id: Id, settings: record2() }, strict),
    result: typed()
  }),
  /** A `review` means nothing was loaded: the manifest asks for more, and `reloadConfirm` is the answer. */
  "plugin/reload": defineOperation({ ...write2, params: ById, result: typed() }),
  "plugin/reloadConfirm": defineOperation({
    ...write2,
    params: Type6.Object({ id: Id, grantedPermissions: Permissions }, strict),
    result: OkResult
  }),
  /** A `.piplug` or zip uploaded without a session. Its declared permissions are granted, as on Desktop. */
  "plugin/installFromPackage": defineOperation({
    ...create2,
    params: Type6.Object({ attachmentId: Id }, strict),
    result: typed()
  }),
  "market/refresh": defineOperation({
    ...write2,
    params: Type6.Object({ force: Type6.Optional(Type6.Boolean()) }, strict),
    result: typed()
  }),
  "market/search": defineOperation({
    ...read2,
    params: Type6.Object({ query: Type6.Optional(Text2), category: Type6.Optional(Text2) }, strict),
    result: typed()
  }),
  "market/browse": defineOperation({ ...read2, params: Type6.Object({ query: record2() }, strict), result: typed() }),
  "market/getDetail": defineOperation({ ...read2, params: ById, result: typed() }),
  /** Answers when the install ends; follow it with `market/installProgress`. */
  "market/install": defineOperation({
    ...create2,
    params: Type6.Object({
      id: Id,
      version: Type6.Optional(Text2),
      enable: Type6.Optional(Type6.Boolean()),
      autoUpdate: Type6.Optional(Type6.Boolean()),
      grantedPermissions: Type6.Optional(Permissions)
    }, strict),
    result: typed()
  }),
  /** The latest report of an install, refetched after a `pluginInstall` notice. A failed one names the mirrors it tried. */
  "market/installProgress": defineOperation({ ...read2, params: ById, result: typed() }),
  "market/cancelInstall": defineOperation({ ...write2, params: ById, result: typed() }),
  "market/checkUpdates": defineOperation({
    ...read2,
    params: Type6.Object({ refreshRemote: Type6.Optional(Type6.Boolean()) }, strict),
    result: typed()
  }),
  "market/applyUpdates": defineOperation({
    ...create2,
    params: Type6.Object({ onlyAuto: Type6.Optional(Type6.Boolean()) }, strict),
    result: typed()
  }),
  "market/reviewSummaries": defineOperation({ ...read2, params: Ids, result: typed() }),
  "market/reviewTickers": defineOperation({ ...read2, params: Ids, result: typed() }),
  "market/reviews": defineOperation({ ...read2, params: Type6.Object({ query: record2() }, strict), result: typed() })
};

// ../PI-Desktop/packages/shared/src/racp/operations/plugin-ui.ts
import Type8 from "typebox";

// ../PI-Desktop/packages/shared/src/racp/operations/browser.ts
import Type7 from "typebox";

// ../PI-Desktop/packages/shared/src/types/workpanel.ts
var BROWSER_ACTIONS = ["back", "forward", "reload", "stop"];

// ../PI-Desktop/packages/shared/src/racp/operations/browser.ts
var RACP_BROWSER_KEYS = ["Enter", "Backspace", "Tab", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
var at = Type7.Number({ minimum: 0, maximum: 1 });
var by = Type7.Number({ minimum: -10, maximum: 10 });
var page = { sessionId: Id, tabId: Id };
var owner = { role: "owner", idempotency: "natural" };
var PageInput = Type7.Union([
  Type7.Object({ type: Type7.Literal("tap"), x: at, y: at }, strict),
  Type7.Object({ type: Type7.Literal("scroll"), x: at, y: at, dx: by, dy: by }, strict),
  Type7.Object({ type: Type7.Literal("text"), text: Type7.String({ minLength: 1, maxLength: 1e4 }) }, strict),
  Type7.Object({ type: Type7.Literal("key"), key: Type7.Unsafe({ type: "string", enum: [...RACP_BROWSER_KEYS] }) }, strict)
]);
var browserOperations = {
  "browser/getPages": defineOperation({ role: "owner", idempotency: "none", params: Type7.Object({ sessionId: Id }, strict), result: typed() }),
  "browser/getFrame": defineOperation({ role: "owner", idempotency: "none", params: Type7.Object({ ...page, after: Type7.Optional(Id) }, strict), result: typed() }),
  /** Without `tabId` the address opens in a new tab. */
  "browser/navigate": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type7.Object({ sessionId: Id, tabId: Type7.Optional(Id), url: Type7.String({ minLength: 1, maxLength: 8192 }) }, strict),
    result: typed()
  }),
  "browser/action": defineOperation({ ...owner, params: Type7.Object({ ...page, action: Type7.Unsafe({ type: "string", enum: [...BROWSER_ACTIONS] }) }, strict), result: OkResult }),
  "browser/input": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type7.Object({
      ...page,
      input: PageInput
    }, strict),
    result: OkResult
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/plugin-ui.ts
var side = Type8.Integer({ minimum: 200, maximum: 4e3 });
var size = { width: side, height: side };
var Opened = typed();
var read3 = { role: "owner", idempotency: "none" };
var once = { role: "owner", idempotency: "key" };
var pluginUiOperations = {
  "plugin/views": defineOperation({ ...read3, params: Type8.Object({ sessionId: Id }, strict), result: typed() }),
  "plugin/viewOpen": defineOperation({ ...once, params: Type8.Object({ sessionId: Id, pluginId: Id, viewId: Id, ...size }, strict), result: Opened }),
  "plugin/openPanel": defineOperation({ ...once, params: Type8.Object({ sessionId: Id, pluginId: Id, ...size }, strict), result: Opened }),
  "plugin/viewClose": defineOperation({ role: "owner", idempotency: "natural", params: Type8.Object({ pageId: Id }, strict), result: OkResult }),
  "plugin/getFrame": defineOperation({
    ...read3,
    params: Type8.Object({ pageId: Id, after: Type8.Optional(Id) }, strict),
    result: typed()
  }),
  "plugin/input": defineOperation({ ...once, params: Type8.Object({ pageId: Id, input: PageInput }, strict), result: OkResult }),
  "plugin/contextCardsRead": defineOperation({ ...read3, params: Type8.Object({ sessionId: Id }, strict), result: typed() }),
  /** Only an action the device's last read offered, named by its `generation`. */
  "plugin/contextCardsAction": defineOperation({ ...once, params: Type8.Object({ sessionId: Id, pluginId: Id, id: Id, generation: Id, itemId: Type8.Optional(Id) }, strict), result: OkResult }),
  /** Text actions are listed as `composerTransforms` in `plugin/list`. */
  "plugin/composerTransform": defineOperation({
    ...once,
    params: Type8.Object({ pluginId: Id, id: Id, text: Type8.String({ minLength: 1, maxLength: 2e5 }), modelKey: Type8.Optional(Id) }, strict),
    result: Type8.Object({ text: Type8.String() })
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/agent-work.ts
import Type9 from "typebox";
var Text3 = Type9.String({ minLength: 1, maxLength: 2e5 });
var SessionId = Type9.Object({ sessionId: Id }, strict);
var ModeId = Type9.Object({ id: Id }, strict);
var Host = { hostKey: Type9.String({ minLength: 1, maxLength: 200 }) };
var Path = Type9.String({ minLength: 1, maxLength: 4096 });
var Limit = Type9.Union([Type9.Integer({ minimum: 1 }), Type9.Null()]);
var run = { sessionId: Id, runId: Id, expectedRevision: Type9.Integer({ minimum: 1 }) };
var Run = typed();
var Slot = typed();
var read4 = { role: "viewer", idempotency: "none" };
var write3 = { role: "controller", idempotency: "natural" };
var once2 = { role: "controller", idempotency: "key" };
var decide = { role: "approver", idempotency: "natural" };
var owned = { role: "owner", idempotency: "natural" };
var agentWorkOperations = {
  "expert/list": defineOperation({ ...read4, params: Type9.Object({ projectId: Type9.Optional(Id) }, strict), result: typed() }),
  "expert/resolve": defineOperation({ ...read4, params: SessionId, result: typed() }),
  "expert/pendingConfirmations": defineOperation({ ...read4, params: SessionId, result: typed() }),
  "expert/confirmResolve": defineOperation({
    ...decide,
    params: Type9.Object({ confirmationId: Id, sessionId: Id, actionId: Id, note: Type9.Optional(Text3) }, strict),
    result: typed()
  }),
  "task/enterPlan": defineOperation({ ...write3, params: SessionId, result: Slot }),
  "task/exitPlan": defineOperation({ ...write3, params: SessionId, result: Slot }),
  "task/startGoal": defineOperation({
    ...once2,
    params: Type9.Object({ sessionId: Id, objective: Text3, acceptance: Type9.Optional(Text3), maxTurns: Type9.Optional(Type9.Integer({ minimum: 1 })) }, strict),
    result: Slot
  }),
  "mode/catalog": defineOperation({ ...read4, params: EmptyParams, result: typed() }),
  "mode/read": defineOperation({ ...read4, params: ModeId, result: typed() }),
  "mode/validate": defineOperation({ ...read4, params: Type9.Object({ id: Id, source: Type9.String({ maxLength: 1e6 }) }, strict), result: typed() }),
  "mode/skills": defineOperation({ ...read4, params: ModeId, result: typed() }),
  "mode/runGet": defineOperation({ ...read4, params: SessionId, result: Run }),
  "mode/runControl": defineOperation({ ...write3, params: Type9.Object({ ...run, action: Type9.Unsafe({ type: "string", enum: ["pause", "resume", "stop", "remove"] }) }, strict), result: Run }),
  "mode/runUpdate": defineOperation({
    ...write3,
    params: Type9.Object({ ...run, input: Type9.Optional(Text3), budget: Type9.Optional(Type9.Object({ maxTurns: Limit, maxTokens: Limit }, strict)) }, strict),
    result: Run
  }),
  /** A stage gate is an approval. */
  "mode/runResolve": defineOperation({ ...decide, params: Type9.Object({ ...run, action: Type9.Unsafe({ type: "string", enum: ["approve", "reject"] }) }, strict), result: Run }),
  "extension/commandRun": defineOperation({ ...once2, params: Type9.Object({ sessionId: Id, name: Id, args: Type9.String({ maxLength: 2e5 }) }, strict), result: OkResult }),
  /** Without `value` the prompt is dismissed. */
  "extension/uiRespond": defineOperation({ ...write3, params: Type9.Object({ promptId: Id, value: Type9.Optional(Type9.Union([Text3, Type9.Boolean()])) }, strict), result: OkResult }),
  "session/collaborationList": defineOperation({ ...read4, params: EmptyParams, result: typed() }),
  /** Takes back a prompt whose turn has produced nothing. */
  "session/retractPendingPrompt": defineOperation({
    ...write3,
    params: Type9.Object({ sessionId: Id, userMessageId: Id, turnId: Type9.Optional(Id) }, strict),
    result: typed()
  }),
  "speech/getStatus": defineOperation({ ...read4, params: EmptyParams, result: typed() }),
  /** `attachmentId` is a recording uploaded to the same session. */
  "speech/transcribe": defineOperation({
    ...once2,
    params: Type9.Object({ sessionId: Id, attachmentId: Id, mimeType: Type9.Optional(Id), language: Type9.Optional(Id) }, strict),
    result: Type9.Object({ text: Type9.String() })
  }),
  /** Without `dataUrl` the recording was too large to return. */
  "speech/synthesize": defineOperation({
    ...once2,
    params: Type9.Object({ sessionId: Id, text: Text3, voice: Type9.Optional(Id), format: Type9.Optional(Id) }, strict),
    result: Type9.Object({ mimeType: Type9.String(), dataUrl: Type9.Optional(Type9.String()) })
  }),
  /** Dictation models stored on the Host. */
  "voice/getModels": defineOperation({ role: "owner", idempotency: "none", params: EmptyParams, result: typed() }),
  "voice/downloadModel": defineOperation({ ...owned, params: Type9.Object({ modelId: Id }, strict), result: OkResult }),
  "voice/deleteModel": defineOperation({ ...owned, params: Type9.Object({ modelId: Id }, strict), result: OkResult }),
  "voice/updateSettings": defineOperation({ ...owned, params: Type9.Object({ settings: Type9.Unsafe({ type: "object" }) }, strict), result: OkResult }),
  /** A machine this Host controls: its folders, projects and conversations. Its owner is this Host. */
  "remoteHost/projects": defineOperation({ role: "owner", idempotency: "none", params: Type9.Object(Host, strict), result: typed() }),
  "remoteHost/browseProjects": defineOperation({ role: "owner", idempotency: "none", params: Type9.Object({ ...Host, path: Type9.Optional(Path) }, strict), result: typed() }),
  "remoteHost/registerProject": defineOperation({ ...owned, params: Type9.Object({ ...Host, path: Path }, strict), result: typed() }),
  "remoteHost/sessions": defineOperation({ role: "owner", idempotency: "none", params: Type9.Object(Host, strict), result: typed() }),
  "remoteHost/createSession": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type9.Object({
      ...Host,
      projectId: Id,
      title: Type9.Optional(Type9.String({ minLength: 1, maxLength: 200 })),
      mode: Type9.Optional(Type9.Unsafe({ type: "string" })),
      permissionMode: Type9.Optional(Type9.Unsafe({ type: "string" }))
    }, strict),
    result: typed()
  }),
  "remoteHost/syncProviders": defineOperation({
    ...owned,
    params: Type9.Object({ ...Host, providerIds: Type9.Array(Id, { minItems: 1, maxItems: 1e3 }), setDefault: Type9.Boolean() }, strict),
    result: typed()
  }),
  "projectGroup/createRemote": defineOperation({ role: "owner", idempotency: "key", params: Type9.Object({ ...Host, name: Type9.String({ minLength: 1, maxLength: 200 }), path: Path }, strict), result: typed() })
};

// ../PI-Desktop/packages/shared/src/racp/operations/live-voice.ts
import Type10 from "typebox";
var count = Type10.Integer({ minimum: 0 });
var client = { clientId: Id };
var inCall = { ...client, callId: Id };
var operation = Type10.Object({ ...inCall, operationId: Id }, strict);
var Cursor = Type10.Object({ itemId: Id, contentIndex: count, playedSamples: count, sampleRate: Type10.Literal(24e3) }, strict);
var live = { role: "owner", idempotency: "none" };
var liveVoiceOperations = {
  "voice/liveStatus": defineOperation({ ...live, params: EmptyParams, result: typed() }),
  "voice/livePrepare": defineOperation({
    ...live,
    params: Type10.Object({
      ...client,
      requestId: Id,
      bindingId: Id,
      expectedSettingsRevision: count,
      initialMuted: Type10.Boolean(),
      workTarget: Type10.Optional(Type10.Object({ workSessionId: Id }, strict)),
      shareSelectedSessionContext: Type10.Optional(Type10.Boolean())
    }, strict),
    result: typed()
  }),
  "voice/liveConnect": defineOperation({ ...live, params: Type10.Object({ ...inCall, offerSdp: Type10.Optional(Type10.String({ maxLength: 256 * 1024 })) }, strict), result: typed() }),
  /** What happened after `after`; waits up to ten seconds when nothing did. */
  "voice/liveReceive": defineOperation({ ...live, params: Type10.Object({ ...client, after: count }, strict), result: typed() }),
  /** Audio-port messages in order. A `batch` already taken is ignored, so a lost reply can be retried. */
  "voice/liveSend": defineOperation({
    ...live,
    params: Type10.Object({ ...inCall, batch: Type10.Integer({ minimum: 1 }), messages: Type10.Array(Type10.Unsafe({ type: "object" }), { minItems: 1, maxItems: 500 }) }, strict),
    result: OkResult
  }),
  "voice/liveSetMuted": defineOperation({ ...live, params: Type10.Object({ ...inCall, muted: Type10.Boolean(), captureEpoch: count }, strict), result: typed() }),
  "voice/liveReportMedia": defineOperation({
    ...live,
    params: Type10.Union([
      Type10.Object({ ...inCall, kind: Type10.Literal("microphone-active"), active: Type10.Boolean() }, strict),
      Type10.Object({ ...inCall, kind: Type10.Literal("phase"), phase: Type10.Union([Type10.Literal("connecting"), Type10.Literal("connected")]) }, strict),
      Type10.Object({ ...inCall, kind: Type10.Literal("activity"), userSpeaking: Type10.Optional(Type10.Boolean()), assistantSpeaking: Type10.Optional(Type10.Boolean()) }, strict),
      Type10.Object({ ...inCall, kind: Type10.Literal("playback-activity"), active: Type10.Boolean(), ready: Type10.Boolean() }, strict),
      Type10.Object({ ...inCall, kind: Type10.Literal("playback-blocked"), blocked: Type10.Boolean() }, strict),
      Type10.Object({ ...inCall, kind: Type10.Literal("released") }, strict)
    ]),
    result: typed()
  }),
  "voice/liveReportPlayback": defineOperation({ ...live, params: Type10.Object({ ...inCall, cursors: Type10.Array(Cursor, { maxItems: 64 }) }, strict), result: OkResult }),
  "voice/liveReportDelegation": defineOperation({ ...live, params: Type10.Object({ ...inCall, delegationId: Id, instruction: Type10.String({ maxLength: 8192 }) }, strict), result: typed() }),
  "voice/liveReportControlApplied": defineOperation({ ...live, params: Type10.Object({ ...inCall, actionId: Id, applied: Type10.Boolean(), errorCode: Type10.Optional(Type10.String({ maxLength: 80 })) }, strict), result: OkResult }),
  "voice/liveHeartbeat": defineOperation({ ...live, params: Type10.Object(inCall, strict), result: OkResult }),
  "voice/liveEnd": defineOperation({
    ...live,
    params: Type10.Union([
      Type10.Object({ ...inCall, reason: Type10.Unsafe({ type: "string", enum: ["user-ended", "user-cancelled-start", "network-error", "renderer-gone"] }) }, strict),
      Type10.Object({ ...client, requestId: Id, reason: Type10.Literal("user-cancelled-start") }, strict)
    ]),
    result: OkResult
  }),
  "voice/liveWorkResolveSelection": defineOperation({
    ...live,
    params: Type10.Object({ ...inCall, selectionRef: Id }, strict),
    result: typed()
  }),
  "voice/liveWorkStopOperation": defineOperation({ ...live, params: operation, result: typed() }),
  "voice/liveWorkCancelQueuedOperation": defineOperation({ ...live, params: operation, result: typed() })
};

// ../PI-Desktop/packages/shared/src/racp/operations/conversations.ts
import Type11 from "typebox";
var Text4 = Type11.String({ minLength: 1, maxLength: 2e5 });
var SessionId2 = Type11.Object({ sessionId: Id }, strict);
var Offset = Type11.Optional(Type11.Integer({ minimum: 0 }));
var Snapshot = Type11.Object({ sessionId: Id, snapshotId: Id }, strict);
var TaskId = Type11.Object({ id: Id }, strict);
var nullable = (schema) => Type11.Optional(Type11.Union([schema, Type11.Null()]));
var Budget = nullable(Type11.Integer({ minimum: 1 }));
var revision = { sessionId: Id, expectedRevision: Type11.Integer({ minimum: 0 }) };
var read5 = { role: "viewer", idempotency: "none" };
var write4 = { role: "controller", idempotency: "natural" };
var owner2 = { role: "owner", idempotency: "natural" };
var conversationOperations = {
  "session/searchContext": defineOperation({
    ...read5,
    params: Type11.Object({
      sessionId: Id,
      messageId: Id,
      query: Type11.String({ maxLength: 1e3 }),
      direction: Type11.Optional(Type11.Unsafe({ type: "string", enum: ["around", "before", "after"] }))
    }, strict),
    result: typed()
  }),
  "session/usageCost": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "session/collaboration": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  /** Into a project of `project/catalog`, or with `null` out of one. Refused while a turn runs. */
  "session/moveProject": defineOperation({ ...write4, params: Type11.Object({ sessionId: Id, projectId: Type11.Union([Id, Type11.Null()]) }, strict), result: OkResult }),
  "session/deleteMessage": defineOperation({ ...write4, params: Type11.Object({ sessionId: Id, messageId: Id }, strict), result: typed() }),
  /** Rewrites the whole transcript, unlike the edits a reader makes one by one. */
  "session/replaceMessages": defineOperation({ ...owner2, params: Type11.Object({ sessionId: Id, messages: Type11.Array(Type11.Unsafe({ type: "object" }), { maxItems: 1e4 }) }, strict), result: typed() }),
  /** Conversations of other tools on the Host; an import takes only what the last scan found. */
  "session/importScan": defineOperation({ role: "owner", idempotency: "none", params: EmptyParams, result: typed() }),
  "session/importRun": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type11.Object({ items: Type11.Array(Type11.Unsafe({ type: "object" }), { maxItems: 5e3 }) }, strict),
    result: typed()
  }),
  "turn/reorder": defineOperation({ role: "controller", idempotency: "key", params: Type11.Object({ turnId: Id, direction: Type11.Union([Type11.Literal("up"), Type11.Literal("down")]) }, strict), result: typed() }),
  "subagentRun/list": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "subagentRun/stop": defineOperation({ ...write4, params: Type11.Object({ sessionId: Id, delegationIds: Type11.Optional(Type11.Array(Id, { minItems: 1, maxItems: 100 })) }, strict), result: typed() }),
  "backgroundTask/list": defineOperation({ ...read5, params: EmptyParams, result: typed() }),
  "backgroundTask/output": defineOperation({ ...read5, params: Type11.Object({ id: Id, stdoutOffset: Offset, stderrOffset: Offset }, strict), result: typed() }),
  "backgroundTask/stop": defineOperation({ ...write4, params: TaskId, result: typed() }),
  "backgroundTask/stopSession": defineOperation({ ...write4, params: SessionId2, result: typed() }),
  "backgroundTask/cancelContinuation": defineOperation({ ...write4, params: TaskId, result: OkResult }),
  "goal/get": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "goal/start": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type11.Object({ sessionId: Id, objective: Text4, acceptance: nullable(Text4), budget: Type11.Optional(Type11.Object({ maxTurns: Type11.Union([Type11.Integer({ minimum: 1 }), Type11.Null()]), maxTokens: Type11.Union([Type11.Integer({ minimum: 1 }), Type11.Null()]) }, strict)) }, strict),
    result: typed()
  }),
  /** `expectedRevision` is the goal as the client saw it; a newer one answers `CONFLICT`. */
  "goal/update": defineOperation({ ...write4, params: Type11.Object({ ...revision, objective: Type11.Optional(Text4), acceptance: nullable(Text4), maxTurns: Budget, maxTokens: Budget }, strict), result: typed() }),
  "goal/setStatus": defineOperation({ ...write4, params: Type11.Object({ ...revision, status: Type11.Unsafe({ type: "string", maxLength: 32 }) }, strict), result: typed() }),
  "goal/clear": defineOperation({ ...write4, params: SessionId2, result: OkResult }),
  /** An isolated session's checkout, never by path. */
  "worktree/preview": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  /** Lands exactly what `previewToken` showed. */
  "worktree/merge": defineOperation({ ...write4, params: Type11.Object({ sessionId: Id, previewToken: Id }, strict), result: typed() }),
  "worktree/sync": defineOperation({ ...write4, params: SessionId2, result: typed() }),
  "worktree/behind": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "worktree/behindAll": defineOperation({ ...read5, params: EmptyParams, result: typed() }),
  "worktree/pendingWork": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "worktree/setupLog": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "worktree/probe": defineOperation({ ...read5, params: Type11.Object({ projectId: Id }, strict), result: typed() }),
  /** A command the Host runs in every new checkout. */
  "worktree/setupCommandGet": defineOperation({ role: "owner", idempotency: "none", params: Type11.Object({ projectId: Id }, strict), result: typed() }),
  "worktree/setupCommandSet": defineOperation({ ...owner2, params: Type11.Object({ projectId: Id, command: Type11.Union([Type11.String({ maxLength: 8192 }), Type11.Null()]) }, strict), result: OkResult }),
  /** Finds the file a message names. An exact absolute path may lie outside the project, so this is the owner's. */
  "workspace/resolveRef": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type11.Object({ sessionId: Id, ref: Type11.String({ minLength: 1, maxLength: 4096 }), allowDirectory: Type11.Optional(Type11.Boolean()) }, strict),
    result: typed()
  }),
  "workspace/index": defineOperation({ ...read5, params: SessionId2, result: typed() }),
  "workspace/search": defineOperation({ ...read5, params: Type11.Object({ sessionId: Id, query: Type11.String({ maxLength: 1e3 }) }, strict), result: typed() }),
  "workspace/reviewTurns": defineOperation({ ...read5, params: Type11.Object({ sessionId: Id, before: Type11.Optional(Type11.Number()), limit: Offset }, strict), result: typed() }),
  "workspace/reviewChanges": defineOperation({ ...read5, params: Type11.Object({ sessionId: Id, turnId: Type11.Optional(Id), snapshotId: Type11.Optional(Id), offset: Offset, limit: Offset }, strict), result: typed() }),
  "workspace/reviewContext": defineOperation({ ...read5, params: Type11.Object({ sessionId: Id, snapshotId: Id, context: Type11.Unsafe({}) }, strict), result: typed() }),
  "workspace/reviewRollback": defineOperation({ ...write4, params: Snapshot, result: typed() }),
  "workspace/reviewRollbackFile": defineOperation({ ...write4, params: Snapshot, result: typed() }),
  /** Without a session, those a new conversation would offer. */
  "composer/commands": defineOperation({ ...read5, params: Type11.Object({ sessionId: Type11.Optional(Id), mode: Type11.Optional(Id), skillsOnly: Type11.Optional(Type11.Boolean()) }, strict), result: typed() }),
  "stat/getTokenUsageHistory": defineOperation({
    ...read5,
    params: Type11.Object({ startDate: Type11.Optional(Type11.Number()), endDate: Type11.Optional(Type11.Number()), bucket: Type11.Optional(Type11.Union([Type11.Literal("day"), Type11.Literal("week"), Type11.Literal("month")])) }, strict),
    result: typed()
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/projects.ts
import Type12 from "typebox";
var Path2 = Type12.String({ minLength: 1, maxLength: 4096 });
var Name = Type12.String({ minLength: 1, maxLength: 200 });
var Folders = Type12.Array(Path2, { minItems: 1, maxItems: 100 });
var Content = Type12.String({ maxLength: 1e6 });
var Entries = Type12.Array(Type12.Unsafe({ type: "object" }), { maxItems: 2e3 });
var ByGroup = Type12.Object({ groupId: Id }, strict);
var ByPath = Type12.Object({ projectPath: Path2 }, strict);
var Group = typed();
var Memory = typed();
var read6 = { role: "owner", idempotency: "none" };
var write5 = { role: "owner", idempotency: "natural" };
var create3 = { role: "owner", idempotency: "key" };
var projectOperations = {
  "projectGroup/create": defineOperation({ ...create3, params: Type12.Object({ name: Name, folders: Folders }, strict), result: Group }),
  "projectGroup/rename": defineOperation({ ...write5, params: Type12.Object({ groupId: Id, name: Name }, strict), result: Group }),
  "projectGroup/update": defineOperation({
    ...write5,
    params: Type12.Object({ groupId: Id, name: Name, folders: Folders, primary: Type12.Optional(Path2) }, strict),
    result: Group
  }),
  "projectGroup/memoryGet": defineOperation({ ...read6, params: ByGroup, result: Memory }),
  "projectGroup/memorySave": defineOperation({ ...write5, params: Type12.Object({ groupId: Id, entries: Entries }, strict), result: Memory }),
  "projectGroup/instructionsGet": defineOperation({ ...read6, params: ByGroup, result: typed() }),
  "projectGroup/instructionsSave": defineOperation({ ...write5, params: Type12.Object({ groupId: Id, content: Content }, strict), result: typed() }),
  "project/memoryGet": defineOperation({ ...read6, params: ByPath, result: Memory }),
  "project/memorySave": defineOperation({ ...write5, params: Type12.Object({ projectPath: Path2, entries: Entries }, strict), result: Memory }),
  /** Deletes the record and its conversations; the folder stays. Refused while one of them runs. */
  "project/remove": defineOperation({
    ...write5,
    params: Type12.Object({ path: Path2, deleteGroup: Type12.Optional(Type12.Boolean()) }, strict),
    result: typed()
  }),
  /** Clones into a new folder of `parentPath`; `projectGroup/create` then makes it a project. */
  "project/clone": defineOperation({ ...create3, params: Type12.Object({ url: Type12.String({ minLength: 1, maxLength: 4096 }), parentPath: Path2 }, strict), result: typed() })
};

// ../PI-Desktop/packages/shared/src/racp/operations/scheduled.ts
import Type13 from "typebox";
var Text5 = Type13.String({ maxLength: 8192 });
var nullable2 = (schema) => Type13.Optional(Type13.Union([schema, Type13.Null()]));
var one = (...values) => Type13.Unsafe({ type: "string", enum: values });
var ById2 = Type13.Object({ id: Id }, strict);
var fields = {
  title: Type13.Optional(Text5),
  cadence: Type13.Optional(one("manual", "hourly", "interval", "daily", "weekly")),
  enabled: Type13.Optional(Type13.Boolean()),
  schedule: nullable2(Type13.Unsafe({ type: "object" })),
  workspacePath: Type13.Optional(Text5),
  permissionMode: Type13.Optional(one("ask", "accept-edits", "auto")),
  thinkingLevel: nullable2(Type13.Unsafe({ type: "string", maxLength: 64 })),
  sessionMode: Type13.Optional(one("perRun", "reuse")),
  targetSessionId: nullable2(Id),
  providerId: nullable2(Id),
  modelId: nullable2(Text5)
};
var Prompt = Type13.String({ minLength: 1, maxLength: 2e5 });
var scheduledOperations = {
  "scheduled/list": defineOperation({ role: "owner", idempotency: "none", params: EmptyParams, result: typed() }),
  "scheduled/create": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type13.Object({ ...fields, prompt: Prompt }, strict),
    result: typed()
  }),
  "scheduled/update": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type13.Object({ ...fields, id: Id, prompt: Type13.Optional(Prompt) }, strict),
    result: typed()
  }),
  "scheduled/delete": defineOperation({ role: "owner", idempotency: "natural", params: ById2, result: OkResult }),
  /** Start a run now; it answers when the run is admitted. */
  "scheduled/execute": defineOperation({ role: "owner", idempotency: "key", params: ById2, result: typed() }),
  "scheduled/listRuns": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type13.Object({
      taskId: Type13.Optional(Id),
      limit: Type13.Optional(Type13.Integer({ minimum: 1, maximum: 200 })),
      latestPerTask: Type13.Optional(Type13.Boolean())
    }, strict),
    result: typed()
  }),
  /** Projects and conversations an editor can offer. */
  "scheduled/targets": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/sync.ts
import Type14 from "typebox";
var record3 = () => Type14.Unsafe({ type: "object" });
var read7 = { role: "owner", idempotency: "none", params: EmptyParams };
var write6 = { role: "owner", idempotency: "natural", params: EmptyParams };
var State = typed();
var Path3 = Type14.String({ minLength: 1, maxLength: 4096 });
var Password = Type14.String({ minLength: 1, maxLength: 4096 });
var Approval = Type14.Object({ input: record3() }, strict);
var HostKey = Type14.Object({ hostKey: Type14.String({ minLength: 1, maxLength: 200 }) }, strict);
var configSyncOperations = {
  "configSync/getState": defineOperation({ ...read7, result: State }),
  /** What a running sync is doing, reread after a `configSyncProgress` notice. */
  "configSync/progress": defineOperation({ ...read7, result: typed() }),
  "configSync/configure": defineOperation({ ...write6, params: Type14.Object({ input: record3() }, strict), result: State }),
  "configSync/test": defineOperation({ ...write6, params: Type14.Object({ input: record3() }, strict), result: typed() }),
  "configSync/syncNow": defineOperation({ ...write6, result: State }),
  "configSync/pause": defineOperation({ ...write6, params: Type14.Object({ paused: Type14.Boolean() }, strict), result: State }),
  "configSync/unlock": defineOperation({ ...write6, params: Type14.Object({ backupPassword: Password }, strict), result: State }),
  "configSync/approve": defineOperation({ ...write6, params: Approval, result: State }),
  "configSync/reject": defineOperation({ ...write6, params: Approval, result: State }),
  /** Folders of this Host for a synced project, from `project/browse`. */
  "configSync/mapProject": defineOperation({
    ...write6,
    params: Type14.Object({ logicalId: Type14.String({ minLength: 1, maxLength: 512 }), path: Type14.Optional(Path3), paths: Type14.Optional(Type14.Array(Path3, { maxItems: 100 })) }, strict),
    result: State
  }),
  "configSync/listHistory": defineOperation({ ...read7, result: typed() }),
  "configSync/restore": defineOperation({ ...write6, params: Type14.Object({ input: record3() }, strict), result: State }),
  "configSync/changePassword": defineOperation({ ...write6, params: Type14.Object({ input: record3() }, strict), result: State }),
  "configSync/disconnect": defineOperation({ ...write6, result: State })
};
var remoteHostOperations = {
  "remoteHost/list": defineOperation({ ...read7, result: typed() }),
  "remoteHost/pair": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type14.Object({ input: record3() }, strict),
    result: typed()
  }),
  /** Installs `pi-host` over SSH from the Host; answers when it is paired. */
  "remoteHost/bootstrap": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type14.Object({ input: record3() }, strict),
    result: typed()
  }),
  "remoteHost/reconnect": defineOperation({ ...write6, params: HostKey, result: typed() }),
  "remoteHost/remove": defineOperation({ ...write6, params: HostKey, result: OkResult })
};

// ../PI-Desktop/packages/shared/src/racp/operations/system.ts
import Type15 from "typebox";
var read8 = { role: "owner", idempotency: "none", params: EmptyParams };
var write7 = { role: "owner", idempotency: "natural", params: EmptyParams };
var Accepted = Type15.Object({ accepted: Type15.Literal(true) });
var Language = Type15.Object({ language: Type15.String({ minLength: 1, maxLength: 32 }) }, strict);
var systemOperations = {
  "update/getState": defineOperation({ ...read8, result: typed() }),
  "update/check": defineOperation({ ...write7, result: typed() }),
  /** Answers when the download ends; its progress is in `update/getState` after an `update` notice. */
  "update/download": defineOperation({ ...write7, result: typed() }),
  "update/install": defineOperation({ ...write7, result: Accepted }),
  "update/dismiss": defineOperation({ ...write7, result: OkResult }),
  "storage/get": defineOperation({ ...read8, result: typed() }),
  "storage/clearCache": defineOperation({ ...write7, params: Language, result: Accepted }),
  "storage/removeBackup": defineOperation({ ...write7, params: Language, result: Accepted }),
  /** Profile names and counts only; a cookie never leaves the Host. */
  "browserCookie/status": defineOperation({ ...read8, result: typed() }),
  "browserCookie/import": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type15.Object({ profile: Type15.String({ minLength: 1, maxLength: 64 }) }, strict),
    result: typed()
  }),
  "browserCookie/clear": defineOperation({ ...write7, result: OkResult }),
  "computer/capabilities": defineOperation({ ...read8, result: typed() }),
  /** Opens the system's own permission page on the Host; someone there has to allow it. */
  "computer/requestPermission": defineOperation({ ...write7, result: typed() }),
  /** What the agent is operating now. No operation creates a grant or sends input. */
  "computer/grantDescribe": defineOperation({ ...read8, result: typed() }),
  "computer/grantRevoke": defineOperation({ ...write7, result: typed() })
};
var notificationOperations = {
  "notification/list": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type15.Object({ unreadOnly: Type15.Optional(Type15.Boolean()), limit: Type15.Optional(Type15.Integer({ minimum: 1, maximum: 200 })) }, strict),
    result: typed()
  }),
  "notification/markRead": defineOperation({ role: "controller", idempotency: "natural", params: Type15.Object({ id: Id }, strict), result: OkResult }),
  "notification/markAllRead": defineOperation({ role: "controller", idempotency: "natural", params: EmptyParams, result: OkResult }),
  "notification/clear": defineOperation({ role: "controller", idempotency: "natural", params: EmptyParams, result: OkResult })
};

// ../PI-Desktop/packages/shared/src/racp/operations/admin.ts
var record4 = () => Type16.Unsafe({ type: "object" });
var Text6 = Type16.String({ maxLength: 8192 });
var Secret = Type16.String({ maxLength: 16384 });
var Headers = Type16.Record(Type16.String({ maxLength: 256 }), Text6);
var ProviderId = Type16.Object({ id: Id }, strict);
var SecretRef = Type16.Object({ secretRef: Type16.Literal(JEV_API_KEY_SECRET_REF) }, strict);
var providerFields = {
  vendorKey: Type16.Optional(Text6),
  type: Type16.Optional(Type16.Union([Type16.Literal("native"), Type16.Literal("openai_compatible"), Type16.Literal("custom")])),
  protocol: Type16.Optional(Text6),
  baseUrl: Type16.Optional(Text6),
  authKind: Type16.Optional(Text6),
  models: Type16.Optional(Type16.Array(record4(), { maxItems: 2e3 })),
  defaultModelId: Type16.Optional(Text6),
  secretValue: Type16.Optional(Secret),
  apiStyle: Type16.Optional(Text6),
  oauthAccountLabel: Type16.Optional(Text6),
  headers: Type16.Optional(Headers),
  supportsReasoning: Type16.Optional(Type16.Boolean()),
  supportedThinkingLevels: Type16.Optional(Type16.Array(Type16.Unsafe({ type: "string" }), { maxItems: 32 })),
  contextWindow: Type16.Optional(Type16.Number()),
  maxOutputTokens: Type16.Optional(Type16.Number()),
  temperature: Type16.Optional(Type16.Number())
};
var adminOperations = {
  ...capabilityOperations,
  ...pluginOperations,
  ...scheduledOperations,
  ...systemOperations,
  ...notificationOperations,
  ...projectOperations,
  ...conversationOperations,
  ...agentWorkOperations,
  ...browserOperations,
  ...pluginUiOperations,
  ...liveVoiceOperations,
  ...configSyncOperations,
  ...remoteHostOperations,
  "provider/list": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  }),
  "provider/reorder": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ id: Id, targetId: Id, placement: Type16.Union([Type16.Literal("before"), Type16.Literal("after")]) }, strict),
    result: OkResult
  }),
  "provider/create": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type16.Object({ name: Text6, ...providerFields }, strict),
    result: typed()
  }),
  "provider/update": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ id: Id, name: Type16.Optional(Text6), enabled: Type16.Optional(Type16.Boolean()), ...providerFields }, strict),
    result: typed()
  }),
  "provider/setModelContextPercent": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ providerId: Id, modelId: Id, percent: Type16.Integer({ minimum: 1, maximum: 100 }) }, strict),
    result: typed()
  }),
  "provider/delete": defineOperation({ role: "owner", idempotency: "natural", params: ProviderId, result: OkResult }),
  /** Without a value, clears the key. */
  "provider/setSecret": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ id: Id, secretValue: Type16.Optional(Secret) }, strict),
    result: typed()
  }),
  "provider/testConnection": defineOperation({
    role: "owner",
    idempotency: "none",
    params: ProviderId,
    result: typed()
  }),
  /** `apiKey` tries an unsaved service; a saved one uses its stored key. */
  "provider/listModels": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type16.Object({
      providerId: Type16.Optional(Id),
      baseUrl: Type16.Optional(Text6),
      apiKey: Type16.Optional(Secret),
      apiStyle: Type16.Optional(Text6),
      headers: Type16.Optional(Headers),
      source: Type16.Optional(Type16.Union([Type16.Literal("cache"), Type16.Literal("refresh")]))
    }, strict),
    result: typed()
  }),
  "provider/lookupModel": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type16.Object({ modelId: Text6, baseUrl: Type16.Optional(Text6), providerId: Type16.Optional(Text6), vendorKey: Type16.Optional(Text6) }, strict),
    result: typed()
  }),
  "provider/refreshModelCatalog": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: EmptyParams,
    result: typed()
  }),
  "provider/modelCatalogStatus": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  }),
  "provider/oauthVendors": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  }),
  /** The Host opens no browser: the device shows the vendor's page itself. */
  "provider/oauthStart": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type16.Object({ vendorId: Id }, strict),
    result: Type16.Object({ loginId: Type16.String() })
  }),
  /** Progress after the first `after` events, for the device that started the sign-in. */
  "provider/oauthEvents": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type16.Object({ loginId: Id, after: Type16.Integer({ minimum: 0 }) }, strict),
    result: typed()
  }),
  /** Without a value, cancels the sign-in. */
  "provider/oauthRespond": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ loginId: Id, promptId: Id, value: Type16.Optional(Secret) }, strict),
    result: OkResult
  }),
  "provider/oauthCancel": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ loginId: Id }, strict),
    result: OkResult
  }),
  "provider/oauthDelete": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ providerId: Id }, strict),
    result: OkResult
  }),
  "plugin/providerCatalog": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  }),
  "modelConfig/importScan": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: typed()
  }),
  "modelConfig/importRun": defineOperation({
    role: "owner",
    idempotency: "key",
    params: Type16.Object({ items: Type16.Array(record4(), { maxItems: 500 }) }, strict),
    result: typed()
  }),
  /** A proxy password arrives as `REDACTED_PROXY_PASSWORD`. */
  "setting/get": defineOperation({ role: "owner", idempotency: "none", params: EmptyParams, result: typed() }),
  /** Only the fields to change, so two open clients do not undo each other. */
  "setting/set": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ patch: record4() }, strict),
    result: OkResult
  }),
  "network/testProxy": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type16.Object({ settings: record4() }, strict),
    result: Type16.Object({ ok: Type16.Boolean(), error: Type16.Optional(Type16.String()) })
  }),
  "commandShell/list": defineOperation({ role: "owner", idempotency: "none", params: EmptyParams, result: typed() }),
  "secret/set": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type16.Object({ ...SecretRef.properties, value: Secret }, strict),
    result: OkResult
  }),
  "secret/delete": defineOperation({ role: "owner", idempotency: "natural", params: SecretRef, result: OkResult }),
  "secret/has": defineOperation({ role: "owner", idempotency: "none", params: SecretRef, result: Type16.Object({ has: Type16.Boolean() }) }),
  "jev/test": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type16.Object({ apiKey: Secret }, strict),
    result: typed()
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/catalog.ts
import Type17 from "typebox";
var ListParams = {
  query: Type17.Optional(Type17.String({ maxLength: 200 })),
  archived: Type17.Optional(Type17.Boolean()),
  cursor: Type17.Optional(Type17.String({ maxLength: 32 }))
};
var change = {
  revision: Id,
  name: Type17.Optional(Type17.String({ minLength: 1, maxLength: 120 })),
  pinned: Type17.Optional(Type17.Boolean()),
  archived: Type17.Optional(Type17.Boolean())
};
var catalogOperations = {
  "project/catalog": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type17.Object(ListParams, strict),
    result: typed()
  }),
  "project/organize": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type17.Object({ projectId: Id, ...change }, strict),
    result: OkResult
  }),
  /** Without `projectId`, every project's sessions by recent activity. */
  "session/catalog": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type17.Object({ projectId: Type17.Optional(Id), ...ListParams }, strict),
    result: typed()
  }),
  /** Full text of the conversations `session/catalog` lists; `matches` quote the messages found. */
  "session/search": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type17.Object({ query: Type17.String({ minLength: 1, maxLength: 1e3 }), cursor: ListParams.cursor }, strict),
    result: typed()
  }),
  "session/organize": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type17.Object({ sessionId: Id, ...change }, strict),
    result: OkResult
  }),
  "session/conversation": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: SessionIdParams,
    result: typed()
  }),
  "session/transcript": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type17.Object({ sessionId: Id, cursor: Type17.String({ maxLength: 32 }) }, strict),
    result: typed()
  }),
  "session/models": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: SessionIdParams,
    result: typed()
  }),
  /** Applies only while the session is idle and unchanged since `revision`. */
  "session/selectModel": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type17.Object({ sessionId: Id, providerId: Id, modelId: Id, revision: Id }, strict),
    result: OkResult
  }),
  "session/selectThinking": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type17.Object({ sessionId: Id, level: Id, revision: Id }, strict),
    result: OkResult
  }),
  "session/context": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: SessionIdParams,
    result: typed()
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/connection.ts
import Type19 from "typebox";

// ../PI-Desktop/packages/shared/src/racp/resources.ts
import Type18 from "typebox";
var RacpSessionSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  title: Type18.String(),
  projectId: Type18.Optional(Type18.String()),
  workspaceLabel: Type18.Optional(Type18.String()),
  mode: RacpSessionModeSchema,
  status: RacpSessionStatusSchema,
  planningState: RacpPlanningStateSchema,
  permissionMode: RacpPermissionModeSchema,
  activeTurnId: Type18.Optional(Type18.String()),
  queuedTurnIds: Type18.Array(Type18.String()),
  revision: Type18.Integer({ minimum: 0 }),
  createdAt: Type18.String(),
  updatedAt: Type18.String()
});
var RacpRemoteErrorSchema = Type18.Object({
  code: Type18.String({ minLength: 1 }),
  message: Type18.String(),
  retriable: Type18.Boolean(),
  traceId: Type18.String(),
  details: Type18.Optional(Type18.Unknown())
});
var RacpTurnSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  sessionId: Type18.String({ minLength: 1 }),
  status: RacpTurnStatusSchema,
  admission: RacpTurnAdmissionSchema,
  queuePosition: Type18.Optional(Type18.Integer({ minimum: 1 })),
  effectivePermissionMode: RacpPermissionModeSchema,
  idempotencyKey: Type18.Optional(Type18.String()),
  startedAt: Type18.Optional(Type18.String()),
  endedAt: Type18.Optional(Type18.String()),
  error: Type18.Optional(RacpRemoteErrorSchema)
});
var RacpItemSummarySchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  turnId: Type18.String({ minLength: 1 }),
  itemType: RacpItemTypeSchema,
  status: Type18.Union([Type18.Literal("streaming"), Type18.Literal("completed")]),
  sequence: Type18.Optional(Type18.Integer({ minimum: 1 })),
  createdAt: Type18.String(),
  parentToolCallId: Type18.Optional(Type18.String()),
  nestedParentToolCallId: Type18.Optional(Type18.String()),
  agentName: Type18.Optional(Type18.String()),
  content: Type18.Unknown()
});
var RacpApprovalDecisionSchema = Type18.Union([
  Type18.Literal("allow-once"),
  Type18.Literal("allow-session"),
  Type18.Literal("deny"),
  Type18.Literal("approve"),
  Type18.Literal("reject")
]);
var RacpApprovalRequestSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  sessionId: Type18.String({ minLength: 1 }),
  turnId: Type18.String({ minLength: 1 }),
  kind: Type18.Union([Type18.Literal("tool"), Type18.Literal("plan"), Type18.Literal("goal")]),
  summary: Type18.String(),
  expiresAt: Type18.String(),
  revision: Type18.Integer({ minimum: 0 }),
  toolName: Type18.Optional(Type18.String()),
  risk: Type18.Optional(Type18.Union([Type18.Literal("low"), Type18.Literal("medium"), Type18.Literal("high")])),
  agentName: Type18.Optional(Type18.String()),
  parentToolCallId: Type18.Optional(Type18.String()),
  nestedParentToolCallId: Type18.Optional(Type18.String()),
  title: Type18.Optional(Type18.String()),
  question: Type18.Optional(Type18.String()),
  artifact: Type18.Optional(
    Type18.Object({
      relativePath: Type18.String(),
      sha256: Type18.String(),
      sizeBytes: Type18.Integer({ minimum: 0 })
    })
  ),
  allowedDecisions: Type18.Array(RacpApprovalDecisionSchema, { minItems: 1 }),
  allowedPermissionModes: Type18.Optional(Type18.Array(RacpPermissionModeSchema))
});
var RacpApprovalResponseSchema = Type18.Object({
  approvalId: Type18.String({ minLength: 1 }),
  decision: RacpApprovalDecisionSchema,
  permissionMode: Type18.Optional(RacpPermissionModeSchema),
  context: RacpRequestContextSchema
});
var RacpApprovalResultSchema = Type18.Object({
  approvalId: Type18.String({ minLength: 1 }),
  status: Type18.Union([Type18.Literal("resolved"), Type18.Literal("expired"), Type18.Literal("canceled")]),
  decision: Type18.Optional(RacpApprovalDecisionSchema),
  permissionMode: Type18.Optional(RacpPermissionModeSchema),
  alreadyResolved: Type18.Boolean(),
  revision: Type18.Integer({ minimum: 0 })
});
var RacpInputRequestSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  sessionId: Type18.String({ minLength: 1 }),
  turnId: Type18.String({ minLength: 1 }),
  expiresAt: Type18.String(),
  agentName: Type18.Optional(Type18.String()),
  parentToolCallId: Type18.Optional(Type18.String()),
  nestedParentToolCallId: Type18.Optional(Type18.String()),
  questions: Type18.Array(
    Type18.Object({
      id: Type18.String({ minLength: 1 }),
      question: Type18.String(),
      options: Type18.Array(Type18.String()),
      multiSelect: Type18.Boolean()
    }),
    { minItems: 1 }
  )
});
var RacpInputResponseSchema = Type18.Object({
  inputId: Type18.String({ minLength: 1 }),
  /** `null` skips a question, matching the local `AskToolResolution`. */
  answers: Type18.Array(Type18.Union([Type18.Array(Type18.String()), Type18.Null()])),
  context: RacpRequestContextSchema
});
var RacpAttachmentSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  /** Absent for a file the Host itself takes in, such as a plugin package. */
  sessionId: Type18.Optional(Type18.String({ minLength: 1 })),
  name: Type18.String(),
  mimeType: Type18.String(),
  sizeBytes: Type18.Integer({ minimum: 0 }),
  sha256: Type18.String({ minLength: 64, maxLength: 64 }),
  status: Type18.Union([Type18.Literal("pending"), Type18.Literal("ready"), Type18.Literal("expired"), Type18.Literal("rejected")]),
  expiresAt: Type18.String()
});
var RacpDeviceSchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  label: Type18.String(),
  kind: Type18.Union([Type18.Literal("browser"), Type18.Literal("app"), Type18.Literal("desktop")]),
  roles: Type18.Array(RacpRoleSchema),
  lastSeenAt: Type18.String(),
  /** The device that made this request. */
  current: Type18.Boolean()
});
var RacpHostSummarySchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  label: Type18.String(),
  status: Type18.Union([Type18.Literal("online"), Type18.Literal("offline")]),
  lastSeenAt: Type18.String(),
  protocolVersion: Type18.String()
});
var RacpProjectSummarySchema = Type18.Object({
  id: Type18.String({ minLength: 1 }),
  label: Type18.String(),
  archived: Type18.Boolean()
});
var RacpSessionSnapshotSchema = Type18.Object({
  session: RacpSessionSchema,
  activeTurn: Type18.Optional(RacpTurnSchema),
  queuedTurns: Type18.Array(RacpTurnSchema),
  items: Type18.Array(RacpItemSummarySchema),
  activeItems: Type18.Array(RacpItemSummarySchema),
  pendingApprovals: Type18.Array(RacpApprovalRequestSchema),
  pendingInputs: Type18.Array(RacpInputRequestSchema),
  hasMoreHistory: Type18.Boolean(),
  cursor: RacpCursorSchema,
  revision: Type18.Integer({ minimum: 0 }),
  generatedAt: Type18.String()
});

// ../PI-Desktop/packages/shared/src/racp/operations/connection.ts
var connectionOperations = {
  "connection/initialize": defineOperation({
    role: "authenticated",
    idempotency: "none",
    params: RacpInitializeParamsSchema,
    result: RacpInitializeResultSchema
  }),
  "connection/ping": defineOperation({
    role: "authenticated",
    idempotency: "none",
    params: EmptyParams,
    result: Type19.Object({ ok: Type19.Boolean(), serverTime: Type19.String() })
  }),
  /** Exchange a single-use pairing token for a device credential (security §3.4). */
  "connection/pair": defineOperation({
    role: "authenticated",
    idempotency: "none",
    params: Type19.Object({ deviceLabel: Type19.Optional(Type19.String()) }),
    result: Type19.Object({ deviceId: Id, deviceToken: Id, roles: Type19.Array(RacpRoleSchema) })
  }),
  "device/list": defineOperation({
    role: "owner",
    idempotency: "none",
    params: EmptyParams,
    result: Type19.Object({ devices: Type19.Array(RacpDeviceSchema) })
  }),
  /** Closes the device's connections, so it returns with the new roles. */
  "device/setRoles": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type19.Object({ deviceId: Id, roles: Type19.Array(RacpRoleSchema, { minItems: 1, maxItems: 4 }) }),
    result: OkResult
  }),
  "device/revoke": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type19.Object({ deviceId: Id }),
    result: Type19.Object({ revoked: Type19.Boolean() })
  }),
  /** Gateway deployments only; a Host answers `METHOD_NOT_FOUND`. */
  "host/list": defineOperation({
    role: "authenticated",
    idempotency: "none",
    params: EmptyParams,
    result: Type19.Object({ hosts: Type19.Array(RacpHostSummarySchema) })
  }),
  "events/subscribe": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type19.Object({
      scope: RacpEventScopeSchema,
      sessionId: Type19.Optional(Id),
      after: Type19.Optional(RacpCursorSchema)
    }),
    result: Type19.Object({
      subscriptionId: Id,
      scope: RacpEventScopeSchema,
      sessionId: Type19.Optional(Type19.String()),
      starting: RacpCursorSchema,
      replayComplete: Type19.Boolean(),
      resyncReason: Type19.Optional(Type19.Union([Type19.Literal("epoch"), Type19.Literal("evicted"), Type19.Literal("ahead")]))
    })
  }),
  "events/unsubscribe": defineOperation({
    role: "viewer",
    idempotency: "natural",
    params: Type19.Object({ subscriptionId: Id }),
    result: Type19.Object({ removed: Type19.Boolean() })
  }),
  "events/ack": defineOperation({
    role: "viewer",
    idempotency: "natural",
    params: Type19.Object({ subscriptionId: Id, sequence: Type19.Integer({ minimum: 0 }) }),
    result: OkResult
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/session.ts
import Type20 from "typebox";
var SessionResult = Type20.Object({ session: RacpSessionSchema });
var TurnResult = Type20.Object({ turn: RacpTurnSchema });
var TurnIdParams = Type20.Object({ turnId: Id });
var configuration = {
  mode: Type20.Optional(RacpSessionModeSchema),
  providerId: Type20.Optional(Type20.String()),
  modelId: Type20.Optional(Type20.String()),
  thinkingLevel: Type20.Optional(Type20.String()),
  permissionMode: Type20.Optional(RacpPermissionModeSchema)
};
var sessionOperations = {
  "session/list": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: EmptyParams,
    result: Type20.Object({ sessions: Type20.Array(RacpSessionSchema) })
  }),
  "session/get": defineOperation({ role: "viewer", idempotency: "none", params: SessionIdParams, result: SessionResult }),
  "session/create": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type20.Object({ title: Type20.Optional(Type20.String()), projectId: Type20.Optional(Type20.String()), ...configuration }, strict),
    result: SessionResult
  }),
  "session/attach": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type20.Object({
      sessionId: Id,
      role: Type20.Optional(RacpRoleSchema),
      after: Type20.Optional(RacpCursorSchema),
      includeSnapshot: Type20.Optional(Type20.Boolean())
    }),
    result: Type20.Object({
      session: RacpSessionSchema,
      role: RacpRoleSchema,
      replayComplete: Type20.Boolean(),
      resyncReason: Type20.Optional(Type20.Union([Type20.Literal("epoch"), Type20.Literal("evicted"), Type20.Literal("ahead")])),
      snapshot: Type20.Optional(RacpSessionSnapshotSchema)
    })
  }),
  "session/history": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type20.Object({
      sessionId: Id,
      beforeItemId: Type20.Optional(Type20.String()),
      limit: Type20.Optional(Type20.Integer({ minimum: 1 }))
    }),
    result: Type20.Object({ items: Type20.Array(RacpItemSummarySchema), hasMore: Type20.Boolean(), revision: Type20.Integer({ minimum: 0 }) })
  }),
  "session/configure": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type20.Object({ sessionId: Id, ...configuration }, strict),
    result: SessionResult
  }),
  "session/fork": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type20.Object({ sessionId: Id, title: Type20.Optional(Type20.String()), throughMessageId: Type20.Optional(Type20.String()) }),
    result: SessionResult
  }),
  "session/rename": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type20.Object({ sessionId: Id, title: Id }),
    result: OkResult
  }),
  /** The Host's own deterministic first-prompt title; never a controller choice. */
  "session/deriveTitle": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type20.Object({ sessionId: Id, title: Id }),
    result: Type20.Object({ updated: Type20.Boolean() })
  }),
  "session/delete": defineOperation({ role: "owner", idempotency: "natural", params: SessionIdParams, result: OkResult }),
  "session/compact": defineOperation({
    role: "controller",
    idempotency: "key",
    params: SessionIdParams,
    result: Type20.Object({ accepted: Type20.Boolean() })
  }),
  "session/archive": defineOperation({ role: "controller", idempotency: "natural", params: SessionIdParams, result: OkResult }),
  /** Revokes a paired device; the 1.0 name of `device/revoke`. */
  "session/revoke": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type20.Object({ deviceId: Id }),
    result: Type20.Object({ revoked: Type20.Boolean() })
  })
};
var turnOperations = {
  /** Deduplicated by Agent Host admission rather than the server ledger (spec §7.3). */
  "turn/start": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type20.Object({
      sessionId: Id,
      idempotencyKey: Type20.Optional(Id),
      admission: Type20.Optional(Type20.Union([Type20.Literal("reject_if_busy"), Type20.Literal("queue")])),
      input: Type20.Object({
        text: Type20.String(),
        /** Ids of ready attachments of this session. */
        attachments: Type20.Optional(Type20.Array(Id, { maxItems: 20 })),
        sessionMessageId: Type20.Optional(Type20.String()),
        /** Client-chosen id for the durable user row (D288). */
        messageId: Type20.Optional(Type20.String()),
        /** Makes the text a Goal the agent works on over many turns; refused while the session has another task. */
        startGoal: Type20.Optional(Type20.Boolean())
      }),
      context: RacpRequestContextSchema
    }),
    result: Type20.Object({
      accepted: Type20.Literal(true),
      turn: RacpTurnSchema,
      cursor: RacpCursorSchema,
      promotion: Type20.Optional(Type20.Literal("degraded"))
    })
  }),
  /** Adds a message to the running turn. The transcript event names its row. */
  "turn/steer": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type20.Object({
      turnId: Id,
      input: Type20.Object({ text: Type20.String(), attachments: Type20.Optional(Type20.Array(Id, { maxItems: 20 })) })
    }),
    result: TurnResult
  }),
  "turn/get": defineOperation({ role: "viewer", idempotency: "none", params: TurnIdParams, result: TurnResult }),
  "turn/stop": defineOperation({ role: "controller", idempotency: "natural", params: TurnIdParams, result: TurnResult }),
  "turn/interrupt": defineOperation({ role: "controller", idempotency: "natural", params: TurnIdParams, result: TurnResult }),
  "turn/cancel": defineOperation({ role: "controller", idempotency: "natural", params: TurnIdParams, result: TurnResult }),
  "turn/prioritize": defineOperation({ role: "controller", idempotency: "natural", params: TurnIdParams, result: TurnResult }),
  "approval/respond": defineOperation({
    role: "approver",
    idempotency: "natural",
    params: RacpApprovalResponseSchema,
    result: RacpApprovalResultSchema
  }),
  "input/respond": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: RacpInputResponseSchema,
    result: typed()
  }),
  /** For a turn in `sessionId`. Without one, `owner` only: a file for an operation such as `skill/import`. */
  "attachment/create": defineOperation({
    role: "controller",
    idempotency: "key",
    params: Type20.Object({
      sessionId: Type20.Optional(Id),
      name: Id,
      mimeType: Id,
      sizeBytes: Type20.Integer({ minimum: 0 }),
      sha256: Type20.String({ pattern: "^[0-9a-fA-F]{64}$" })
    }),
    result: Type20.Object({ attachment: RacpAttachmentSchema })
  }),
  /** Ordered base64 chunks; repeating an accepted chunk is a no-op (spec §10). */
  "attachment/append": defineOperation({
    role: "controller",
    idempotency: "none",
    params: Type20.Object({
      attachmentId: Id,
      offset: Type20.Integer({ minimum: 0 }),
      data: Type20.String({ minLength: 1, maxLength: Math.ceil(RACP_CHUNK_BYTES / 3) * 4 })
    }),
    result: Type20.Object({ receivedBytes: Type20.Integer({ minimum: 0 }) })
  }),
  "attachment/complete": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type20.Object({ attachmentId: Id }),
    result: Type20.Object({ attachment: RacpAttachmentSchema })
  }),
  /** Part of a stored attachment, by the content address its transcript entry carries. */
  "blob/read": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: Type20.Object({
      ref: Id,
      offset: Type20.Integer({ minimum: 0 }),
      length: Type20.Integer({ minimum: 1, maximum: RACP_CHUNK_BYTES })
    }),
    result: Type20.Object({ data: Type20.String(), sizeBytes: Type20.Integer({ minimum: 0 }), eof: Type20.Boolean() })
  }),
  "tools/advertise": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type20.Object({ sessionId: Id, tools: Type20.Array(Type20.Unknown()) }),
    result: OkResult
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/workspace.ts
import Type23 from "typebox";

// ../PI-Desktop/packages/shared/src/racp-workspace-files.ts
import Type21 from "typebox";
import * as Value from "typebox/value";
var path = Type21.String({ minLength: 1, maxLength: 4096 });
var skillRoot = Type21.String({
  minLength: 1,
  maxLength: 4096,
  pattern: String.raw`^(?!.*(?:^|[/\\])\.\.(?:[/\\]|$))[^\x00-\x1f\x7f-\x9f]+$`
});
var id = Type21.String({ pattern: "^[a-z0-9][a-z0-9-]{0,63}$" });
var strict2 = { additionalProperties: false };
var WorkspaceFilesRequestSchema = Type21.Union([
  Type21.Object({
    path,
    operation: Type21.Union([Type21.Literal("list"), Type21.Literal("read"), Type21.Literal("index"), Type21.Literal("resolve"), Type21.Literal("image"), Type21.Literal("diff"), Type21.Literal("instructions")]),
    ref: Type21.Optional(Type21.String({ maxLength: 4096 })),
    mimeType: Type21.Optional(Type21.String({ maxLength: 256 }))
  }, strict2),
  Type21.Object({ path: skillRoot, operation: Type21.Literal("skills.list") }, strict2),
  Type21.Object({ path: skillRoot, operation: Type21.Literal("skills.read"), id }, strict2)
]);
var maxSkillBytes = 128 * 1024;
var metadata = Type21.Object({
  id,
  name: Type21.String({ pattern: String.raw`\S`, maxLength: 120 }),
  description: Type21.Optional(Type21.String({ maxLength: 400 })),
  path: Type21.String({
    maxLength: 4096,
    pattern: String.raw`^\.agents/skills/(?!\.{1,2}/)[^/\\\x00-\x1f\x7f-\x9f]+(?:\.md|/SKILL\.md)$`
  }),
  sizeBytes: Type21.Integer({ minimum: 0, maximum: maxSkillBytes })
}, strict2);
var list = Type21.Object({ skills: Type21.Array(metadata, { maxItems: 256 }) }, strict2);
var read9 = Type21.Union([
  Type21.Object({ skill: metadata, body: Type21.String({ maxLength: maxSkillBytes }) }, strict2),
  Type21.Object({ skill: Type21.Null(), body: Type21.Null() }, strict2)
]);
var encoder = new TextEncoder();

// ../PI-Desktop/packages/shared/src/racp/workspace.ts
import Type22 from "typebox";
var WorkspacePluginFilesRequestSchema = Type22.Object({
  path: Type22.String({ minLength: 1, maxLength: 4096 }),
  ref: Type22.String({ maxLength: 4096 }),
  operation: Type22.Union([Type22.Literal("list"), Type22.Literal("preview")]),
  scope: Type22.Array(Type22.String())
}, { additionalProperties: false });
var PluginFileEntrySchema = Type22.Object({
  name: Type22.String({ minLength: 1 }),
  path: Type22.String({ minLength: 1 }),
  isDirectory: Type22.Boolean(),
  size: Type22.Optional(Type22.Integer({ minimum: 0 })),
  mtimeMs: Type22.Optional(Type22.Number())
}, { additionalProperties: false });
var PluginPreviewMetadata = { size: Type22.Integer({ minimum: 0 }), mtimeMs: Type22.Number() };
var WorkspacePluginFilesResultSchema = Type22.Union([
  Type22.Object({ kind: Type22.Literal("list"), entries: Type22.Array(PluginFileEntrySchema) }, { additionalProperties: false }),
  Type22.Object({ kind: Type22.Literal("text"), content: Type22.String(), ...PluginPreviewMetadata }, { additionalProperties: false }),
  Type22.Object({ kind: Type22.Literal("image"), dataUrl: Type22.String({ pattern: "^data:image/[a-zA-Z0-9.+-]+;base64," }), ...PluginPreviewMetadata }, { additionalProperties: false }),
  Type22.Object({ kind: Type22.Union([Type22.Literal("binary"), Type22.Literal("tooLarge")]), ...PluginPreviewMetadata }, { additionalProperties: false })
]);
var WorkspaceToolExecuteSchema = Type22.Object({
  path: Type22.String({ minLength: 1, maxLength: 4096 }),
  sessionId: Type22.String({ minLength: 1, maxLength: 256 }),
  turnId: Type22.String({ minLength: 1, maxLength: 256 }),
  toolCallId: Type22.String({ minLength: 1, maxLength: 256 }),
  toolName: Type22.Union([Type22.Literal("Read"), Type22.Literal("Glob"), Type22.Literal("Grep"), Type22.Literal("Write"), Type22.Literal("Edit"), Type22.Literal("Bash")]),
  args: Type22.Record(Type22.String(), Type22.Unknown()),
  timeoutMs: Type22.Optional(Type22.Integer({ minimum: 1, maximum: 216e5 })),
  expectedCommandShellId: Type22.Optional(Type22.String({ minLength: 1, maxLength: 256 })),
  expectedCommandShellDialect: Type22.Optional(Type22.Union([Type22.Literal("posix"), Type22.Literal("powershell"), Type22.Literal("cmd")]))
}, { additionalProperties: false });
var WorkspaceToolAbortSchema = Type22.Object({
  sessionId: Type22.String({ minLength: 1, maxLength: 256 }),
  toolCallId: Type22.String({ minLength: 1, maxLength: 256 })
}, { additionalProperties: false });

// ../PI-Desktop/packages/shared/src/racp/operations/workspace.ts
var PathParams = Type23.Object({ sessionId: Id, path: Type23.Optional(Type23.String()) });
var size2 = Type23.Integer({ minimum: 1, maximum: 1e3 });
var workspaceOperations = {
  "project/list": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: EmptyParams,
    result: Type23.Object({ projects: Type23.Array(RacpProjectSummarySchema) })
  }),
  /** Register a Host directory as a project; the Host canonicalizes and validates the path. */
  "project/register": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: Type23.Object({ path: Id }),
    result: Type23.Object({ project: Type23.Intersect([RacpProjectSummarySchema, Type23.Object({ path: Type23.String() })]) })
  }),
  /** List directories under a Host path, for the remote folder picker; bounded and owner-only. */
  "project/browse": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type23.Object({ path: Type23.Optional(Type23.String()) }),
    result: Type23.Object({
      path: Type23.String(),
      parent: Type23.Optional(Type23.String()),
      entries: Type23.Array(Type23.Object({ name: Type23.String(), path: Type23.String() }))
    })
  }),
  "workspace/list": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: PathParams,
    result: typed()
  }),
  "workspace/read": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: PathParams,
    result: typed()
  }),
  "workspace/diff": defineOperation({
    role: "viewer",
    idempotency: "none",
    params: SessionIdParams,
    result: typed()
  }),
  /** Fenced per tool call by the Host's own replay guard (spec §6.2.1). */
  "workspace/toolExecute": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: WorkspaceToolExecuteSchema,
    result: typed()
  }),
  "workspace/toolAbort": defineOperation({
    role: "owner",
    idempotency: "natural",
    params: WorkspaceToolAbortSchema,
    result: OkResult
  }),
  "workspace/toolShell": defineOperation({
    role: "owner",
    idempotency: "none",
    params: Type23.Object({}, strict),
    result: typed()
  }),
  "workspace/files": defineOperation({
    role: "owner",
    idempotency: "none",
    params: WorkspaceFilesRequestSchema,
    result: typed()
  }),
  "workspace/pluginFiles": defineOperation({
    role: "owner",
    idempotency: "none",
    params: WorkspacePluginFilesRequestSchema,
    result: WorkspacePluginFilesResultSchema
  })
};
var terminalOperations = {
  /** Not keyed: output is bound to the connection that opened it. */
  "terminal/open": defineOperation({
    role: "controller",
    idempotency: "none",
    params: Type23.Object({
      sessionId: Id,
      cols: Type23.Optional(size2),
      rows: Type23.Optional(size2),
      /** Re-attach to a terminal this session already has open. */
      terminalId: Type23.Optional(Id)
    }),
    /** `replay` is the bounded ring, base64. */
    result: Type23.Object({ terminalId: Id, replay: Type23.String(), cols: Type23.Integer(), rows: Type23.Integer() })
  }),
  "terminal/input": defineOperation({
    role: "controller",
    idempotency: "none",
    params: Type23.Object({ terminalId: Id, data: Type23.String() }),
    result: OkResult
  }),
  "terminal/resize": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type23.Object({ terminalId: Id, cols: size2, rows: size2 }),
    result: OkResult
  }),
  "terminal/close": defineOperation({
    role: "controller",
    idempotency: "natural",
    params: Type23.Object({ terminalId: Id }),
    result: OkResult
  })
};

// ../PI-Desktop/packages/shared/src/racp/operations/index.ts
var RACP_OPERATIONS = {
  ...connectionOperations,
  ...workspaceOperations,
  ...catalogOperations,
  ...sessionOperations,
  ...turnOperations,
  ...terminalOperations,
  ...adminOperations
};
function rolesAllowOperation(roles, operation2) {
  const required = RACP_OPERATIONS[operation2].role;
  if (required === "authenticated") return true;
  if (roles.includes("owner")) return true;
  if (required === "viewer") return roles.length > 0;
  return roles.includes(required);
}

// ../PI-Desktop/packages/shared/src/racp/racp-error.ts
var RacpError = class extends Error {
  code;
  retriable;
  details;
  constructor(code, message, options = {}) {
    super(message);
    this.name = "RacpError";
    this.code = code;
    const registered = RACP_ERROR_CODES[code];
    this.retriable = options.retriable ?? (registered ? registered.retriable === true : false);
    this.details = options.details;
  }
  toRemoteError(traceId) {
    return {
      code: this.code,
      message: this.message,
      retriable: this.retriable,
      traceId,
      ...this.details === void 0 ? {} : { details: this.details }
    };
  }
};
function isRacpError(value) {
  return value instanceof RacpError;
}

// ../PI-Desktop/packages/shared/src/racp/wire.ts
var RACP_EVENT_NOTIFICATION = "session/event";
var RACP_SUBSCRIPTION_CLOSED_NOTIFICATION = "events/closed";
var RACP_INITIALIZED_NOTIFICATION = "notifications/initialized";

// ../PI-Desktop/packages/shared/src/racp/jsonrpc.ts
var JSON_RPC_CODES = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  application: -32e3
};
function isRequest(message) {
  return "method" in message && "id" in message && message.id !== void 0 && message.id !== null;
}
function isNotification(message) {
  return "method" in message && !("id" in message && message.id !== void 0 && message.id !== null);
}
function isResponse(message) {
  return !("method" in message) && "id" in message;
}
function parseFrame(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record5 = value;
  if (record5.jsonrpc !== "2.0") return null;
  const hasMethod = typeof record5.method === "string";
  const hasId = typeof record5.id === "string" || typeof record5.id === "number";
  if (hasMethod) return record5;
  if (hasId && ("result" in record5 || "error" in record5)) return record5;
  return null;
}
function encodeFrame(message) {
  return JSON.stringify(message);
}
function errorFromObject(error) {
  const remote = error.data;
  if (remote && typeof remote.code === "string") {
    return new RacpError(remote.code, remote.message || error.message, {
      retriable: remote.retriable,
      details: { ...remote.details === void 0 ? {} : { details: remote.details }, traceId: remote.traceId }
    });
  }
  const code = error.code === JSON_RPC_CODES.methodNotFound ? "METHOD_NOT_FOUND" : "INTERNAL";
  return new RacpError(code, error.message);
}

// ../PI-Desktop/packages/racp-client/src/keepalive.ts
var KEEPALIVE_IDLE_MS = 1e4;
var KEEPALIVE_TIMEOUT_MS = 2e4;
var KEEPALIVE_WAKE_TIMEOUT_MS = 8e3;
var PAUSED_MS = 5e3;
function createKeepalive(options) {
  let timer;
  let lastReceived = Date.now();
  let deadline = null;
  let excused = false;
  const schedule = (ms, run2) => {
    clearTimeout(timer);
    timer = setTimeout(run2, ms);
    timer.unref?.();
  };
  const idle = () => {
    const rest = lastReceived + KEEPALIVE_IDLE_MS - Date.now();
    if (rest <= 0) ask(KEEPALIVE_TIMEOUT_MS);
    else schedule(Math.min(rest, KEEPALIVE_IDLE_MS), idle);
  };
  const ask = (timeoutMs) => {
    deadline = Date.now() + timeoutMs;
    schedule(timeoutMs, () => {
      if (!excused && Date.now() - deadline > PAUSED_MS) {
        excused = true;
        return ask(KEEPALIVE_WAKE_TIMEOUT_MS);
      }
      options.onDead();
    });
    options.ping();
  };
  schedule(KEEPALIVE_IDLE_MS, idle);
  return {
    received() {
      lastReceived = Date.now();
      excused = false;
      if (deadline === null) return;
      deadline = null;
      schedule(KEEPALIVE_IDLE_MS, idle);
    },
    check() {
      const left = deadline === null ? 0 : deadline - Date.now();
      if (left > 0 && left <= KEEPALIVE_WAKE_TIMEOUT_MS) return;
      ask(KEEPALIVE_WAKE_TIMEOUT_MS);
    },
    stop: () => clearTimeout(timer)
  };
}

// ../PI-Desktop/packages/racp-client/src/client.ts
var RacpClient = class {
  constructor(options) {
    this.options = options;
  }
  options;
  transport = null;
  keepalive = null;
  lastError;
  /** Ends the current backoff wait early. */
  skipBackoff = null;
  pending = /* @__PURE__ */ new Map();
  counter = 0;
  stateValue = "disconnected";
  closedByUser = false;
  suspended = false;
  reconnectAttempt = 0;
  reconnecting = null;
  initializeResult = null;
  cursors = /* @__PURE__ */ new Map();
  hostCursor = null;
  generation = 0;
  connecting = null;
  get state() {
    return this.stateValue;
  }
  get initialized() {
    return this.initializeResult;
  }
  /** Last durable cursor seen for a session, for `after` on resubscribe. */
  cursorFor(sessionId) {
    return this.cursors.get(sessionId);
  }
  cursorForHost() {
    return this.hostCursor ?? void 0;
  }
  connect() {
    if (this.stateValue === "connected" && this.initializeResult) return Promise.resolve(this.initializeResult);
    if (this.connecting) return this.connecting;
    const generation = ++this.generation;
    this.closedByUser = false;
    this.suspended = false;
    this.setState("connecting");
    const operation2 = this.open(generation).then((result) => {
      this.assertCurrent(generation);
      this.reconnectAttempt = 0;
      this.setState("connected");
      return result;
    }).catch((error) => {
      const typed2 = toRacpError(error, "REMOTE_CONNECTION_FAILED");
      if (generation === this.generation && !this.closedByUser) this.setState("error", typed2);
      throw typed2;
    }).finally(() => {
      if (this.connecting === operation2) this.connecting = null;
    });
    this.connecting = operation2;
    return operation2;
  }
  async close() {
    this.closedByUser = true;
    this.generation++;
    this.connecting = null;
    this.reconnecting = null;
    const transport = this.detach();
    this.rejectPending(new RacpError("HOST_DISCONNECTED", "client closed"));
    transport?.close(1e3, "client closed");
    this.setState("disconnected");
  }
  /**
   * Run one catalog operation with its typed parameters and result. Reuse the
   * idempotency key when retrying the same intent after a lost reply.
   */
  call(operation2, params, options = {}) {
    const keyed = options.idempotencyKey !== void 0 && RACP_OPERATIONS[operation2].idempotency === "key" && this.initializeResult?.operations !== void 0;
    const input = keyed ? { ...params, context: { requestId: options.idempotencyKey, idempotencyKey: options.idempotencyKey } } : params;
    return this.request(operation2, input, options.timeoutMs);
  }
  /**
   * Whether the connected Host performs an operation. A 1.0 Host sends no list;
   * its fixed catalog minus the capabilities it lacks answers instead.
   */
  supports(operation2) {
    const init = this.initializeResult;
    if (!init) return false;
    if (init.operations) return init.operations.includes(operation2);
    if (operation2.startsWith("terminal/")) return init.capabilities.terminal;
    if (operation2.startsWith("workspace/tool")) return init.capabilities.workspaceTools === true;
    if (operation2 === "workspace/files") return init.capabilities.workspaceFiles === true;
    if (operation2 === "workspace/pluginFiles") return init.capabilities.workspacePluginFiles === true;
    if (operation2.startsWith("attachment/")) return init.capabilities.attachments;
    if (operation2 === "tools/advertise") return init.capabilities.toolRelay;
    return operation2 in RACP_OPERATIONS && operation2 !== "session/archive" && operation2 !== "host/list";
  }
  /** Release the socket while an app is in the background; cursors are kept. */
  suspend() {
    if (this.closedByUser || this.suspended || this.stateValue === "disconnected" || this.stateValue === "error") return;
    this.suspended = true;
    this.generation++;
    this.connecting = null;
    this.reconnecting = null;
    const transport = this.detach();
    this.rejectPending(new RacpError("HOST_DISCONNECTED", "client suspended", { retriable: true }));
    transport?.close(1e3, "client suspended");
    this.setState("reconnecting");
  }
  /** Return to the foreground: reconnect now instead of waiting out a backoff. */
  resume() {
    if (this.closedByUser || this.stateValue !== "reconnecting") return;
    this.suspended = false;
    this.generation++;
    this.reconnectAttempt = 0;
    this.startReconnecting(true);
  }
  /**
   * The device woke up, the network changed or the user came back. Verifies a
   * live connection instead of replacing it, and otherwise retries now, also
   * after a failed first connection or a spent retry budget.
   */
  wake() {
    if (this.closedByUser || this.suspended) return;
    if (this.stateValue === "connected") {
      this.keepalive?.check();
    } else if (this.stateValue === "reconnecting") {
      this.reconnectAttempt = 0;
      this.skipBackoff?.();
    } else if (this.stateValue === "error" && this.lastError?.retriable && this.options.reconnect?.enabled) {
      this.generation++;
      this.reconnectAttempt = 0;
      this.setState("reconnecting");
      this.startReconnecting(true);
    }
  }
  request(method, params, timeoutMs) {
    const transport = this.transport;
    if (!transport || this.stateValue !== "connected") {
      return Promise.reject(new RacpError("HOST_DISCONNECTED", `not connected (${this.stateValue})`, { retriable: true }));
    }
    return this.send(transport, method, params, timeoutMs);
  }
  send(transport, method, params, timeoutMs) {
    this.counter += 1;
    const id2 = `c${this.counter}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id2);
        reject(new RacpError("TIMEOUT", `${method} timed out`, { retriable: true }));
      }, timeoutMs ?? this.options.requestTimeoutMs ?? 15e3);
      timer.unref?.();
      this.pending.set(id2, { resolve, reject, timer, method });
      try {
        transport.send(encodeFrame({ jsonrpc: "2.0", id: id2, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id2);
        reject(toRacpError(error, "HOST_DISCONNECTED"));
      }
    });
  }
  /** Let go of the current transport together with everything that watches it. */
  detach() {
    const transport = this.transport;
    this.transport = null;
    this.keepalive?.stop();
    this.keepalive = null;
    return transport;
  }
  assertCurrent(generation) {
    if (this.closedByUser || generation !== this.generation) throw new RacpError("HOST_DISCONNECTED", "connection attempt canceled");
  }
  async open(generation) {
    const transport = await this.options.transport();
    if (this.closedByUser || generation !== this.generation) {
      transport.close(1e3, "connection attempt canceled");
      throw new RacpError("HOST_DISCONNECTED", "connection attempt canceled");
    }
    this.transport = transport;
    transport.onMessage((frame) => this.handleFrame(transport, frame));
    transport.onError((error) => this.options.log?.("warn", "racp transport error", { error: String(error) }));
    transport.onClose((info) => this.handleClose(transport, info));
    const params = {
      protocolVersion: RACP_PROTOCOL_VERSION,
      client: this.options.client,
      bindings: ["RACP-WS"],
      capabilities: { eventReplay: true, approvals: true, inputRequests: true, turnQueue: true, hostEvents: true, history: true, terminal: true }
    };
    try {
      const result = await this.send(transport, "connection/initialize", params);
      this.assertCurrent(generation);
      if (transport !== this.transport) throw new RacpError("HOST_DISCONNECTED", "transport closed during initialization");
      transport.send(encodeFrame({ jsonrpc: "2.0", method: RACP_INITIALIZED_NOTIFICATION, params: {} }));
      this.initializeResult = result;
      this.keepalive = createKeepalive({
        // The answer needs no waiter: any frame counts, even an error.
        ping: () => {
          try {
            transport.send(encodeFrame({ jsonrpc: "2.0", id: "keepalive", method: "connection/ping", params: {} }));
          } catch {
          }
        },
        onDead: () => {
          this.options.log?.("warn", "racp connection stopped answering");
          this.handleClose(transport, { code: 1006, reason: "connection stopped answering" });
          transport.close(1e3, "connection stopped answering");
        }
      });
      return result;
    } catch (error) {
      if (this.transport === transport) this.detach();
      transport.close(1e3, "initialization failed");
      throw error;
    }
  }
  handleFrame(transport, frame) {
    if (transport !== this.transport) return;
    this.keepalive?.received();
    const message = parseFrame(frame);
    if (!message) return;
    if (isResponse(message)) {
      const pending = this.pending.get(String(message.id));
      if (!pending) return;
      this.pending.delete(String(message.id));
      clearTimeout(pending.timer);
      if (message.error) pending.reject(errorFromObject(message.error));
      else pending.resolve(message.result);
      return;
    }
    if (isRequest(message)) {
      void this.answerServerRequest(transport, message.id, message.method, message.params);
      return;
    }
    if (!isNotification(message)) return;
    if (message.method === RACP_EVENT_NOTIFICATION) {
      const envelope = message.params;
      this.track(envelope);
      this.options.onEvent?.(envelope);
    } else if (message.method === RACP_SUBSCRIPTION_CLOSED_NOTIFICATION) {
      this.options.onSubscriptionClosed?.(message.params);
    }
  }
  track(envelope) {
    if (!isDurableEventKind(envelope.kind) || typeof envelope.sequence !== "number") return;
    const cursor = { epoch: envelope.epoch, sequence: envelope.sequence };
    if (envelope.scope === "host") this.hostCursor = cursor;
    else if (envelope.sessionId) this.cursors.set(envelope.sessionId, cursor);
  }
  async answerServerRequest(transport, id2, method, params) {
    const handler = this.options.onServerRequest;
    let response;
    if (!handler) {
      response = encodeFrame({
        jsonrpc: "2.0",
        id: id2,
        error: { code: -32601, message: "server requests are not handled", data: { code: "METHOD_NOT_FOUND", message: "unhandled", retriable: false, traceId: "" } }
      });
    } else {
      try {
        response = encodeFrame({ jsonrpc: "2.0", id: id2, result: await handler(method, params) });
      } catch (error) {
        const typed2 = toRacpError(error, "TOOL_FAILED");
        response = encodeFrame({ jsonrpc: "2.0", id: id2, error: { code: -32e3, message: typed2.message, data: typed2.toRemoteError("") } });
      }
    }
    if (transport === this.transport) transport.send(response);
  }
  handleClose(transport, info) {
    if (transport !== this.transport) return;
    this.detach();
    this.rejectPending(new RacpError("HOST_DISCONNECTED", `connection closed (${info.code} ${info.reason})`, { retriable: true }));
    if (this.closedByUser) {
      this.setState("disconnected");
      return;
    }
    const policy = this.options.reconnect;
    if (!policy?.enabled || this.stateValue === "connecting") {
      this.setState("disconnected", new RacpError("HOST_DISCONNECTED", `connection closed (${info.code} ${info.reason})`, { retriable: true }));
      return;
    }
    this.setState("reconnecting");
    if (!this.reconnecting) this.startReconnecting();
  }
  startReconnecting(immediate = false) {
    const operation2 = this.reconnectLoop(this.generation, immediate).finally(() => {
      if (this.reconnecting === operation2) this.reconnecting = null;
    });
    this.reconnecting = operation2;
  }
  async reconnectLoop(generation, immediate = false) {
    const policy = this.options.reconnect ?? { enabled: false, maxAttempts: 1 };
    const sleep = this.options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    while (!this.closedByUser && generation === this.generation) {
      this.reconnectAttempt += 1;
      if (policy.maxAttempts !== void 0 && this.reconnectAttempt > policy.maxAttempts) {
        this.setState("error", new RacpError("HOST_DISCONNECTED", "reconnect attempts exhausted", { retriable: true }));
        return;
      }
      const ceiling = Math.min((policy.baseDelayMs ?? 500) * 2 ** (this.reconnectAttempt - 1), policy.maxDelayMs ?? 15e3);
      if (!immediate || this.reconnectAttempt > 1) {
        const skipped = new Promise((resolve) => {
          this.skipBackoff = resolve;
        });
        await Promise.race([sleep(ceiling / 2 + ceiling / 2 * Math.random()), skipped]);
        if (generation === this.generation) this.skipBackoff = null;
      }
      if (this.closedByUser || generation !== this.generation) return;
      try {
        await this.open(generation);
        this.assertCurrent(generation);
        this.setState("connected");
        await this.options.onReconnected?.(this);
        this.assertCurrent(generation);
        if (!this.transport) throw new RacpError("HOST_DISCONNECTED", "transport closed during recovery");
        this.reconnectAttempt = 0;
        return;
      } catch (error) {
        if (this.closedByUser || generation !== this.generation) return;
        this.options.log?.("warn", "racp reconnect failed", { attempt: this.reconnectAttempt, error: String(error) });
        const transport = this.detach();
        this.rejectPending(new RacpError("HOST_DISCONNECTED", "reconnect failed", { retriable: true }));
        transport?.close(1e3, "reconnect failed");
        const failure = toRacpError(error, "HOST_DISCONNECTED");
        if (!failure.retriable) {
          this.setState("error", failure);
          return;
        }
        this.setState("reconnecting");
      }
    }
  }
  rejectPending(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
  setState(state, error) {
    this.stateValue = state;
    this.lastError = error;
    try {
      this.options.onStateChange?.(state, error);
    } catch {
    }
  }
};
function toRacpError(error, fallbackCode) {
  if (error instanceof RacpError) return error;
  const fields2 = error && typeof error === "object" ? error : void 0;
  const code = fields2?.errorCode ?? fallbackCode;
  const retriable = fields2?.retriable ?? !["HOST_AUTH_FAILED", "REMOTE_AUTH_FAILED", "HOST_VERSION_MISMATCH", "TOKEN_INVALID", "TOKEN_EXPIRED", "TOKEN_REVOKED"].includes(code);
  return new RacpError(code, error instanceof Error ? error.message : String(error), { retriable });
}

// ../PI-Desktop/packages/racp-client/src/subscriptions.ts
function createRacpSubscriptions(options) {
  const { client: client2, alive, handle, recover, log } = options;
  const streams = /* @__PURE__ */ new Map();
  const key = (id2) => id2 === void 0 ? "host" : `session:${id2}`;
  const current = (stream) => alive() && streams.get(key(stream.sessionId)) === stream;
  const release = async (subscriptionId) => {
    try {
      await client2.request("events/unsubscribe", { subscriptionId });
    } catch (error) {
      log("remote unsubscribe failed", error);
    }
  };
  const ack = (stream) => {
    if (!current(stream) || !stream.subscriptionId || stream.ack === void 0 || stream.acknowledging) return;
    const id2 = stream.subscriptionId;
    stream.acknowledging = Promise.resolve().then(async () => {
      while (current(stream) && stream.subscriptionId === id2 && stream.ack !== void 0) {
        const sequence = stream.ack;
        stream.ack = void 0;
        await client2.request("events/ack", { subscriptionId: id2, sequence });
      }
    }).catch((error) => {
      if (current(stream)) {
        log("remote event acknowledgement failed", error);
        recover(stream.sessionId);
      }
    }).finally(() => {
      stream.acknowledging = void 0;
    });
  };
  return {
    streams,
    get(sessionId) {
      return streams.get(key(sessionId));
    },
    async remove(sessionId) {
      const stream = streams.get(key(sessionId));
      streams.delete(key(sessionId));
      if (stream?.subscriptionId) await release(stream.subscriptionId);
    },
    async subscribe(sessionId, cursor) {
      const stream = { ...sessionId !== void 0 ? { sessionId } : {}, ...cursor ? { cursor } : {}, paused: false, seen: /* @__PURE__ */ new Set() };
      streams.set(key(sessionId), stream);
      const result = await client2.request("events/subscribe", {
        scope: sessionId === void 0 ? "host" : "session",
        ...sessionId !== void 0 ? { sessionId } : {},
        ...cursor ? { after: cursor } : {}
      }).catch((error) => {
        stream.paused = true;
        throw error;
      });
      if (!result?.subscriptionId || !result.starting || typeof result.starting.sequence !== "number") {
        stream.paused = true;
        throw new Error("remote events/subscribe returned no subscription cursor");
      }
      if (!current(stream)) {
        await release(result.subscriptionId);
        return false;
      }
      stream.subscriptionId = result.subscriptionId;
      stream.cursor ??= { epoch: result.starting.epoch, sequence: Math.max(0, result.starting.sequence - 1) };
      ack(stream);
      return result.replayComplete !== false && !stream.paused;
    },
    handle(envelope) {
      if (envelope.scope === "session" && !envelope.sessionId) return;
      const stream = streams.get(key(envelope.scope === "host" ? void 0 : envelope.sessionId));
      if (!stream || !current(stream) || stream.paused) return;
      if (envelope.kind === "resync.required" || stream.cursor && stream.cursor.epoch !== envelope.epoch) {
        stream.paused = true;
        recover(stream.sessionId);
        return;
      }
      const durable = isDurableEventKind(envelope.kind) && typeof envelope.sequence === "number";
      if (durable) {
        stream.ack = Math.max(stream.ack ?? 0, envelope.sequence);
        ack(stream);
        if (stream.cursor && envelope.sequence <= stream.cursor.sequence) return;
        stream.cursor = { epoch: envelope.epoch, sequence: envelope.sequence };
      } else {
        if (stream.seen.has(envelope.eventId)) return;
        stream.seen.add(envelope.eventId);
        if (stream.seen.size > 512) stream.seen.delete(stream.seen.values().next().value);
      }
      handle(envelope);
    },
    closed(subscriptionId) {
      for (const stream of streams.values()) {
        if (stream.subscriptionId !== subscriptionId) continue;
        stream.subscriptionId = void 0;
        stream.paused = true;
        recover(stream.sessionId);
        return;
      }
    },
    pause() {
      for (const stream of streams.values()) stream.paused = true;
    },
    async clear(disconnected = false) {
      const ids = [...streams.values()].flatMap((s) => s.subscriptionId ? [s.subscriptionId] : []);
      streams.clear();
      if (!disconnected) await Promise.all(ids.map(release));
    }
  };
}

// ../PI-Desktop/packages/racp-client/src/feed.ts
function createRacpFeed(options) {
  const { client: client2 } = options;
  const watched = /* @__PURE__ */ new Set();
  let queue = Promise.resolve();
  let disposed = false;
  const report = (error, sessionId) => {
    if (!disposed) options.onError?.(error, sessionId);
  };
  const enqueue = (work) => {
    const result = queue.then(() => disposed ? void 0 : work());
    queue = result.catch(() => void 0);
    return result;
  };
  const recover = (sessionId) => {
    void enqueue(() => open(sessionId)).catch((error) => report(error, sessionId));
  };
  const subscriptions = createRacpSubscriptions({
    client: client2,
    alive: () => !disposed,
    handle: options.onEvent,
    recover,
    log: (_message, error) => report(error)
  });
  async function open(sessionId, cursor) {
    if (!watched.has(sessionId)) return;
    await subscriptions.remove(sessionId);
    if (cursor && await subscriptions.subscribe(sessionId, cursor)) return;
    if (sessionId === void 0) {
      if (cursor) await subscriptions.remove();
      await subscriptions.subscribe();
      options.onHostResync?.();
      return;
    }
    for (let attempt = 0; attempt < 2 && watched.has(sessionId); attempt += 1) {
      await subscriptions.remove(sessionId);
      const { snapshot } = await client2.request("session/attach", { sessionId, includeSnapshot: true });
      if (!snapshot) throw new Error("session/attach returned no snapshot");
      options.onSnapshot(snapshot);
      if (await subscriptions.subscribe(sessionId, snapshot.cursor)) return;
    }
    if (watched.has(sessionId)) throw new Error(`event stream for ${sessionId} could not be recovered`);
  }
  return {
    /** Follow a session, resuming from a saved cursor when the Host still can. */
    watch(sessionId, cursor) {
      watched.add(sessionId);
      return enqueue(() => open(sessionId, cursor));
    },
    unwatch(sessionId) {
      watched.delete(sessionId);
      return enqueue(() => subscriptions.remove(sessionId));
    },
    watchHost(cursor) {
      watched.add(void 0);
      return enqueue(() => open(void 0, cursor));
    },
    /** Positions to persist, so a later launch resumes instead of refetching. */
    cursors() {
      const host = subscriptions.get()?.cursor;
      const sessions = [...subscriptions.streams.values()].flatMap(({ sessionId, cursor }) => sessionId !== void 0 && cursor ? [[sessionId, cursor]] : []);
      return { ...host ? { host } : {}, sessions: Object.fromEntries(sessions) };
    },
    /** `RacpClient` `onEvent`. */
    handle: (envelope) => subscriptions.handle(envelope),
    /** `RacpClient` `onSubscriptionClosed`. */
    closed: (notice) => subscriptions.closed(notice.subscriptionId),
    /** `RacpClient` `onReconnected`: continue every stream where it stopped. */
    reconnected() {
      return enqueue(async () => {
        const saved = new Map([...watched].map((id2) => [id2, subscriptions.get(id2)?.cursor]));
        await subscriptions.clear(true);
        for (const [id2, cursor] of saved) {
          try {
            await open(id2, cursor);
          } catch (error) {
            if (id2 === void 0 || !isRacpError(error) || error.retriable) throw error;
            report(error, id2);
          }
        }
      });
    },
    async dispose() {
      disposed = true;
      watched.clear();
      await subscriptions.clear(true);
    }
  };
}

// ../PI-Desktop/packages/racp-client/src/noise.ts
import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes } from "@noble/hashes/utils.js";
var PROTOCOL_NAME = "Noise_NK_25519_ChaChaPoly_SHA256";
var KEY_BYTES = 32;
var TAG_BYTES = 16;
var MAX_MESSAGE_BYTES = 65535;
var EMPTY = new Uint8Array(0);
var generateNoiseKeyPair = () => x25519.keygen();
var noisePublicKey = (secretKey) => x25519.getPublicKey(secretKey);
var CipherState = class {
  constructor(key) {
    this.key = key;
  }
  key;
  counter = 0n;
  nonce() {
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, this.counter, true);
    this.counter += 1n;
    return nonce;
  }
  encrypt(plaintext, ad = EMPTY) {
    return chacha20poly1305(this.key, this.nonce(), ad).encrypt(plaintext);
  }
  /** Throws on a forged, reordered or repeated message: its counter no longer fits. */
  decrypt(ciphertext, ad = EMPTY) {
    return chacha20poly1305(this.key, this.nonce(), ad).decrypt(ciphertext);
  }
};
var sha256Hex = (bytes) => bytesToHex(sha256(bytes));
var split2 = (bytes) => [bytes.slice(0, 32), bytes.slice(32, 64)];
var SymmetricState = class {
  hash;
  chainingKey;
  cipher = null;
  constructor(prologue) {
    this.hash = new TextEncoder().encode(PROTOCOL_NAME);
    this.chainingKey = this.hash;
    this.mixHash(prologue);
  }
  mixHash(data) {
    this.hash = sha256(concatBytes(this.hash, data));
  }
  mixKey(input) {
    const [chainingKey, key] = split2(hkdf(sha256, input, this.chainingKey, EMPTY, 64));
    this.chainingKey = chainingKey;
    this.cipher = new CipherState(key);
  }
  encryptAndHash(plaintext) {
    const ciphertext = this.cipher ? this.cipher.encrypt(plaintext, this.hash) : plaintext;
    this.mixHash(ciphertext);
    return ciphertext;
  }
  decryptAndHash(ciphertext) {
    const plaintext = this.cipher ? this.cipher.decrypt(ciphertext, this.hash) : ciphertext;
    this.mixHash(ciphertext);
    return plaintext;
  }
  split() {
    const [first, second] = split2(hkdf(sha256, EMPTY, this.chainingKey, EMPTY, 64));
    return [new CipherState(first), new CipherState(second)];
  }
};
var NoiseChannel = class {
  constructor(sending, receiving, handshakeHash) {
    this.sending = sending;
    this.receiving = receiving;
    this.handshakeHash = handshakeHash;
  }
  sending;
  receiving;
  handshakeHash;
  parts = [];
  received = 0;
  encryptMessage(plaintext) {
    return this.sending.encrypt(plaintext);
  }
  decryptMessage(ciphertext) {
    return this.receiving.decrypt(ciphertext);
  }
  /** Encrypt one text frame. The first plaintext byte marks the last record. */
  seal(frame) {
    const bytes = new TextEncoder().encode(frame);
    const room = MAX_MESSAGE_BYTES - TAG_BYTES - 1;
    const records = [];
    for (let offset = 0; offset === 0 || offset < bytes.length; offset += room) {
      const last = offset + room >= bytes.length;
      records.push(this.encryptMessage(concatBytes(Uint8Array.of(last ? 1 : 0), bytes.subarray(offset, offset + room))));
    }
    return records;
  }
  /** Feed one record; returns the frame it completes. Throws when it is not authentic or too large. */
  open(record5, maxFrameBytes) {
    const plaintext = this.decryptMessage(record5);
    this.received += plaintext.length - 1;
    if (plaintext.length === 0 || this.received > maxFrameBytes) throw new Error("invalid Noise record");
    this.parts.push(plaintext.subarray(1));
    if (plaintext[0] !== 1) return null;
    const frame = concatBytes(...this.parts);
    this.parts.length = 0;
    this.received = 0;
    return new TextDecoder("utf-8", { fatal: true }).decode(frame);
  }
};
var NoiseInitiator = class {
  constructor(remoteStatic, options) {
    this.remoteStatic = remoteStatic;
    this.state = new SymmetricState(options.prologue);
    this.state.mixHash(remoteStatic);
    this.ephemeral = options.ephemeral ?? generateNoiseKeyPair();
  }
  remoteStatic;
  state;
  ephemeral;
  /** Leave the payload empty in production: the first message can be replayed. */
  start(payload = EMPTY) {
    this.state.mixHash(this.ephemeral.publicKey);
    this.state.mixKey(x25519.getSharedSecret(this.ephemeral.secretKey, this.remoteStatic));
    return concatBytes(this.ephemeral.publicKey, this.state.encryptAndHash(payload));
  }
  /** Throws unless the Host holds the expected static key. */
  finish(message) {
    const remote = message.slice(0, KEY_BYTES);
    this.state.mixHash(remote);
    this.state.mixKey(x25519.getSharedSecret(this.ephemeral.secretKey, remote));
    const payload = this.state.decryptAndHash(message.slice(KEY_BYTES));
    const [sending, receiving] = this.state.split();
    return { channel: new NoiseChannel(sending, receiving, this.state.hash), payload };
  }
};
function respondNoise(message, local, options) {
  const state = new SymmetricState(options.prologue);
  state.mixHash(local.publicKey);
  const remote = message.slice(0, KEY_BYTES);
  state.mixHash(remote);
  state.mixKey(x25519.getSharedSecret(local.secretKey, remote));
  const payload = state.decryptAndHash(message.slice(KEY_BYTES));
  const ephemeral = options.ephemeral ?? generateNoiseKeyPair();
  state.mixHash(ephemeral.publicKey);
  state.mixKey(x25519.getSharedSecret(ephemeral.secretKey, remote));
  const reply = concatBytes(ephemeral.publicKey, state.encryptAndHash(options.payload ?? EMPTY));
  const [receiving, sending] = state.split();
  return { reply, channel: new NoiseChannel(sending, receiving, state.hash), payload };
}
function noisePrologue(subprotocol, hostId) {
  return new TextEncoder().encode(`${subprotocol}\0${hostId}`);
}

// ../PI-Desktop/packages/racp-client/src/native.ts
var PAIRING_PREFIX = "aiuo://pair#";
function formatPairingUri(pairing) {
  return PAIRING_PREFIX + base64urlnopad.encode(new TextEncoder().encode(JSON.stringify({ v: 1, ...pairing })));
}
function parsePairingUri(uri) {
  if (!uri.startsWith(PAIRING_PREFIX)) return null;
  try {
    const value = JSON.parse(new TextDecoder().decode(base64urlnopad.decode(uri.slice(PAIRING_PREFIX.length))));
    const { endpoints, hostId, hostPublicKey, pairingToken, expiresAt } = value;
    if (value.v !== 1 || !Array.isArray(endpoints) || endpoints.length === 0 || !endpoints.every((url) => typeof url === "string" && /^wss?:\/\//.test(url)) || typeof hostId !== "string" || typeof hostPublicKey !== "string" || base64urlnopad.decode(hostPublicKey).length !== 32 || typeof pairingToken !== "string" || typeof expiresAt !== "string") return null;
    return { endpoints, hostId, hostPublicKey, pairingToken, expiresAt };
  } catch {
    return null;
  }
}
var toBytes = (data) => data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
function noiseTransport(options) {
  return () => new Promise((resolve, reject) => {
    const socket = new (options.WebSocket ?? WebSocket)(options.url, [RACP_NOISE_SUBPROTOCOL]);
    socket.binaryType = "arraybuffer";
    const initiator = new NoiseInitiator(base64urlnopad.decode(options.hostPublicKey), {
      prologue: noisePrologue(RACP_NOISE_SUBPROTOCOL, options.hostId)
    });
    let channel = null;
    let onFrame = null;
    let onClose = null;
    const fail = (error) => {
      clearTimeout(timer);
      reject(error);
      socket.close();
    };
    const unreachable = () => fail(new RacpError("REMOTE_CONNECTION_FAILED", "the connection could not be opened", { retriable: true }));
    const timer = setTimeout(unreachable, options.connectTimeoutMs ?? 1e4);
    const send = (frame) => {
      for (const record5 of channel.seal(frame)) socket.send(record5);
    };
    socket.onopen = () => socket.send(initiator.start());
    socket.onerror = () => {
      if (!onFrame) unreachable();
    };
    socket.onclose = ({ code, reason }) => {
      if (onFrame) return onClose?.({ code, reason });
      if (code === 1008) return fail(new RacpError("REMOTE_AUTH_FAILED", "the Host refused this device", { retriable: false }));
      unreachable();
    };
    socket.onmessage = (event) => {
      const record5 = toBytes(event.data);
      if (!record5) return socket.close(1003, "binary records only");
      if (!channel) {
        try {
          ({ channel } = initiator.finish(record5));
        } catch {
          return fail(new RacpError("HOST_AUTH_FAILED", "the Host identity changed; pair again", { retriable: false }));
        }
        return send(JSON.stringify({ token: options.token }));
      }
      let frame;
      try {
        frame = channel.open(record5, RACP_DEFAULT_LIMITS.maxFrameBytes * 2);
      } catch {
        return socket.close(1002, "invalid record");
      }
      if (frame === null) return;
      if (onFrame) return onFrame(frame);
      clearTimeout(timer);
      onFrame = () => void 0;
      resolve({
        send,
        close: (code, reason) => socket.close(code, reason),
        onMessage: (handler) => {
          onFrame = handler;
        },
        onClose: (handler) => {
          onClose = handler;
        },
        onError: () => void 0
      });
    };
  });
}
async function pairNativeDevice(pairing, options) {
  let failure = new RacpError("REMOTE_CONNECTION_FAILED", "no endpoint answered");
  for (const url of pairing.endpoints) {
    const { hostId, hostPublicKey } = pairing;
    const client2 = new RacpClient({
      transport: noiseTransport({ url, hostId, hostPublicKey, token: pairing.pairingToken, ...options.WebSocket ? { WebSocket: options.WebSocket } : {} }),
      client: options.client
    });
    try {
      await client2.connect();
      const { deviceId, deviceToken } = await client2.call("connection/pair", { deviceLabel: options.label });
      return { url, hostId, hostPublicKey, deviceId, deviceToken };
    } catch (error) {
      failure = error;
      if (!(error instanceof RacpError) || !error.retriable) throw error;
    } finally {
      await client2.close();
    }
  }
  throw failure;
}

// ../PI-Desktop/packages/racp-client/src/websocket.ts
function webSocketTransport(options) {
  return () => new Promise((resolve, reject) => {
    const socket = new (options.WebSocket ?? WebSocket)(options.url, [RACP_WS_SUBPROTOCOL]);
    const fail = () => {
      clearTimeout(timer);
      reject(new RacpError("REMOTE_CONNECTION_FAILED", "the WebSocket could not be opened", { retriable: true }));
      socket.close();
    };
    const timer = setTimeout(fail, options.connectTimeoutMs ?? 1e4);
    socket.onerror = fail;
    socket.onclose = fail;
    socket.onopen = () => {
      clearTimeout(timer);
      resolve({
        send: (frame) => socket.send(frame),
        close: (code, reason) => socket.close(code, reason),
        onMessage: (handler) => {
          socket.onmessage = (event) => {
            if (typeof event.data === "string") handler(event.data);
          };
        },
        onClose: (handler) => {
          socket.onclose = (event) => handler({ code: event.code, reason: event.reason });
        },
        onError: (handler) => {
          socket.onerror = () => handler(new Error("WebSocket error"));
        }
      });
    };
  });
}

// ../PI-Desktop/packages/shared/src/lan-webui.ts
var LAN_TEMPORARY_PROJECT = "__temporary__";
var LAN_ATTACHMENT_LIMITS = { count: 5, fileBytes: 10 * 1024 * 1024, totalBytes: 20 * 1024 * 1024 };
function deviceAccessLevel(roles) {
  if (roles.includes("owner")) return "full";
  if (roles.includes("controller")) return roles.includes("approver") ? "approve" : "operate";
  return "view";
}
var mayApprove = (roles) => roles.includes("owner") || roles.includes("approver");
export {
  LAN_TEMPORARY_PROJECT,
  NoiseChannel,
  NoiseInitiator,
  RACP_CHUNK_BYTES,
  RacpClient,
  RacpError,
  base64urlnopad,
  createRacpFeed,
  createRacpSubscriptions,
  deviceAccessLevel,
  formatPairingUri,
  generateNoiseKeyPair,
  isRacpError,
  mayApprove,
  noisePrologue,
  noisePublicKey,
  noiseTransport,
  pairNativeDevice,
  parsePairingUri,
  respondNoise,
  rolesAllowOperation,
  sha256Hex,
  webSocketTransport
};
