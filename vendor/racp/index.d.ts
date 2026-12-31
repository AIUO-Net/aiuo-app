import Type from 'typebox';

declare const base64urlnopad: {
    encode(bytes: Uint8Array): string;
    decode(text: string): Uint8Array;
};

type Static$3<T extends Type.TSchema> = Type.Static<T>;
/** Raw bytes in one attachment or blob chunk; base64 of it fits a frame. */
declare const RACP_CHUNK_BYTES: number;
declare const RACP_ROLES: readonly ["viewer", "controller", "approver", "owner"];
type RacpRole = (typeof RACP_ROLES)[number];
declare const RACP_PERMISSION_MODES: readonly ["ask", "accept-edits", "auto"];
type RacpPermissionMode = (typeof RACP_PERMISSION_MODES)[number];
declare const RacpCursorSchema: Type.TObject<{
    epoch: Type.TString;
    sequence: Type.TInteger;
}>;
type RacpCursor = Static$3<typeof RacpCursorSchema>;

declare const RACP_ERROR_CODES: {
    readonly UNAUTHORIZED: {
        readonly retriable: false;
    };
    readonly PAIRING_FAILED: {
        readonly retriable: false;
    };
    readonly PAIRING_TOKEN_EXPIRED: {
        readonly retriable: false;
    };
    readonly CAPABILITY_UNAVAILABLE: {
        readonly retriable: false;
    };
    readonly REMOTE_PATH_NOT_FOUND: {
        readonly retriable: false;
    };
    readonly REMOTE_PATH_FORBIDDEN: {
        readonly retriable: false;
    };
    readonly FORBIDDEN: {
        readonly retriable: false;
    };
    readonly PROTOCOL_MISMATCH: {
        readonly retriable: false;
    };
    readonly METHOD_NOT_FOUND: {
        readonly retriable: false;
    };
    readonly INVALID_ARGUMENT: {
        readonly retriable: false;
    };
    readonly NOT_FOUND: {
        readonly retriable: false;
    };
    readonly AGENT_UNAVAILABLE: {
        readonly retriable: true;
    };
    readonly AGENT_BUSY: {
        readonly retriable: false;
    };
    readonly CONFLICT: {
        readonly retriable: true;
    };
    readonly IDEMPOTENCY_CONFLICT: {
        readonly retriable: false;
    };
    readonly CURSOR_EXPIRED: {
        readonly retriable: false;
    };
    readonly CLIENT_TOO_SLOW: {
        readonly retriable: true;
    };
    readonly APPROVAL_EXPIRED: {
        readonly retriable: false;
    };
    readonly APPROVAL_STALE: {
        readonly retriable: false;
    };
    readonly PAYLOAD_TOO_LARGE: {
        readonly retriable: false;
    };
    readonly RATE_LIMITED: {
        readonly retriable: true;
    };
    readonly TOOL_FAILED: {
        readonly retriable: false;
    };
    readonly INTERNAL: {
        readonly retriable: "maybe";
    };
};
type RacpErrorCode = keyof typeof RACP_ERROR_CODES;

/** Shared public types grouped by the owning application domain. */
declare const BUILTIN_MODE_IDS: readonly ["agent", "ptc", "plan", "goal"];
type BuiltinMode = (typeof BUILTIN_MODE_IDS)[number];
/**
 * A session operating mode id: a builtin, or a user mode definition id
 * (ADR mode-definitions). Custom ids match `MODE_ID_RE`.
 */
type Mode$1 = BuiltinMode | (string & {});

/** Permission mode (D115): how high-risk tool calls are approved.
 * `inherit` (sessions only) falls back to the global default. */
declare const PERMISSION_MODES: readonly ["inherit", "ask", "accept-edits", "auto"];
type PermissionMode = (typeof PERMISSION_MODES)[number];
/** Global default: `inherit` is not meaningful at the settings level. */
type GlobalPermissionMode = Exclude<PermissionMode, "inherit">;

/** Shared public types grouped by the owning application domain. */

/** Approval-proposal discriminator (D198). Plan and Goal share one host
 * approval pipeline; `kind` selects prompts, artifact directory and copy. */
type ProposalKind = "plan" | "goal";
type PlanApprovalAction = "approve" | "reject";
type PlanApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "interrupted";
/** Compatibility name for the proposal-shaped approval wire record. */
type PlanProposalStatus = PlanApprovalStatus;
type PlanArtifact = {
    /** Workspace-relative path of the host-created plan artifact. */
    relativePath: string;
    sha256: string;
    sizeBytes: number;
};
type PlanExecutionState = "queued" | "running" | "completed" | "interrupted";
type PlanProposal = {
    /** Durable approval/proposal identity. */
    id: string;
    sessionId: string;
    /** Durable host turn ID owning the SubmitPlan/SubmitGoal call. */
    turnId: string;
    /** Exact SubmitPlan/SubmitGoal tool-call ID used to create this approval. */
    toolCallId: string;
    /** Which contract this approval carries; legacy rows read back as `plan`. */
    kind: ProposalKind;
    title: string;
    /** Exact Markdown snapshot submitted for approval. */
    markdown: string;
    question: string;
    artifact?: PlanArtifact;
    /** Host schema/version for this proposal snapshot. */
    version: number;
    status: PlanProposalStatus;
    createdAt: string;
    updatedAt: string;
    expiresAt?: string;
    resolvedAt?: string;
    action?: PlanApprovalAction;
    targetPermissionMode?: GlobalPermissionMode;
    errorCode?: string;
    executionId?: string;
    executionState?: PlanExecutionState;
    /** Persisted snapshot alias retained by the host for compatibility. */
    plan: string;
};
/** Current host state for one immutable plan/goal submission in a history page. */
type PlanHistoryEntry = {
    proposal: PlanProposal;
    superseded: boolean;
};

declare const CATEGORIES: readonly ["skills", "mcp", "plugins"];
declare const MODES: readonly ["follow", "auto", "all", "off"];
type Category = (typeof CATEGORIES)[number];
type Mode = (typeof MODES)[number];
type SubagentExtensionLoading = Partial<Record<Category, {
    mode: Mode;
    /** Fixed selection, including an explicit empty selection. */
    include?: string[];
    /** Dynamic selection: all eligible IDs except these. Mutually exclusive with include. */
    exclude?: string[];
}>>;

/**
 * Subagent definitions: the Markdown documents that describe a delegate the
 * main agent can spawn through the `Task` tool.
 *
 * The format deliberately mirrors `.pi/prompts/*.md` (D123): YAML-ish
 * frontmatter followed by a Markdown body that becomes the delegate's system
 * prompt. Discovery and provider resolution live in `agent-runtime`
 * (`subagent-definitions.ts`); this module owns only the shape, the parser and
 * the safety defaults so the renderer, main and the sidecar agree on what a
 * definition means.
 *
 * Two defaults matter for safety:
 * - a delegate that does not declare `tools` is read-only, and
 * - a delegate never inherits mutation rights unless it opts in with
 *   `tools: inherit` (nested Task / mode-switch tools stay denied).
 */

/**
 * Where a definition came from. User-owned global documents shadow builtins by
 * name; project workspaces do not provide subagent definitions (D202).
 */
type SubagentSource = "builtin" | "user";
/** Provider/model pin declared by a definition (resolved in Electron main). */
type SubagentModelPin = {
    thinkingLevel?: SubagentThinkingLevel;
    providerId: string;
    modelId: string;
};
/** Host-issued metadata only; private documents are never part of a role prompt. */
type SubagentPrivateSkill = {
    id: string;
    name: string;
    description?: string;
};
type SubagentDefinition = {
    /** Assigned by the mode catalog, never parsed from an agent document. */
    modeOwner?: string;
    /** Catalog identity checked by main immediately before a bundled Task starts. */
    catalogMode?: string;
    /** Delegate id used as the `Task` argument, e.g. "code-reviewer". */
    name: string;
    /** One line telling the parent model when to delegate to this agent. */
    description: string;
    /** Tools the delegate may call; read-only by default. */
    tools: string[];
    /**
     * When true, the delegate also receives the parent session's live tool
     * catalog minus {@link SUBAGENT_INHERIT_DENY_TOOLS}. Set by `tools: inherit`
     * (alone or alongside assignable extras). The session runtime resolves the
     * inherited set at spawn time from `toolCatalog`, including deferred plugin
     * and MCP tools the parent is allowed to call.
     */
    inheritTools?: boolean;
    /** Optional user-owned overrides for loading extension categories. */
    extensionLoading?: SubagentExtensionLoading;
    /** Supplied by the user registry, never by Markdown or mode bundles. */
    privateSkills?: SubagentPrivateSkill[];
    /** Provider/model this definition pins, when it pins one. */
    model?: SubagentModelPin;
    /** Ordered, definition-scoped alternatives after a provider failure. */
    fallbackModels?: SubagentModelPin[];
    /**
     * Reasoning level for the delegate, clamped against the model in main.
     * omit leaves the provider's own default untouched.
     */
    thinkingLevel?: SubagentThinkingLevel;
    /**
     * Permission scope for the delegate's tool calls (ADR 0089). `inherit`
     * follows the session's effective mode; the other values override it for the
     * delegate's calls only, with host-core's external-path gate still in force
     * (a delegate never unlocks paths outside the workspace and scratch roots).
     */
    permission?: SubagentPermission;
    /**
     * Output-token cap for one delegate response. Omitted follows the model's
     * own published limit, which is what every definition did before this field
     * existed (D383). A delegate is a bounded worker, so the cap is per response
     * rather than per run.
     */
    maxTokens?: number;
    /** Idle watchdog in seconds; parser materializes the default for documents. */
    idleTimeoutSeconds?: number;
    /** Total runtime watchdog in seconds; parser materializes the default. */
    maxDurationSeconds?: number;
    /** Markdown body used as the delegate's system prompt. */
    prompt: string;
    source: SubagentSource;
    /** Absolute path of a user-owned global document. */
    filePath?: string;
};
/**
 * Permission scope a delegate's tool calls resolve under, when its definition
 * overrides the session mode. Mirrors the session permission modes; `inherit`
 * is the default and means "use the session's effective mode as today".
 */
declare const SUBAGENT_PERMISSIONS: readonly ["inherit", "ask", "accept-edits", "auto"];
type SubagentPermission = (typeof SUBAGENT_PERMISSIONS)[number];

/**
 * Wire types for staged mode runs (ADR mode-definitions). host-core owns the
 * run state machine; every other layer only reads these shapes or calls the
 * `modes.*` Host RPCs with them.
 */

type ModeRunState = "running" | "waiting" | "paused" | "budget_exhausted" | "finished" | "stopped";
/** Why a `waiting` run waits. */
type ModeRunWaitReason = "approval" | "retries" | "turn_end" | "error" | "blocked";
/** Builtin Goal keeps the session permission; other `host` turns run at most
 * `accept-edits`. User and approval turns keep the session permission. */
type ModeTurnOrigin = "user" | "approval" | "host";
/** Model-submitted evidence, not an independent verification of its truth. */
type ModeCompletionReport = {
    status: "completed" | "blocked";
    outcomes: Array<{
        criterion: string;
        outcome: "met" | "unmet" | "unverified";
        evidence: string;
    }>;
    remainingWork: string[];
    blockerReason?: string;
};
type ModeRun = {
    id: string;
    sessionId: string;
    modeId: string;
    snapshotHash: string;
    /** The user message that started the run (`{{run.input}}`). */
    input: string;
    stageId: string;
    state: ModeRunState;
    waitReason?: ModeRunWaitReason;
    /** Last gate or turn failure shown to the user. */
    lastError?: string;
    /** Last submitted stage report; exit gates still decide successful completion. */
    completionReport?: ModeCompletionReport;
    revision: number;
    activeTurnId?: string;
    activeOrigin?: ModeTurnOrigin;
    roundsCompleted: number;
    tokensUsed: number;
    /** Accumulated active time; legacy hosts may omit it. */
    elapsedMs?: number;
    /** Epoch milliseconds of the current active interval, absent while frozen. */
    activeSinceMs?: number;
    maxTurns: number | null;
    maxTokens: number | null;
    /** Workspace-relative artifact paths resolved for this run. */
    artifactPaths: Record<string, string>;
    createdAt: string;
    updatedAt: string;
    finishedAt?: string;
};
/** `stop` ends the run and interrupts its active turn; `remove` ends the run
 * and lets that turn finish in the mode the session returns to. */
type ModeControlAction = "pause" | "resume" | "stop" | "remove";
type ModeResolveAction = "approve" | "reject";

/**
 * Wire types for the durable autonomous goal of a session (issue #1995).
 * host-core owns the goal record, its status machine and its usage counters;
 * every other layer only reads these shapes or calls the `goals.*` Host RPCs
 * with them.
 */

/** `active` and `paused` may still run; `achieved` and `abandoned` are final. */
type SessionGoalStatus = "active" | "paused" | "achieved" | "abandoned";
/**
 * The session's persisted goal. Nullable fields are always present so a client
 * never confuses "cleared" with "not versioned by this Host".
 */
type SessionGoal = {
    sessionId: string;
    objective: string;
    acceptance: string | null;
    acceptanceRevision: number;
    status: SessionGoalStatus;
    /** Compare-and-swap token; every committed change bumps it. */
    revision: number;
    maxTurns: number | null;
    maxTokens: number | null;
    turnsUsed: number;
    tokensUsed: number;
    elapsedMs: number;
    /** Epoch ms after which the Host may resume the goal; null means never. */
    nextDueAt: number | null;
    /** Opaque checkpoint identity; independent of metadata edits. */
    dueId?: string | null;
    /** The staged-mode run that last carried this goal. */
    lastRunId: string | null;
    /** What the most recent checkpoint reported; null when none was written. */
    lastNote: string | null;
    createdAt: string;
    updatedAt: string;
};
/** `goals.get` answer. */
type GoalResult = {
    goal: SessionGoal | null;
};
/** The idle run returned by a manual Goal resume, before any turn claims it. */
type ResumedGoalRun = Pick<ModeRun, "id" | "revision">;
/**
 * `goals.setStatus` answer. `continue` is true when the Host resumed the
 * goal's run and no turn holds it: the same change cleared the goal's
 * deadline, so Main has to start the next turn, as it does for
 * `modes.control`. An older Host omits it.
 */
type GoalSetStatusResult = GoalResult & {
    continue?: boolean;
    resumedRun?: ResumedGoalRun | null;
};

/** One chat-started background command reported by host-core. */
type BackgroundTaskSummary = {
    id: string;
    sessionId: string;
    command: string;
    commandShellId: string;
    kind?: "yielded" | "daemon";
    state: "running" | "exited" | "failed" | "stopped";
    elapsedMs: number;
    exitCode?: number;
    continuation?: "pending" | "started" | "consumed" | "cancelled" | "failed";
};
type BackgroundTasksListResult = {
    tasks: BackgroundTaskSummary[];
    version: number;
};
type BackgroundTaskOutput = {
    id: string;
    kind?: "yielded" | "daemon";
    state: "running" | "exited" | "failed" | "stopped";
    exitCode?: number;
    stdout: string;
    stderr: string;
    stdoutOffset?: number;
    stderrOffset?: number;
    stdoutReset?: boolean;
    stderrReset?: boolean;
    reset?: boolean;
    truncated: boolean;
};

/** Conversations of other coding tools found on this computer. */
type ImportSource = "claude-code" | "opencode" | "codex" | "pi";
interface ImportCandidate {
    source: ImportSource;
    externalId: string;
    title: string;
    projectPath: string | null;
    model: string | null;
    createdAt: string;
    updatedAt: string;
    /** null when the source file was too large to scan without sampling. */
    messageCount: number | null;
}
interface ImportRunResult {
    imported: number;
    skipped: number;
    failed: number;
}

/** Shared public types grouped by the owning application domain. */
declare const THINKING_LEVELS: readonly ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
type ThinkingLevel = (typeof THINKING_LEVELS)[number];
declare const THINKING_PROTOCOLS: readonly ["legacy", "adaptive"];
type ThinkingProtocol = (typeof THINKING_PROTOCOLS)[number];
/**
 * Session and subagent selector values. `omit` leaves the provider default
 * untouched and is not a catalog/binding capability.
 */
declare const SESSION_THINKING_LEVELS: readonly ["off", "minimal", "low", "medium", "high", "xhigh", "max", "omit"];
type SessionThinkingLevel = (typeof SESSION_THINKING_LEVELS)[number];
type SubagentThinkingLevel = SessionThinkingLevel;
type ModelProviderMetadata = string | Record<string, unknown>;
type ModelExperimentalMetadata = boolean | Record<string, unknown>;
/** Where a saved model limit came from; user-authored values are never replaced. */
type ModelLimitSource = "catalog" | "user";
/** @deprecated Use ModelLimitSource; kept for existing context-window callers. */
type ContextWindowSource = ModelLimitSource;
/** Provider-local model settings persisted with the provider configuration. */
type ModelBinding = {
    id: string;
    /** Optional display alias. When set it names the model everywhere the UI
     * shows a model label; the id remains the wire identity. */
    alias?: string;
    contextWindow: number;
    /** Provenance of `contextWindow`. Absent on records written before the
     * marker existed; readers then apply the historical rule documented on
     * `effectiveContextWindow`. */
    contextWindowSource?: ContextWindowSource;
    contextWindowPercent?: number | null;
    maxTokens: number;
    /** Provenance of `maxTokens`, independent of `contextWindowSource`. */
    maxTokensSource?: ModelLimitSource;
    thinkingLevels: ThinkingLevel[];
    /** Canonical enabled level, or `omit` when new sessions should send no override. */
    defaultThinkingLevel: SessionThinkingLevel | null;
    /** Provider request protocol used when thinking is enabled. */
    thinkingProtocol?: ThinkingProtocol;
    /** Chat Completions reasoning_effort override; absent/null keeps compatibility defaults. */
    supportsReasoningEffort?: boolean | null;
    /**
     * User override for image input. `null` or absent follows the published
     * models.dev capability. Once explicitly selected, either boolean is pinned
     * even when it matches today's catalog value.
     */
    supportsImages?: boolean | null;
    /**
     * User override for document (PDF) input, with the same three-state meaning.
     * An explicit boolean remains pinned if the catalog later changes. Documents
     * are still transported as bounded file references, so this records
     * the capability the model actually has rather than switching the encoding.
     */
    supportsDocuments?: boolean | null;
    /**
     * Whether this model is available for AI-driven subagent delegation.
     * When true, the model appears in the delegation model catalog so the
     * parent agent can pick it at Task time. Defaults to false (opt-in).
     */
    availableForSubagents?: boolean;
    /**
     * Opt-in for attaching the provider-hosted web search tool to requests for
     * this model. Absent/false keeps the tool off. There is no catalog default:
     * models.dev does not publish hosted-tool capability, so the user's own
     * knowledge of the endpoint is the only source.
     */
    nativeWebSearch?: boolean;
    /**
     * Opt-in that lets the session `/fast` switch ask OpenAI for the priority
     * service tier on this model (ADR 0334). Absent/false keeps the default
     * tier; only Responses wires carry it (`fastModeSupportedOn`).
     */
    fastModeAllowed?: boolean;
    /**
     * Whether Anthropic Messages requests may replay thinking blocks without a
     * signature. Absent preserves the adapter default; explicit false overrides
     * any published endpoint metadata.
     */
    allowEmptyThinkingSignature?: boolean;
};
declare const MODEL_MODALITIES: readonly ["text", "image", "audio", "video", "pdf"];
type ModelModality = (typeof MODEL_MODALITIES)[number];
type ModelReasoningOption = {
    type: string;
    values?: Array<string | null>;
    min?: number;
    max?: number;
};
type ModelInterleaved = boolean | {
    field?: string;
};
type ModelModalities = {
    input: readonly ModelModality[];
    output: readonly ModelModality[];
};
type ModelLimit = {
    context?: number;
    input?: number;
    output?: number;
};
type ModelCostTier = {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    tier?: {
        type?: string;
        size?: number;
    };
};
type ModelCost = {
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    reasoning?: number;
    inputAudio?: number;
    outputAudio?: number;
    contextOver200k?: {
        input?: number;
        output?: number;
        cacheRead?: number;
        cacheWrite?: number;
    };
    tiers?: ModelCostTier[];
};
type ModelInfo = {
    modelId: string;
    displayName: string;
    providerId: string;
    description?: string;
    family?: string;
    attachment?: boolean;
    reasoning?: boolean;
    reasoningOptions?: ModelReasoningOption[];
    thinkingProtocol?: ThinkingProtocol;
    thinkingLevelMap?: Partial<Record<ThinkingLevel, string | null>>;
    toolCall?: boolean;
    structuredOutput?: boolean;
    temperature?: boolean;
    knowledge?: string;
    releaseDate?: string;
    lastUpdated?: string;
    modalities?: ModelModalities;
    openWeights?: boolean;
    limit?: ModelLimit;
    cost?: ModelCost;
    interleaved?: ModelInterleaved;
    status?: string;
    /** Last endpoint-list membership; absence is unknown, not an inference failure. */
    discoveryState?: "published" | "unlisted";
    /** Provider-local upstream metadata, including models.dev adapter details. */
    provider?: ModelProviderMetadata;
    /** Model metadata extension published by models.dev. */
    experimental?: ModelExperimentalMetadata;
    /** Convenience values retained for existing UI and cache consumers. */
    contextWindow?: number;
    maxTokens?: number;
    capabilities: Array<"text" | "tools" | "vision" | "reasoning" | "json" | "audio" | "video" | "pdf" | "attachments" | "temperature">;
    supportedThinkingLevels?: ThinkingLevel[];
    source: "bundled" | "discovered" | "user";
    /** Metadata catalog that supplied this row, when it is a known model. */
    catalogSource?: "pi" | "models.dev";
};

type FileLineRange = {
    start: number;
    end: number;
};

type AppError = {
    code: string;
    message: string;
    details?: unknown;
    retriable?: boolean;
    causeCode?: string;
    traceId?: string;
};

/** Host-owned provenance and delivery projections for durable session collaboration. */

type SessionMessageKind = "task" | "message" | "completion";
type CompletionSource = {
    messageId: string;
    sourceSessionId: string;
    sourceTitle: string;
    replyToMessageId: string;
};
type SessionMessageStatus = "queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted";
type SessionMessageOrigin = {
    messageId: string;
    sourceSessionId: string;
    sourceTitle: string;
    targetSessionId: string;
    kind: SessionMessageKind;
    replyToMessageId?: string;
    /** Host-frozen receipt identities in arrival order; absent on a singleton. */
    completionSources?: CompletionSource[];
};
/** `available` is false when the host knows the referenced session is gone (deleted or absent). */
type SessionReference = {
    sessionId: string;
    title: string;
    available?: boolean;
};
type SessionCollaborationSummary = {
    sessionId: string;
    title: string;
    status: "idle" | "waiting_permission" | SessionMessageStatus;
    observedAt: string;
    modelKey?: string;
    /** Persisted effective session setting, verified from host-owned state. */
    thinkingLevel?: SessionThinkingLevel;
    providerName?: string;
    modelName?: string;
    createdBySession?: SessionReference;
    createdSessions?: SessionReference[];
    currentTask?: {
        messageId: string;
        senderSession: SessionReference;
        text: string;
        status: SessionMessageStatus;
        turnId?: string;
        createdAt: string;
    };
    result?: {
        messageId: string;
        turnId?: string;
        status: SessionMessageStatus;
        text?: string;
        error?: string;
    };
    recentExchanges: Array<{
        messageId: string;
        direction: "incoming" | "outgoing";
        peer: SessionReference;
        kind: SessionMessageKind;
        status: SessionMessageStatus;
        preview: string;
        createdAt: string;
    }>;
};
type SessionCollaborationListItem = {
    sessionId: string;
    title: string;
    status: "idle" | "waiting_permission" | SessionMessageStatus;
    updatedAt: string;
    modelKey?: string;
    providerName?: string;
    modelName?: string;
    createdBySession?: SessionReference;
    createdSessions?: SessionReference[];
};
type SessionCollaborationList = {
    sessions: SessionCollaborationListItem[];
};

type UiMessageRole = "user" | "assistant" | "system" | "tool";
/** Minimal provenance for an accepted Live Voice work input. */
type VoiceOrigin = {
    callId: string;
    operationId: string;
};
type MessageUsageCost = {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
};
type ModelCall = {
    durationMs: number;
    firstTokenMs?: number;
    stopReason?: "stop" | "length" | "toolUse" | "error" | "aborted" | "deferred";
};
type UsageProvenance = {
    modelCall?: ModelCall;
    /** Identifies one physical request, not a tool, artifact, or logical retry group. */
    operationId?: string;
    usageOrigin?: "pi" | "legacy";
    costStatus?: "reported" | "estimated" | "unknown";
    /** Physical billing binding, not a virtual model alias. */
    providerId?: string;
    modelId?: string;
};
type MessageUsage = UsageProvenance & {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    reasoningTokens?: number;
    totalTokens: number;
    cost?: MessageUsageCost;
    aggregation?: "operation" | "aggregate";
    /** Atomic records included in this rollup; never recursively nested. */
    operations?: UsageOperation[];
};
type UsageOperation = Omit<MessageUsage, "operations" | "aggregation"> & {
    operationId: string;
};
/** One physical provider's share of a session's spend. */
type ProviderUsageCost = {
    /** Desktop provider row; absent for legacy token-only turns. */
    providerId?: string;
    /** USD sum of the priced requests only. */
    total: number;
    pricedRequests: number;
    /** Priced requests whose total the provider billed rather than the catalog estimated. */
    reportedRequests: number;
    /** Requests with no usable price; `total` is a lower bound when nonzero. */
    unpricedRequests: number;
};
/** Host-owned cost rollup of every turn in one session (`session.usageCost`). */
type SessionUsageCost = {
    sessionId: string;
    turnCount: number;
    requestCount: number;
    providers: ProviderUsageCost[];
};

type MessageAttachment = {
    localReference?: string;
    lineRange?: FileLineRange;
    kind: "image" | "file" | "session";
    name: string;
    /** Workspace-relative path, absolute scratch or project line-reference path, or a session id. */
    ref: string;
    mimeType?: string;
    size?: number;
    /**
     * Bounded excerpt of a referenced conversation, written by Electron main when
     * the prompt carries a `pi-desktop://session/<id>` link. The model reads it
     * with the user's message; other attachment kinds never carry it.
     */
    text?: string;
    /**
     * The `@path` text this attachment occupies inside the message content, when
     * the user placed it between words. The transcript renders the attachment at
     * that position instead of appending it after the text; absent means the
     * attachment follows the body (a formatted, expanded, or legacy message).
     */
    inlinePath?: string;
    /** Sidecar-only hydrated image data; never persisted or sent by the host. */
    data?: string;
};
/** Estimated context footprint for one tool call and its returned result. */
type ToolTokenUsage = {
    argumentTokens: number;
    resultTokens: number;
    totalTokens: number;
    estimated: true;
};
type UiMessage = {
    id: string;
    /** Durable root conversation identity for display grouping, never authorization. */
    turnId?: string;
    role: UiMessageRole;
    content: string;
    /** Internal model instructions/tool declarations; never a visible chat row. */
    modelSystem?: {
        version: 1;
        /** The following user input can have been persisted before runtime admission. */
        beforeMessageId?: string;
        afterMessageId?: string;
        /** Opaque JSON preserves section and schema key order across Host storage. */
        messageJson: string;
    };
    /** Authenticated agent-to-agent provenance; never inferred from message text. */
    sessionMessage?: SessionMessageOrigin;
    /** Present only on the durable user row created by a Live Voice operation. */
    voiceOrigin?: VoiceOrigin;
    /** Files or images associated with a user turn, kept separate from text. */
    attachments?: MessageAttachment[];
    /** Accepted input to an existing turn; Stop must preserve it after reload. */
    steering?: boolean;
    /** Model reasoning kept separate from the answer text. */
    thinking?: string;
    createdAt: string;
    status?: "streaming" | "complete" | "error" | "aborted";
    /** The provider cut off this text response at its output-token limit. */
    outputTruncated?: boolean;
    /** Provider/model that produced this assistant turn, when known. */
    modelId?: string;
    providerId?: string;
    /**
     * Concrete model the provider reports serving this turn, present only when
     * it differs from `modelId` (for example a router or fallback model).
     */
    responseModelId?: string;
    /** Token usage for the assistant turn, when the provider reported it. */
    usage?: MessageUsage;
    /** Elapsed assistant response duration used to calculate output throughput. */
    responseDurationMs?: number;
    /** Client-observed wait from issuing the model request to its first response event. */
    providerWaitMs?: number;
    /** Time spent streaming the model's thinking and answer after the first response event. */
    modelStreamDurationMs?: number;
    /** Output tokens used only for throughput when a stopped stream has no final usage. */
    responseOutputTokens?: number;
    /** Structured failure attached to the assistant turn that failed. */
    error?: AppError;
    /**
     * Original text for an expanded slash template or explicit Skill invocation;
     * `content` holds the expanded text the model sees (D123, ADR 0219).
     */
    command?: string;
    /** Validated Skill tokens in `command`, using UTF-16 offsets. */
    skillMentions?: Array<{
        start: number;
        end: number;
        id: string;
    }>;
    /** Validated `@agent` tokens in `command`, using UTF-16 offsets (ADR 0346). */
    agentMentions?: Array<{
        start: number;
        end: number;
        name: string;
    }>;
    toolName?: string;
    toolCallId?: string;
    toolStatus?: "running" | "success" | "error" | "denied";
    toolArgs?: unknown;
    toolResult?: unknown;
    /** Renderer projection; never written back into canonical model evidence. */
    planHistory?: PlanHistoryEntry;
    /** Estimated tokens occupied by this tool call and its result. */
    toolUsage?: ToolTokenUsage;
    toolCompletedAt?: string;
    toolDurationMs?: number;
    isError?: boolean;
    /**
     * Set on rows produced inside a subagent: the `Task` tool call that spawned
     * the delegate. Two consequences (ADR 0062): the transcript nests these rows
     * under that call, and the parent model never sees them — only the `Task`
     * report enters its context.
     */
    parentToolCallId?: string;
    /** Immediate tool-call parent, independent of the owning Task/subagent. */
    nestedParentToolCallId?: string;
    /** Definition name of the subagent that produced this row. */
    agentName?: string;
    /**
     * Provider-hosted web search activity for this assistant turn, extracted
     * from the vendor stream by the pi-ai adapters. Present only when the
     * model binding opted into native web search and the provider actually
     * searched.
     */
    hostedSearch?: HostedSearch;
    /**
     * Opaque provider replay data for an assistant row: the signatures pi-ai
     * keeps on thinking/text blocks. Never shown; the runtime uses it to send a
     * restored history byte-for-byte as the live one, so a rebuilt runtime keeps
     * the prompt cache and the model's own reasoning.
     */
    providerReplay?: AssistantProviderReplay;
};
/**
 * Per-block replay metadata for one assistant message, in content order.
 * `length` is the UTF-16 length of the block's text; the texts themselves are
 * already stored as `thinking` and `content` (concatenated), so only the
 * boundaries and signatures are kept here.
 *
 * `toolCalls` keeps the signature a provider attached to a function call
 * (Gemini's `thoughtSignature`), keyed by call id. The calls themselves are
 * rebuilt from their tool rows, which carry the same id.
 */
type AssistantProviderReplay = {
    version: 1;
    blocks: AssistantProviderReplayBlock[];
    toolCalls?: AssistantProviderReplayToolCall[];
};
/**
 * A text block's `signature` is pi-ai's `textSignature`: the Responses message
 * id or a Gemini thought signature. A thinking block's is the thinking
 * signature, redacted payload, encrypted reasoning item, or Completions
 * reasoning field name.
 */
type AssistantProviderReplayBlock = {
    type: "thinking";
    length: number;
    signature?: string;
    redacted?: true;
} | {
    type: "text";
    length: number;
    signature?: string;
};
type AssistantProviderReplayToolCall = {
    id: string;
    signature: string;
};
/**
 * Normalized provider-hosted web search activity for one assistant message.
 * One message can run several search rounds server-side; each round is one
 * provider call (`server_tool_use` pair / `web_search_call` item) and renders
 * as its own transcript row.
 */
type HostedSearch = {
    /** Aggregate of `rounds`: failed if any round failed, else searching while
     * any round is still in flight. */
    status: "searching" | "completed" | "failed";
    rounds: HostedSearchRound[];
    /**
     * Raw pi-ai hostedSearch content parts, in original block order. Display
     * uses `rounds`; convertMessages replay after a restart uses this. Absent
     * on transcripts written before the field existed — those rows still
     * render, but later turns cannot ground on the old search.
     */
    replay?: HostedSearchReplayBlock[];
};
/** One adapter-captured search block, stripped of streaming scratch. */
type HostedSearchReplayBlock = {
    type: "hostedSearch";
    phase: string;
    blockId?: string;
    name?: string;
    input?: unknown;
    status?: string;
    isError?: boolean;
    wire?: unknown;
};
/** One provider search round, in the order the provider issued it. */
type HostedSearchRound = {
    /** Stable key within the message: the provider block/item id when known. */
    id: string;
    status: "searching" | "completed" | "failed";
    /**
     * What the provider did this round. Responses `web_search_call` actions map
     * `search`/`open_page`/`find_in_page` onto these; an Anthropic
     * `web_fetch` server tool use is an `openPage`. Absent means a plain search.
     */
    kind?: "search" | "openPage" | "findInPage";
    /** The search query (or the in-page pattern for `findInPage`). */
    query?: string;
    /** The page a round opened, for `openPage`/`findInPage`. */
    url?: string;
    sources: HostedSearchSource[];
};
type HostedSearchSource = {
    url: string;
    title?: string;
};

/** Shared public types grouped by the owning application domain. */
type FsEntry = {
    name: string;
    kind: "dir" | "file";
    size: number;
};
type FsReadResult = {
    kind: "text" | "image" | "binary" | "tooLarge";
    /** UTF-8 file content when kind is "text". */
    content?: string;
    /** Base64 data URL when kind is "image". */
    dataUrl?: string;
    size: number;
};
type AgentInstructionFile = {
    scope: "global" | "project";
    path: string;
    content: string;
    exists: boolean;
};
type ProjectMemory = {
    content: string;
    entries?: ProjectMemoryEntry[];
    updatedAt?: number;
};
type ProjectMemoryEntry = {
    id: string;
    title: string;
    content: string;
};
/** Workspace-relative entry of the `fs/index` snapshot for the "@" menu (D124). */
type FsIndexEntry = {
    path: string;
    kind: "dir" | "file";
};
type FsIndexResult = {
    entries: FsIndexEntry[];
    /** True when the index hit its entry cap and results were dropped. */
    truncated: boolean;
};
type TokenUsageBucket = "day" | "week" | "month";
type TokenUsageHistoryItem = {
    date: string;
    timestamp: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    reasoningTokens: number;
    turnCount: number;
};
type TokenUsageHistoryResult = {
    bucket: TokenUsageBucket;
    rangeStart: number;
    rangeEnd: number;
    items: TokenUsageHistoryItem[];
    totals: {
        inputTokens: number;
        outputTokens: number;
        totalTokens: number;
        cacheReadTokens: number;
        cacheWriteTokens: number;
        reasoningTokens: number;
        turnCount: number;
    };
};
/**
 * One folder of the project a chat reference may resolve into. A project can be
 * a logical group of several folders (ADR 0249), and only the primary one is
 * the workspace that relative paths are expressed against.
 */
type FsChatRefProjectRoot = {
    path: string;
    name: string;
    primary: boolean;
};
/**
 * A file referenced from chat text, resolved to a real file (D320 follow-up).
 *
 * `root` names which store answered, because the caller routes on it: a project
 * file is expressed to the work panel as a path relative to the project's
 * **primary** folder, while any other project folder — and every scratch or
 * attachment file — can only be addressed by its absolute path.
 *
 * `external` is an existing regular file the reference named by its exact
 * absolute path outside every managed root (ADR 0339). It is never produced by
 * a shorthand, and its `relativePath` is the file name.
 */
type FsChatRefRoot = "workspace" | "scratch" | "attachments" | "external";
/** Which rule produced the match; the shallow tiers are informational. */
type FsChatRefMatchKind = "exact-relative" | "exact-absolute" | "path-suffix" | "basename";
type FsChatRefMatch = {
    root: FsChatRefRoot;
    /** The match belongs to this session's scratch, not the wider read-only store. */
    sessionScratch?: boolean;
    /** POSIX path relative to the matched root. */
    relativePath: string;
    /** Native absolute path of the matched regular file. */
    absolutePath: string;
    matchedBy: FsChatRefMatchKind;
    /**
     * What the match names. Absent means a regular file. `"directory"` is
     * produced only for an exact reference resolved with `allowDirectory` —
     * never by a shorthand or fuzzy match — and the chat open flow routes it to
     * the file manager instead of the file view.
     */
    target?: "file" | "directory";
    /**
     * Which folder of the project answered, for `root: "workspace"`. The caller
     * needs it to decide how to address the file: relative for the primary
     * folder, absolute for any other.
     */
    projectRoot?: FsChatRefProjectRoot;
};
type FsChatRefResolveResult = {
    match: FsChatRefMatch | null;
    /**
     * The reference lies outside the managed roots and is not an exact absolute
     * path, so it cannot be opened from there. An exact absolute path to an
     * existing file outside the roots opens instead (ADR 0339).
     */
    reason?: "outside-allowed-roots";
};

/** Shared public types grouped by the owning application domain. */
type AppNotificationKind = "task.completed" | "task.failed";
type AppNotification = {
    id: string;
    kind: AppNotificationKind;
    sessionId: string;
    sessionTitle: string;
    turnId: string;
    errorCode?: string;
    createdAt: string;
    readAt?: string | null;
};
type NotificationListResult = {
    notifications: AppNotification[];
    unreadCount: number;
};
type RemoteWorkspace = {
    hostKey: string;
    path: string;
};
type ProjectRecord = {
    id: number;
    path: string;
    name: string;
    pinned: boolean;
    createdAt: number;
    lastOpenedAt: number;
};
type ProjectGroupRoot = {
    path: string;
    name: string;
    position: number;
};
type ProjectGroupRecord = {
    remote?: RemoteWorkspace;
    id: string;
    name: string;
    primaryPath: string;
    roots: ProjectGroupRoot[];
    createdAt: number;
    updatedAt: number;
    pinned: boolean;
    lastOpenedAt: number;
    /** True for a compatibility projection of an old single-folder project. */
    legacy?: boolean;
    /** Previously removed roots remain suppressed from legacy projections. */
    detachedPaths?: string[];
};

/**
 * Shared contracts for orthogonal Session Base Modes, multi-version Session
 * Experts, exclusive Host Task Slots (Plan / Goal), pre-completion checks
 * (`beforeTurnFinish`), and declarative business confirmations
 * (`requestConfirmation`).
 */
declare const BASE_MODE_IDS: readonly ["agent", "ptc"];
type BaseMode = (typeof BASE_MODE_IDS)[number];
type SessionExpertBinding = {
    pluginId: string;
    expertId: string;
    boundVersion: string;
};
type SessionPlanTaskPhase = "writing" | "awaiting_approval" | "executing";
type SessionGoalTaskPhase = "running" | "paused" | "blocked" | "completed" | "terminated";
type SessionTaskSlot = {
    kind: "none";
} | {
    kind: "plan";
    planId?: string;
    filePath?: string;
    phase: SessionPlanTaskPhase;
} | {
    kind: "goal";
    goalId?: string;
    phase: SessionGoalTaskPhase;
};
type ExpertBaseModePolicy = {
    allowed: BaseMode[];
    preferred?: BaseMode;
};
type ExpertCatalogEntry = {
    pluginId: string;
    pluginName: string;
    expertId: string;
    label: string;
    description?: string;
    /** Host-validated safe data URI (`data:image/...;base64,...`) when declared by the plugin. */
    avatarUrl?: string;
    latestVersion: string;
    versions: string[];
    baseModes: ExpertBaseModePolicy;
};
type ExpertUnavailableReason = "plugin_uninstalled" | "plugin_disabled" | "expert_removed";
type ExpertResolutionStatus = {
    status: "exact";
    pluginId: string;
    pluginName?: string;
    expertId: string;
    version: string;
    label: string;
    description?: string;
    avatarUrl?: string;
    baseModes: ExpertBaseModePolicy;
} | {
    status: "upgraded";
    pluginId: string;
    pluginName?: string;
    expertId: string;
    fromVersion: string;
    version: string;
    label: string;
    description?: string;
    avatarUrl?: string;
    baseModes: ExpertBaseModePolicy;
} | {
    status: "unavailable";
    pluginId: string;
    expertId: string;
    boundVersion: string;
    reason: ExpertUnavailableReason;
};
type ExpertConfirmationAction = {
    id: string;
    label: string;
    variant?: "primary" | "secondary" | "danger";
    allowNote?: boolean;
};
type ExpertConfirmationStatus = "pending" | "resolved" | "interrupted" | "cancelled";
type ExpertConfirmationKind = "expert_confirmation" | "revision_loop_guard";
type ExpertConfirmationRequest = {
    confirmationId: string;
    sessionId: string;
    turnId: string;
    checkId: string;
    pluginId: string;
    expertId: string;
    expertLabel: string;
    expertVersion: string;
    kind: ExpertConfirmationKind;
    title: string;
    summary: string;
    previewFilePath?: string;
    actions: ExpertConfirmationAction[];
    status: ExpertConfirmationStatus;
    selectedActionId?: string;
    note?: string;
    createdAt: string;
    resolvedAt?: string;
};

/**
 * Isolated sessions in git worktrees (ADR 0329). Host-core owns every
 * worktree path and git command; these shapes carry no filesystem path.
 */
type WorktreeStatus = "creating" | "active" | "conflict" | "merged" | "missing";
type WorktreeSetupStatus = "none" | "running" | "ok" | "failed";
/** Badge data attached to `SessionSummary.worktree` for isolated sessions. */
type SessionWorktreeSummary = {
    branch: string;
    status: WorktreeStatus;
    setupStatus?: WorktreeSetupStatus | null;
};
/** Machine-readable `errorCode` values of `worktree.*` and isolated sessions. */
declare const WorktreeErrorCodes: {
    readonly GIT_MISSING: "WORKTREE_GIT_MISSING";
    readonly GIT_TOO_OLD: "WORKTREE_GIT_TOO_OLD";
    readonly GIT_FAILED: "WORKTREE_GIT_FAILED";
    readonly GIT_TIMEOUT: "WORKTREE_GIT_TIMEOUT";
    readonly NOT_GIT: "WORKTREE_NOT_GIT";
    readonly NO_COMMITS: "WORKTREE_NO_COMMITS";
    readonly DETACHED_HEAD: "WORKTREE_DETACHED_HEAD";
    readonly BRANCH_NAMESPACE_TAKEN: "WORKTREE_BRANCH_NAMESPACE_TAKEN";
    readonly NOT_ISOLATED: "WORKTREE_NOT_ISOLATED";
    readonly NOT_READY: "WORKTREE_NOT_READY";
    readonly MISSING: "WORKTREE_MISSING";
    readonly BUSY: "WORKTREE_BUSY";
    readonly CONFLICT: "WORKTREE_CONFLICT";
    readonly CHANGED_SINCE_PREVIEW: "WORKTREE_CHANGED_SINCE_PREVIEW";
    readonly OWNER_BRANCH_CHANGED: "WORKTREE_OWNER_BRANCH_CHANGED";
    /** The session's (or subagent's) worktree no longer has its own branch checked out. */
    readonly SESSION_BRANCH_CHANGED: "WORKTREE_SESSION_BRANCH_CHANGED";
    readonly PROJECT_DIRTY: "WORKTREE_PROJECT_DIRTY";
    readonly MERGE_FAILED: "WORKTREE_MERGE_FAILED";
    readonly COMMIT_FAILED: "WORKTREE_COMMIT_FAILED";
    readonly MOVE_UNSUPPORTED: "WORKTREE_MOVE_UNSUPPORTED";
    readonly PATH_EXISTS: "WORKTREE_PATH_EXISTS";
    /** The project lives on a remote host; isolation needs a local checkout. */
    readonly REMOTE_UNSUPPORTED: "WORKTREE_REMOTE_UNSUPPORTED";
};
type WorktreeErrorCode = (typeof WorktreeErrorCodes)[keyof typeof WorktreeErrorCodes];
/** `worktree.probe`: whether a project can host isolated sessions. */
type WorktreeProbeResult = {
    available: true;
    uncommittedChanges: boolean;
} | {
    available: false;
    errorCode: WorktreeErrorCode | string;
    message: string;
};
type WorktreePreviewCommit = {
    sha: string;
    subject: string;
};
type WorktreePreviewFile = {
    /** `A`, `M`, `D`, ... for committed changes; `?` for untracked files. */
    status: string;
    path: string;
    /** Committed on the session branch when the merge runs. */
    uncommitted: boolean;
};
/** `worktree.preview`: what "Merge into project" would land. */
type WorktreeMergePreview = {
    branch: string;
    ownerBranch: string;
    commits: WorktreePreviewCommit[];
    files: WorktreePreviewFile[];
    conflict: boolean;
    previewToken: string;
};
type WorktreeMergeOutcome = {
    result: "merged";
    commits: number;
    files: number;
} | {
    result: "nothingToMerge";
};
/** `worktree.sync`: "Sync from project" brings the project's new commits in. */
type WorktreeSyncOutcome = {
    result: "synced";
    commits: number;
} | {
    result: "upToDate";
};
/** `worktree.behindAll`: the sidebar's behind counts, keyed by session id. */
type WorktreeBehindCounts = {
    counts: Record<string, number>;
    /** A conflict was found resolved; the session list should be refreshed. */
    statusesChanged: boolean;
};
/** `worktree.pendingWork`: what deleting the session would lose. */
type WorktreePendingWork = {
    unmergedCommits: number;
    uncommittedChanges: boolean;
};
type WorktreeSetupLog = {
    setupStatus: WorktreeSetupStatus | null;
    log: string | null;
};

/** Shared public types grouped by the owning application domain. */

/**
 * Which authority owns a session's transcript.
 *
 * - `desktop`: this desktop's own host-core (the default; older hosts omit the
 *   field and it is normalized to `desktop`).
 * - `pi-native`: an imported Pi CLI session, read-mostly.
 * - `remote`: a session that lives on a paired remote `pi-host` and is driven
 *   over RACP-WS. The renderer treats it exactly like a `desktop` session apart
 *   from a display badge; the local/remote split is resolved in Electron main.
 */
type SessionSource = "desktop" | "pi-native" | "remote";
type SessionCapabilities = {
    canPrompt: boolean;
    canStop: boolean;
    canRefresh: boolean;
    /** Absent preserves the existing local behavior. */
    canConfigureModel?: boolean;
    canAttach?: boolean;
    canSteer?: boolean;
    canEditMessages?: boolean;
    canUseLocalTools?: boolean;
    canUseTerminal?: boolean;
    canReadWorkspace?: boolean;
};
type SessionSummary = {
    remoteWorkspace?: RemoteWorkspace;
    id: string;
    /** Transcript authority. Omitted by older hosts and normalized to `desktop`. */
    source?: SessionSource;
    /** Display-only remote identity; never a local project path. */
    remoteHostKey?: string;
    remoteHostLabel?: string;
    remoteProjectId?: string;
    remoteWorkspaceLabel?: string;
    /** Native sessions expose only safe actions in the first continuation slice. */
    capabilities?: SessionCapabilities;
    /** Stable machine-readable reason why a native session cannot be continued. */
    readOnlyReason?: string;
    title: string;
    /** Number of messages in the current canonical transcript. */
    messageCount: number;
    projectPath?: string;
    modelId?: string;
    providerId?: string;
    mode: Mode$1;
    /** Session epoch (`CURRENT_SESSION_EPOCH = 2` after the Expert & Host Task refactor). */
    epoch?: number;
    /** Orthogonal execution mode (`agent` | `ptc`), independent of Plan/Goal tasks and Experts. */
    baseMode?: BaseMode;
    /** Permanently bound multi-version Expert for this session, or `null` when locked to none. */
    expert?: SessionExpertBinding | null;
    /** Exclusive Host Task Slot (`none` | `plan` | `goal`). */
    task?: SessionTaskSlot;
    thinkingLevel: SessionThinkingLevel;
    /** Per-session permission mode; `inherit` follows the global default (D115). */
    permissionMode: PermissionMode;
    /**
     * Session `/fast` switch (ADR 0334). Requests use the priority tier only
     * when the selected model also allows it. Older hosts and remote sessions
     * omit it, meaning off.
     */
    fastMode?: boolean;
    /** Effective capability for this session's exact provider/model pair. */
    supportsReasoning?: boolean;
    /** Effective image-input capability for this session's exact model. */
    supportsVision?: boolean;
    supportedThinkingLevels?: ThinkingLevel[];
    /**
     * True when this session is the transcript owned by a scheduled-task run.
     * The automation owns it: the SessionList and global session search hide it,
     * and the Scheduled page is its entry point (`todos`-style automation output).
     * Older hosts omit it, so `undefined` means an ordinary conversation.
     */
    scheduledRun?: boolean;
    /**
     * Present only for an isolated session (ADR 0329): its tools run in its own
     * git worktree. Older hosts and ordinary sessions omit it.
     */
    worktree?: SessionWorktreeSummary;
    updatedAt: string;
    createdAt: string;
};
/**
 * @deprecated Not surfaced in settings and not persisted through to the
 * runtime. Retained as the runtime's construction-time override, which the
 * tests use to build a compaction-disabled session.
 */
type ContextCompactionSettings = {
    enabled: boolean;
    reserveTokens: number;
    keepRecentTokens: number;
};
type SessionSearchContext = {
    /** Read-only canonical text projection; no mutation or model-facing fields. */
    messages: Pick<UiMessage, "id" | "role" | "content" | "createdAt" | "toolName">[];
    hasMoreBefore: boolean;
    hasMoreAfter: boolean;
    previousMatchId: string | null;
    nextMatchId: string | null;
};

/** Live status snapshot of a subagent owned by the sidecar scheduler. */
type SubagentLiveSummary = {
    delegationId: string;
    sessionId: string;
    agentName: string;
    status: "running" | "completed" | "failed" | "stopped" | "aborted" | "timed_out";
    modelId?: string;
    thinkingLevel?: string;
    turns: number;
    toolCalls: number;
    phase?: string;
    activeTool?: string;
    startedAt: number;
    completedAt?: number;
    parentToolCallId?: string;
    taskTurnId?: string;
    stopRequested?: boolean;
    error?: string;
    errorCode?: string;
    /** Main-only delivery evidence, not another execution status. */
    issue?: "outcome_unconfirmed" | "delivery_unconfirmed" | "report_missing" | "delivery_rejected";
    deliveryErrorCode?: string;
    report?: string;
    reportKind?: SubagentDeliveryItem["reportKind"];
};
/** Settled subagent report queued for automatic delivery to the main agent. */
type SubagentDeliveryItem = {
    delegationId: string;
    agentName: string;
    status: "completed" | "failed" | "stopped" | "aborted" | "timed_out";
    report: string;
    reportKind?: "final" | "partial" | "diagnostic";
    turns: number;
    toolCalls: number;
    durationMs: number;
    modelId?: string;
    parentToolCallId?: string;
    originTurnId?: string;
    error?: {
        code?: string;
        message: string;
        resumeId?: string;
        charactersProduced?: number;
    };
};
type AgentStopSubagentsResponse = {
    pending: string[];
};

/** Shared public types grouped by the owning application domain. */

type ProviderPublic = {
    id: string;
    name: string;
    vendorKey: string;
    type: "native" | "openai_compatible" | "custom";
    protocol: string;
    enabled: boolean;
    baseUrl?: string;
    authKind: string;
    /** True when the provider holds an API key **or** a vendor-account login. */
    hasSecret: boolean;
    /** True when a vendor-account OAuth credential is stored. */
    hasOauth?: boolean;
    /** Non-secret label for the signed-in account; never carries a token. */
    oauthAccountLabel?: string;
    /**
     * Optional outbound HTTP headers. Empty/absent keeps adapter defaults
     * (pi-ai / `claude-cli` / OpenCode). Not a secret; Authorization and
     * other reserved keys are rejected.
     */
    headers?: Record<string, string>;
    /** Per-model settings selected in the provider dialog. */
    models: ModelBinding[];
    /** @deprecated Use `models[0]?.id`; retained for older runtime consumers. */
    defaultModelId?: string;
    apiStyle?: string;
    /** Effective capability for the provider's current default model. */
    supportsReasoning: boolean;
    /** Effective image-input capability for the provider's current default model. */
    supportsVision?: boolean;
    supportedThinkingLevels: ThinkingLevel[];
    /** Model context window override in tokens (runtime default when absent). */
    contextWindow?: number;
    /** Max output tokens override (runtime default when absent). */
    maxOutputTokens?: number;
    /** Sampling temperature override (provider default when absent). */
    temperature?: number;
    /**
     * Owning plugin id when the row came from `contributes.providers`. Absent for
     * a row the user created. A plugin-owned row is read-only in Settings: the
     * plugin refreshes it on every load, and `providers.update` /
     * `providers.delete` refuse it.
     */
    ownerPluginId?: string;
    createdAt: string;
    updatedAt: string;
};
/** One locally configured account for a vendor OAuth provider. */
type OAuthAccount = {
    /** Provider row that owns this account's encrypted OAuth grant. */
    providerId: string;
    /** Non-secret account label, when the vendor exposes one. */
    accountLabel?: string;
    /** False for an orphaned row whose credential has already been removed. */
    connected: boolean;
};
/**
 * A vendor whose subscription account can be signed into instead of pasting an
 * API key. Derived from the runtime's built-in provider catalog, never a
 * hardcoded list. A vendor can own multiple independent local accounts.
 */
type OAuthVendor = {
    /** Vendor id in the model runtime, e.g. "anthropic", "github-copilot". */
    vendorId: string;
    name: string;
    /** Vendor-supplied call to action, e.g. "Sign in with Claude Pro/Max". */
    loginLabel?: string;
    /** Whether access is backed by a paid subscription rather than usage credit. */
    isSubscription: boolean;
    /** Every local provider row created for this vendor. */
    accounts: OAuthAccount[];
};
type OAuthPromptOption = {
    id: string;
    label: string;
    description?: string;
};
/** One question the vendor's login flow needs answered before it can finish. */
type OAuthPromptRequest = {
    promptId: string;
    type: "text" | "secret" | "select" | "manual_code";
    /** Plain text prompts may accept an empty value as a vendor-defined default. */
    message: string;
    placeholder?: string;
    options?: OAuthPromptOption[];
};
/**
 * Progress of one login attempt, pushed to the renderer. Carries nothing
 * secret: tokens stay in the main process.
 */
type OAuthLoginEvent = {
    loginId: string;
    vendorId: string;
} & ({
    kind: "info";
    message: string;
    links?: Array<{
        url: string;
        label?: string;
    }>;
} | {
    kind: "authUrl";
    url: string;
    instructions?: string;
    /** False when the browser could not be launched and the user must copy the link. */
    opened: boolean;
} | {
    kind: "deviceCode";
    userCode: string;
    verificationUri: string;
    intervalSeconds?: number;
    expiresInSeconds?: number;
} | {
    kind: "progress";
    message: string;
} | {
    kind: "prompt";
    request: OAuthPromptRequest;
}
/** The flow resolved a prompt on its own — e.g. the callback beat the paste box. */
 | {
    kind: "promptCancelled";
    promptId: string;
} | {
    kind: "done";
    providerId: string;
    accountLabel?: string;
} | {
    kind: "error";
    message: string;
    code?: "PLUGIN_OAUTH_FAILED";
} | {
    kind: "cancelled";
});

interface ProviderRetryRule {
    providerId: string;
    statusCode?: number;
    keyword?: string;
}

/**
 * Public, host-authoritative contracts for computer use (ADR 0342).
 *
 * Nothing here carries authority by itself. The grant is minted by host-core —
 * since ADR 0344 automatically, over the whole desktop — and every field a
 * caller could forge (the bound window, the revision, the budget) is re-read
 * from the host before an action runs. These types exist so main, the
 * renderer, and the loop agree on the shape of what the host already decided.
 */
/** Settings-level capture choice. `a11y-only` never takes a pixel. */
type ComputerCaptureMode = "a11y-only" | "a11y-and-pixels";
/**
 * Per-grant input policy. `autonomous-in-scope` is the default (ADR 0344):
 * every step runs inside the budget, the idle expiry, and Stop.
 *
 * `confirm-each` is specified to raise an approval card per input step and is
 * **not implemented** — stage 1 never built the card, so selecting it narrows
 * nothing today. It stays in the contract because the card is still the plan.
 */
type ComputerInputPolicy = "confirm-each" | "autonomous-in-scope";
/**
 * What a grant reaches. `desktop` is the automatic grant: any window the host
 * does not refuse, one at a time, rebindable without the user choosing again.
 * `window` pins the single window a caller named and refuses to move.
 */
type ComputerGrantScope = "desktop" | "window";
/** One `{ providerId, modelId }` the user picked, as in `imageGeneration`. */
type ComputerModelBinding = {
    providerId: string;
    modelId: string;
};
type ComputerUseSettings = {
    enabled: boolean;
    /** Absent means unconfigured; the tool refuses rather than falling back. */
    model?: ComputerModelBinding | null;
    defaultInputPolicy?: ComputerInputPolicy;
    defaultCapture?: ComputerCaptureMode;
    /**
     * User-added application identifiers that may never be targeted. The
     * built-in credential-surface entries live in host-core and are not listed
     * here, because a settings write must not be able to remove them.
     */
    denylist?: string[];
    /** Hard ceiling on input actions per grant; the host clamps its own bound. */
    actionBudget?: number;
    /** Idle milliseconds before a grant closes itself. */
    idleExpiryMs?: number;
};
type ComputerRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};
/**
 * How much of the real UI the platform backend can see. A backend that can
 * only enumerate top-level windows reports `partial` so an empty result is not
 * mistaken for an empty window.
 */
type ComputerFidelity = "full" | "partial" | "none";
type ComputerPermissionState = "granted" | "denied" | "not-requested" | "unsupported";
type ComputerCapabilities = {
    platform: "darwin" | "win32" | "linux" | "other";
    backend: "macos-ax" | "windows-uia" | "linux-atspi" | "unsupported";
    fidelity: ComputerFidelity;
    /** Native inspection/synthesis permission (macOS Accessibility, AT-SPI bus). */
    accessibility: ComputerPermissionState;
    /** Desktop app's own TCC grant, for display only; never authorizes native input. */
    applicationAccessibility?: ComputerPermissionState;
    /** Window capture permission, as far as the host can tell before trying. */
    capture: ComputerPermissionState;
    /** `wayland` refuses input by contract; `x11` is best effort. */
    sessionType?: "x11" | "wayland" | "unknown";
    /** Present when the backend exists but cannot act — e.g. Wayland input. */
    inputUnsupportedReason?: string;
};
type ComputerGrantView = {
    grantId: string;
    /**
     * Bumped whenever the measured geometry or identity of the bound window
     * changes — including when a `desktop` grant rebinds to another window, so
     * every `uid` and `basis` from the previous window stops validating.
     */
    revision: number;
    /** Absent on a host that predates ADR 0344; treat that as `window`. */
    scope?: ComputerGrantScope;
    /** The window the grant is bound to right now, never the whole scope. */
    targetId: string;
    targetLabel: string;
    appKey: string;
    bounds: ComputerRect;
    inputPolicy: ComputerInputPolicy;
    capture: ComputerCaptureMode;
    /** Input actions left before the grant closes itself. */
    remainingBudget: number;
    /** Session that owns the grant; a second session is refused, not queued. */
    sessionId: string;
    createdAt: string;
    expiresAt: string;
    state: "active" | "revoked" | "expired";
};

/** A single host-owned binding, independent of the default conversation model. */
type ImageGenerationBinding = {
    providerId: string;
    modelId: string;
};

declare const COMMAND_SHELL_IDS: readonly ["windows-powershell", "windows-pwsh", "cmd", "git-bash", "bash"];
type CommandShellId = (typeof COMMAND_SHELL_IDS)[number];
declare const COMMAND_SHELL_DIALECTS: readonly ["powershell", "cmd", "posix"];
type CommandShellDialect = (typeof COMMAND_SHELL_DIALECTS)[number];
type CommandShellOption = {
    id: CommandShellId;
    label: string;
    dialect: CommandShellDialect;
    available: boolean;
    isDefault: boolean;
};
type CommandShellCatalog = {
    configuredId: CommandShellId | null;
    effective: CommandShellOption | null;
    fallback: boolean;
    choices: CommandShellOption[];
};

declare const KEYBOARD_SHORTCUT_IDS: readonly ["navigateBack", "navigateForward", "newTask", "openProject", "openSettings", "openSearch", "findInChat", "openCommandPalette", "openPluginLauncher", "toggleSidebar", "openWorkPanel", "toggleSessionContext", "abort", "toggleWindow", "resetZoom", "zoomIn", "zoomOut", "toggleFullScreen", "voiceToggle", "voiceCancel"];
type KeyboardShortcutId = (typeof KEYBOARD_SHORTCUT_IDS)[number];
type KeybindingOverrides = Partial<Record<KeyboardShortcutId, string | null>>;

/**
 * User-configurable outbound proxy (D340 / ADR 0177).
 *
 * Pure parse/validate helpers shared by the renderer, Electron main, and the
 * agent sidecar. Applying a proxy to Chromium sessions, process env, or
 * undici lives in the process that owns those surfaces.
 */
declare const NETWORK_PROXY_MODES: readonly ["system", "direct", "custom"];
type NetworkProxyMode = (typeof NETWORK_PROXY_MODES)[number];
type NetworkProxySettings = {
    mode: NetworkProxyMode;
    /**
     * Canonical proxy URL. Required when `mode` is `custom`.
     *
     * System and Direct keep it too: `mode` decides what is in effect, and the
     * URL the user configured is remembered so the Custom control restores their
     * proxy instead of the built-in default (issue #1541). Nothing applies it
     * while another mode is selected.
     */
    url?: string;
    /**
     * Comma-separated bypass list. Absent uses
     * {@link DEFAULT_NETWORK_PROXY_BYPASS} for custom mode, and kept across
     * modes like `url`.
     */
    bypass?: string;
};

/**
 * Trust policy for the network endpoints a user enters themselves.
 *
 * Address judgement lives in `public-network.ts`, which answers "is this
 * address public?". This module answers the separate question the app asks
 * before it applies that judgement: "how much does this app trust the endpoints
 * the user typed?".
 *
 * Endpoints the user typed — a model base URL, an MCP server, a market source,
 * a git remote, a WebDAV root — are that person's own choice, so the relaxed
 * mode treats loopback and LAN addresses as reachable, allows plain `http`, and
 * tolerates a transparent proxy's fake-IP answers. Content the app did not
 * receive from the user — a registry record, a market catalog body, an HTTP
 * redirect target — keeps the strict public-network policy in either mode,
 * because that is where the SSRF risk lives.
 */
declare const NETWORK_POLICY_MODES: readonly ["relaxed", "strict"];
type NetworkPolicyMode = (typeof NETWORK_POLICY_MODES)[number];
/** `settings.networkPolicy`. */
type NetworkPolicySettings = {
    /**
     * `relaxed` is the default: an endpoint the user typed may be a loopback or
     * LAN address, plain `http` is usable, and a TUN proxy's fake-IP answers are
     * tolerated. `strict` keeps the public-HTTPS-only boundary for those endpoints
     * too.
     */
    mode?: NetworkPolicyMode;
    /**
     * Set once the app has told the user that a plaintext hop to their own LAN is
     * in use. The notice is informational; the mode stays what it was.
     */
    insecureNoticeAcknowledged?: boolean;
};

type ContextStrategyDescriptor = {
    id: string;
    name: string;
    description?: string;
    apiVersion: 1;
};
type TrustedExtensionDiagnosticKind = "load_error" | "factory_error" | "unsupported_api" | "stub_symbol" | "rejected_registration" | "handler_error" | "handler_timeout";
type TrustedExtensionDiagnostic = {
    extensionId: string;
    kind: TrustedExtensionDiagnosticKind;
    message: string;
    /** API member, event name, tool name, or command name the diagnostic is about. */
    member?: string;
    /** How many times the same (extension, kind, member) triple fired. */
    count: number;
    /** Stack of the first occurrence, when the source threw. */
    stack?: string;
};

/**
 * Activation scope: where an extension is allowed to run.
 *
 * Plugins, user MCP servers and user skills all answer the same two questions —
 * is it on at all, and does it apply to the project in front of me. Keeping one
 * shape for both answers means the three kinds share a single control in the UI,
 * a single filter in Electron main and a single serialized form in host-core.
 *
 * `enabled` is the master switch and lives next to the scope on each record, so
 * turning an extension off never loses the project list it was scoped to.
 */
type ActivationMode = "global" | "projects";
type ActivationScope = {
    mode: ActivationMode;
    /**
     * Absolute project paths this extension is limited to. Only read when
     * `mode === "projects"`; kept when the mode changes so toggling back restores
     * the previous selection.
     */
    projects: string[];
};

/**
 * Legacy persisted marketplace-source values. The application ignores these
 * values and always uses the official plugin center, but the union remains so
 * existing settings can be read without a schema migration.
 */
type PluginMarketSource = "official" | "github" | "mirror" | "custom";
type PluginUpdateInfo = {
    version: string;
    changelog?: string;
    shasum: string;
    url: string;
    permissionDiff?: string[];
};
/**
 * Trust tier the host is willing to render for a catalog entry.
 *
 * Issued by the plugin center, never asserted by a publisher: the host
 * downgrades a `verified` claim from any source other than the configured
 * official one, and renders an unrecognised tier as `unknown` (ADR 0102).
 */
type MarketTrust = "verified" | "community" | "unknown";
/**
 * Source pin recorded for a published version.
 *
 * Evidence for a human decision before install, not an integrity control — it
 * is only as trustworthy as the catalog it came from, and the checksum stays
 * the mechanism that decides whether bytes are accepted.
 */
type MarketProvenance = {
    /** Canonical https URL of the publisher's own repository. */
    sourceRepository: string;
    /** `refs/tags/<tag>` or a 40-hex commit, as submitted. */
    sourceRef?: string;
    /** Resolved 40-hex commit the artifact was built from. */
    sourceCommit?: string;
    /** Plugin directory inside that repository. */
    sourcePath?: string;
    builder?: string;
    builtAt?: string;
};
/** Publish verdict issued by the center's policy evaluator. */
type MarketReview = {
    decision?: string;
    risk?: string;
    policyVersion?: string;
    reviewedAt?: string;
};
/** Distribution-side withdrawal of the exact version installed here. */
type PluginYankNotice = {
    version: string;
    reason?: string;
};
type PluginMarketplaceMeta = {
    providerId: string;
    shasum?: string;
    publisherId?: string;
    /** Trust tier accepted at install time, kept for later display. */
    trust?: MarketTrust;
    /** Source pin of the installed version, when the catalog carried one. */
    provenance?: MarketProvenance;
};
type PluginUiMeta = {
    panel?: string;
    width?: number;
    height?: number;
    title?: string | PluginLocalizedString;
    /**
     * Panel placement. `"panel"` (default) keeps the host-owned 46px drag band
     * and its three-control capsule. `"widget"` is a transparent, frameless
     * floating surface with neither, sized from the inside: the page owns its
     * whole rectangle and drags the window through a host-provided drag map.
     */
    shape?: "panel" | "widget";
    /** Floating widget placement only: keep the surface above other windows. */
    alwaysOnTop?: boolean;
    /** Overrides the per-shape default: panels are resizable, widgets are not. */
    resizable?: boolean;
};
/**
 * A development plugin waiting for its permission review.
 *
 * Choosing a folder is a request, not consent: the host answers with what the
 * folder declares and loads nothing until the user accepts it. `kind` is
 * `"load"` for a folder or scaffold that is not registered yet, and `"reload"`
 * for a plugin already loaded whose manifest now asks for more than the
 * approval it is running under.
 */
type PluginPermissionReview = {
    kind: "load" | "reload";
    /** Absolute path of the plugin folder being reviewed. */
    path: string;
    id: string;
    name: string;
    version?: string;
    /** Every permission the manifest declares. */
    permissions: string[];
    /**
     * What is beyond the current approval: new permission names, and widened file
     * scopes rendered as `fs.<mode>…` entries. Empty for a first load.
     */
    addedPermissions: string[];
};
/** Where the host offers a plugin view (`contributes.views[].placement`). */
type PluginViewPlacement = "workPanel" | "sidebar";
/** How many live instances of a plugin view exist (`contributes.views[].scope`). */
type PluginViewScope = "global" | "project" | "session";
/**
 * One plugin-contributed view, resolved for the current window.
 *
 * The renderer never reads a manifest: the main process resolves the localized
 * title against the active locale, filters by permission, activation scope, and
 * entry existence, and hands over only what the panel menu has to draw. `icon`
 * is a token from the SDK's closed list, not plugin markup. Split the list with
 * `workPanelViews` / `sidebarViews` rather than filtering `placement` inline.
 */
type PluginViewMeta = {
    pluginId: string;
    /** Plugin-local view id from `contributes.views[].id`. */
    viewId: string;
    /** `<pluginId>/<viewId>` — the work panel tab's resource string. */
    ref: string;
    /** Already resolved against the host locale. */
    title: string;
    /** Owning plugin's display name, for tooltips and disambiguation. */
    pluginName: string;
    icon?: string;
    order: number;
    acceptsTranscriptSelection?: boolean;
    /** Optional sibling work-panel view for this sidebar shortcut in a local chat. */
    dockTarget?: string;
    /** `"sidebar"` views are full pages opened from the sidebar, not work panel tabs. */
    placement: PluginViewPlacement;
    /** Initial work-panel presentation. */
    layout?: "focus" | "wideSplit" | "split";
    sidebarEntry?: boolean;
    /** One live instance for the app, per project, or per conversation. */
    scope: PluginViewScope;
};
/** A validated data-only group for the current local session and read generation. */
type ContextCardGroup = {
    pluginId: string;
    id: string;
    title: string;
    previewCount: number;
    layout?: "inlineList";
    maxVisibleRows?: number;
    rowStyle?: "compact" | "collaboration" | "fileChange" | "activity" | "checklist" | "keyValue";
    items: {
        id: string;
        title: string;
        detail?: string;
        status?: string;
        onSelect?: string;
        additions?: number;
        deletions?: number;
        value?: string;
    }[];
    onAction?: string;
    generation: string;
};
/** A user-invoked text action available beside the Composer controls. */
type PluginComposerTransformMeta = {
    pluginId: string;
    pluginName: string;
    id: string;
    title: string;
    undoTitle: string;
};
/**
 * An API-key provider a loaded plugin has made available in Add Service.
 * The host resolves the category for the active locale and returns no runtime
 * code or credentials; the row itself remains host-owned.
 */
type PluginProviderCatalogMeta = {
    pluginId: string;
    /** Host provider row id: `plugin:<pluginId>:<contributionId>`. */
    providerId: string;
    pluginName: string;
    category: string;
    /** Optional one-sentence introduction, resolved for the active app locale. */
    description?: string;
};
/** A data-only scenic Settings destination rendered by the host React tree. */
type PluginScenicThemesDestinationMeta = {
    pluginId: string;
    destinationId: string;
    ref: string;
    label: string;
    description: string;
    pluginName: string;
    icon: "palette";
    keywords: string[];
    themes: PluginScenicThemeCardMeta[];
};
/** One host-validated preview card belonging to a scenic destination. */
type PluginScenicThemeCardMeta = {
    themeId: string;
    label: string;
    description: string;
    previewUrl: string;
    blur: number;
    blurDefault: number;
};
/**
 * Which files one file mode may touch, straight from `manifest.fs`. Declared
 * here rather than imported from the plugin SDK because this package sits under
 * it: the SDK owns the matching and the host owns the enforcement, while this is
 * only the shape that reaches the UI so a user can see what they granted.
 */
type PluginFsRule = {
    /** `workspace` unless the plugin asks the user to point at a directory. */
    root?: "workspace" | "userSelected";
    /** Globs relative to the root. Empty means "nothing without confirmation". */
    scope?: string[];
    /** Delete only: files the plugin wrote itself, which need no scope. */
    own?: boolean;
};
type PluginFsPolicy = {
    read?: PluginFsRule;
    write?: PluginFsRule;
    delete?: PluginFsRule;
};
/** Localized plugin labels match the desktop shell's supported locales. */
type PluginLocalizedString = {
    en: string;
    "zh-CN": string;
};
type PluginCapability = "panel" | "views" | "commands" | "tools" | "skills" | "themes" | "mcp" | "services" | "bus"
/** `contributes.agentExtensions`: ExtensionAPI modules in the agent process. */
 | "agentExtension"
/** `contributes.experts`: Session Experts with private tools/MCP/skills and turn checks. */
 | "experts"
/** `manifest.renderer`: the plugin ships a renderer slot entry (`docs/plugin-plan/ui/`). */
 | "rendererUi"
/** A plugin contributes explicit Composer text actions. */
 | "composerTransform";
/**
 * A loaded plugin's renderer extension as the renderer host sees it
 * (`docs/plugin-plan/ui/`). The main process builds it from the live load, so
 * it never outlives the plugin: unload, crash, or a revoked permission drops
 * it from the next plugin list.
 */
type PluginRendererDescriptor = {
    activateOn?: {
        slot: "toolCard" | "blockRenderer" | "composerTrigger";
        key: string;
    }[];
    /** Renderer module path relative to the plugin root. */
    entry: string;
    /**
     * Load generation. Every load of the plugin gets a new one, and module URLs
     * carry it (`plugin-renderer://<id>/g<generation>/<entry>`), so a reload
     * evaluates fresh modules instead of the ES module cache's stale copy and a
     * stale generation is refused outright.
     */
    generation: number;
    /** `manifest.rendererActions`: the outbound actions dispatch accepts. */
    actions: string[];
    /** `manifest.rendererCallMethods`: the `plugin.call` method whitelist. */
    callMethods: string[];
    /**
     * Bare `contributes.agentTools[].name`s. A `toolCard` registration must
     * name one of these; the card then serves only that tool's calls.
     */
    tools: string[];
};
type PluginSettingType = "string" | "number" | "boolean" | "select" | "json" | "shortcut";
type PluginSettingOption = {
    label: string;
    value: string | number | boolean;
};
/** Declarative setting rendered by the installed-plugin settings surface. */
type PluginSettingDefinition = {
    key: string;
    title: string;
    description?: string;
    type: PluginSettingType;
    default?: unknown;
    enum?: PluginSettingOption[];
    /** Shortcut settings invoke this plugin command in the app window. */
    command?: string;
    /** The first shortcut scope; global registration is intentionally not supported. */
    scope?: "plugin";
    /** Resolved private value, returned only to the owning plugin settings UI. */
    value?: unknown;
};
/** A theme contributed by a loaded plugin, with its sanitized CSS payload. */
type PluginTheme = {
    /** `plugin:<pluginId>:<themeId>`; matches `AppSettings.theme`. */
    id: `plugin:${string}`;
    pluginId: string;
    themeId: string;
    label: string;
    /** Palette the overrides layer on; drives the `data-theme` attribute. */
    base: "light" | "dark";
    css: string;
    /** Host-generated, manifest-validated variable layer for this theme only. */
    variablesCss?: string;
    /**
     * Native window background for this theme, per resolved palette, as
     * `#rrggbb` or `#rrggbbaa`. Absent unless the providing plugin declared it
     * and holds `ui.window.appearance` (ADR 0248).
     */
    windowBackground?: {
        light?: string;
        dark?: string;
    };
    /** Validated `contributes.windowAppearance.cornerRadius`, in DIP. */
    windowCornerRadius?: number;
};
type PluginServiceState = "starting" | "running" | "stopped" | "failed";
/** Supervision state of one resident plugin service (spec 07 §5). */
type PluginServiceStatus = {
    pluginId: string;
    serviceId: string;
    label: string;
    state: PluginServiceState;
    /** Host-process restarts this service survived since it was last started. */
    restarts: number;
    /** Why the service is `failed`. */
    message?: string;
    updatedAt: number;
};
type HostUiSlot = {
    id: string;
    slot: "userAction" | "assistantAction" | "composerControl";
    position: "left" | "right";
    title: string | PluginLocalizedString;
    order?: number;
    command?: string;
    items?: {
        title: string | PluginLocalizedString;
        command: string;
    }[];
    tone?: "neutral" | "success" | "warning" | "error";
};
type PluginSummary = {
    uiSlots?: HostUiSlot[];
    id: string;
    name: string;
    version: string;
    enabled: boolean;
    /** Where the plugin is allowed to run; absent records predate scopes. */
    scope?: ActivationScope;
    source: "builtin" | "installed" | "dev" | "marketplace";
    /**
     * True while this application build ships the plugin from
     * `resources/plugins`. A bundled plugin cannot be uninstalled, but it can be
     * updated, and this flag follows that update (ADR 0241).
     */
    bundled?: boolean;
    status: "ready" | "error" | "disabled" | "load_error";
    errorMessage?: string;
    permissions: string[];
    path?: string;
    /** Derived from the manifest by the host: which contribution kinds exist. */
    capabilities?: PluginCapability[];
    /**
     * Present only while the plugin is loaded, holds `renderer.extension`, and
     * declares `manifest.renderer`: everything the renderer host needs to load
     * the plugin's slot module and gate what it registers and dispatches.
     */
    renderer?: PluginRendererDescriptor;
    description?: string;
    author?: string;
    installedAt?: string;
    updatedAt?: string;
    marketplace?: PluginMarketplaceMeta;
    autoUpdate?: boolean;
    updateAvailable?: PluginUpdateInfo;
    /**
     * Set when the catalog withdrew the exact version installed here. The host
     * surfaces it and leaves the plugin running; withdrawal is a distribution
     * signal, not consent to disable working software.
     */
    yanked?: PluginYankNotice;
    ui?: PluginUiMeta;
    /** Declared file scope, so the page can show it next to the permissions. */
    fs?: PluginFsPolicy;
    settings?: PluginSettingDefinition[];
    /** Present while the plugin is loaded and its transform permission is granted. */
    composerTransforms?: PluginComposerTransformMeta[];
    /** A live manifest opt-in. Only affects host-rendered rows in the plugin's activation scope. */
    sessionCollaborationSidebar?: true;
    /** Live state of the plugin's `contributes.agentExtensions` modules, from
     * the most recent session that loaded them (spec 07-plugins/16 §11). */
    agentExtension?: PluginAgentExtensionStatus;
    contextStrategies?: ContextStrategyDescriptor[];
};
/** What the agent process reported for one plugin's ExtensionAPI modules. */
type PluginAgentExtensionStatus = {
    /** `enabled` until a session loads the modules in this app run. */
    state: "enabled" | "loaded" | "error";
    toolNames: string[];
    commandNames: string[];
    /** Custom agents the modules registered through `registerAgent` /
     * `registerProvider` (spec 07-plugins/16 §5). */
    agentNames: string[];
    diagnostics: TrustedExtensionDiagnostic[];
};
/** One mirror an install tried, and what it answered. */
type PluginInstallMirror = {
    source: string;
    url: string;
    error?: string | null;
};
/**
 * What an install is doing, reported while it runs.
 *
 * The install is a single request, so without these the interface has nothing
 * to show between the click and the answer. `error` is set on the report that
 * ends a failed install; `receivedBytes`/`totalBytes` are a progress pair and
 * `totalBytes` is 0 when nothing announced a size.
 */
type PluginInstallProgress = {
    pluginId: string;
    version: string;
    phase: "resolve" | "download" | "verify" | "install" | "enable";
    source?: string | null;
    attempt?: number;
    attempts?: number;
    receivedBytes?: number;
    totalBytes?: number;
    tried?: PluginInstallMirror[];
    error?: string | null;
};

/** Host speech capability bindings. Protocol ids are open strings. */
declare const SPEECH_ROLES: readonly ["transcribe", "synthesize"];
type SpeechRole = (typeof SPEECH_ROLES)[number];
type SpeechBinding = {
    providerId: string;
    modelId: string;
    protocol: string;
    voice?: string;
    format?: string;
    /** Optional path under the provider base URL. */
    path?: string;
    extra?: Record<string, string>;
};
type SpeechSettings = {
    transcribe?: SpeechBinding;
    synthesize?: SpeechBinding;
};
type SpeechProtocolInfo = {
    id: string;
    label: string;
    roles: SpeechRole[];
    source: "builtin" | "plugin";
    pluginId?: string;
};
type SpeechRoleStatus = {
    configured: boolean;
    available: boolean;
    providerId?: string;
    modelId?: string;
    protocol?: string;
};
type SpeechStatus = {
    transcribe: SpeechRoleStatus;
    synthesize: SpeechRoleStatus;
    protocols: SpeechProtocolInfo[];
};

/** Shared public types grouped by the owning application domain. */

/** User-selected update behavior; unsupported installers remain manual. */
type UpdatePreference = "automatic" | "manual";
/**
 * Release channel the updater follows:
 *  - stable: GitHub's latest published release only
 *  - beta: the newest published release, prereleases included (#2846)
 */
type UpdateChannel = "stable" | "beta";
/**
 * Effective update delivery on this install:
 *  - in-app: electron-updater downloads and installs
 *  - manual: detect versions and link to the releases page
 *  - disabled: development / unpackaged build
 */
type UpdateMode = "in-app" | "manual" | "disabled";
type UpdateStatus = "idle" | "checking" | "available" | "up-to-date" | "downloading" | "downloaded" | "error";
/** Snapshot pushed on the `updatesState` event and returned by updates IPC. */
type UpdateState = {
    mode: UpdateMode;
    preference: UpdatePreference;
    defaultPreference: UpdatePreference;
    automaticSupported: boolean;
    /** Channel the current discovery follows. */
    channel: UpdateChannel;
    /** Manual-mode banner is shown once for each discovered version. */
    manualReminder?: boolean;
    status: UpdateStatus;
    currentVersion: string;
    availableVersion?: string;
    /**
     * Localized product highlights for `availableVersion` from the shipped-locale
     * in-app changelog. Plain text (bullet lines); absent when the version has
     * no catalog entry. Main selects the locale — the renderer never supplies
     * a feed or remote notes URL (ADR 0022 / D164).
     */
    releaseNotes?: string;
    /** 0-100 while status is "downloading". */
    progressPercent?: number;
    error?: string;
    /** True when the transition came from a user-initiated check. */
    manual?: boolean;
    /**
     * True when the user dismissed the notice for `availableVersion`. Stays
     * dismissed across restarts until a newer version is detected (#1317).
     */
    dismissed?: boolean;
    releasesUrl: string;
};
type ScheduledTaskCadence = "manual" | "hourly" | "interval" | "daily" | "weekly";
type ScheduledTaskSchedule = {
    hour: number;
    minute: number;
    /** Legacy single day, Monday = 0. Used when weekdays is absent. */
    weekday: number;
    /** Selected days, Monday = 0. When present, must be nonempty and unique. */
    weekdays?: number[];
    /**
     * Elapsed minutes between runs of an `interval` task. That cadence requires
     * it and no other cadence reads it, so switching back to a calendar keeps
     * the value for the way back. 5–1440, mirroring `INTERVAL_MIN_MINUTES` and
     * `INTERVAL_MAX_MINUTES` in `crates/host-core/src/scheduled/timing.rs`.
     */
    intervalMinutes?: number;
};
type ScheduledTaskRun = {
    id: string;
    taskId: string;
    sessionId: string | null;
    status: "running" | "completed" | "aborted" | "error";
    errorCode: string | null;
    startedAt: string;
    endedAt: string | null;
};
/** How a scheduled run relates to the task's conversations. */
type ScheduledSessionMode = "perRun" | "reuse";
type ScheduledTask = {
    id: string;
    title: string;
    prompt: string;
    cadence: ScheduledTaskCadence;
    mode: Mode$1;
    enabled: boolean;
    createdAt: string;
    updatedAt: string;
    lastRunAt?: string;
    schedule?: ScheduledTaskSchedule | null;
    nextRunAt?: string;
    workspacePath?: string;
    /** Explicit task-owned execution settings. Missing fields preserve legacy behavior. */
    permissionMode?: GlobalPermissionMode;
    thinkingLevel?: SessionThinkingLevel;
    /**
     * Whether each run opens its own conversation (`perRun`, the default) or
     * continues the conversation its previous run used (`reuse`).
     */
    sessionMode?: ScheduledSessionMode;
    /**
     * Optional existing conversation id a `reuse` task writes into instead of
     * opening a scheduler-owned conversation.
     */
    targetSessionId?: string;
    providerId?: string;
    modelId?: string;
};

/** Public, secret-free contracts for the app-owned real-time voice feature. */

declare const LIVE_ADAPTER_IDS: readonly ["codex-live", "gemini-live", "openai-realtime"];
type LiveAdapterId = (typeof LIVE_ADAPTER_IDS)[number];
type LiveRealtimeWireProfile = "realtime-ga" | "realtime-compat-v1";
/** Main-owned, call-scoped work target. It carries no authority by itself. */
type LiveWorkBinding = {
    workSessionId: string;
    workBindingRevision: number;
    label: string;
    sessionSource?: SessionSource;
    contextEnabled: boolean;
};
type LiveWorkSelectionOption = {
    selectionRef: string;
    kind: "project" | "session";
    action: "none" | "open" | "select" | "create";
    sessionSource?: SessionSource;
    label: string;
    duplicateLabel?: boolean;
};
type LiveWorkFeedback = {
    feedbackId: string;
    callId: string;
    workBindingRevision: number;
    operationId?: string;
    kind: "receipt" | "admission" | "clarification" | "status" | "result" | "interaction-required";
    delivery: "context-only" | "speak-when-idle";
    content: string;
};
type LiveBinding = {
    id: string;
    adapterId: "codex-live";
    providerId: string;
    voice: string;
} | {
    id: string;
    adapterId: "gemini-live";
    providerId: string;
    modelId: string;
    voice: string;
} | {
    id: string;
    adapterId: "openai-realtime";
    providerId: string;
    modelId: string;
    voice: string;
    wireProfile: LiveRealtimeWireProfile;
};
type LiveVoiceSettings = {
    enabled: boolean;
    selectedBindingId?: string;
    bindings: LiveBinding[];
};
type LivePhase = "idle" | "preparing" | "acquiring-mic" | "negotiating" | "connecting" | "connected" | "reconnecting" | "closing" | "ended" | "failed";
type LiveEndReason = "user-ended" | "user-cancelled-start" | "window-hidden" | "window-navigated" | "renderer-gone" | "app-suspended" | "app-quit" | "provider-invalidated" | "disabled" | "timeout" | "network-error" | "protocol-error" | "audio-backpressure" | "media-release-unconfirmed";
type LiveError = {
    code: string;
    stage?: string;
    retriable: boolean;
};
type LiveTranscriptSegment = {
    id: string;
    role: "user" | "assistant" | "system";
    text: string;
    final: boolean;
    timestamp: number;
};
type LiveCallView = {
    callId: string;
    revision: number;
    bindingId: string;
    adapterId: LiveAdapterId;
    phase: LivePhase;
    muted: boolean;
    microphoneActive: boolean;
    userSpeaking: boolean;
    assistantSpeaking: boolean;
    connectedAt?: string;
    playbackBlocked?: boolean;
    mediaRelease?: "pending" | "confirmed" | "unconfirmed";
    error?: LiveError;
    notice?: LiveError;
    workBinding?: LiveWorkBinding;
    workOperations?: LiveWorkOperationView[];
};
type LiveWorkStopOperationResult = {
    status: "requested" | "already-terminal" | "stale-target" | "unsupported" | "unknown";
    message?: string;
};
type LiveWorkCancelQueuedOperationResult = {
    status: "canceled" | "already-delivered" | "not-found" | "unsupported" | "unknown" | "stale-target";
};
type LiveWorkOperationView = {
    operationId: string;
    workSessionId?: string;
    workSessionLabel?: string;
    sessionSource?: SessionSource;
    admission: "received" | "reviewing" | "dispatching" | "accepted" | "rejected" | "unknown" | "withdrawn";
    execution: "not-started" | "queued" | "running" | "waiting-permission" | "waiting-input" | "unknown" | "completed" | "failed" | "interrupted" | "canceled";
    failureCode?: "classifier-invalid" | "classifier-timeout" | "caller-withdrawn" | "receipt-undelivered" | "scope-changed" | "host-rejected" | "dispatch-unknown";
    summary?: string;
    resultSummary?: string;
    resultState?: "pending" | "available" | "unavailable";
    turnId?: string;
    targetTurnId?: string;
    queueEntryId?: string;
    selections?: LiveWorkSelectionOption[];
    feedbackStatus?: "pending" | "sent" | "context-only" | "undelivered";
};
type LiveBindingReadiness = {
    bindingId: string;
    adapterId: LiveAdapterId;
    configured: boolean;
    credentialsPresent: boolean;
    selectable: boolean;
    reason?: "disabled" | "missing-provider" | "missing-credentials" | "wrong-auth-kind" | "unsupported-adapter" | "invalid-settings";
    providerLabel?: string;
};
type LiveStatus = {
    enabled: boolean;
    settingsRevision: number;
    selectedBindingId?: string;
    bindings: LiveBindingReadiness[];
    call: LiveCallView | null;
};
type LivePreparedCall = {
    callId: string;
    requestId: string;
    bindingId: string;
    adapterId: LiveAdapterId;
    inputSampleRate: 16000 | 24000;
    outputSampleRate: 24000;
    initialMuted: boolean;
    revision: number;
} & ({
    mediaKind: "webrtc";
} | {
    mediaKind: "pcm";
    portNonce: string;
});
type LiveConnectResult = {
    answerSdp?: string;
    revision: number;
};
type LiveProviderReceipt = {
    status: "received";
    operationId: string;
    providerRequestId: string;
    execution: "not_started";
} | {
    status: "rejected";
    providerRequestId: string;
    code: string;
};
type LiveControlEvent = {
    callId: string;
    kind: "release-media";
} | {
    callId: string;
    kind: "reject-delegation";
    actionId: string;
    delegationId: string;
    reason: "EXECUTION_NOT_CONNECTED";
} | {
    callId: string;
    kind: "work-receipt";
    actionId: string;
    delegationId: string;
    receipt: LiveProviderReceipt;
} | {
    callId: string;
    kind: "work-navigation";
    actionId: string;
    sessionId: string;
} | {
    callId: string;
    kind: "work-feedback";
    actionId: string;
    delegationId: string;
    feedback: LiveWorkFeedback;
} | {
    callId: string;
    kind: "playback-reset";
    playbackEpoch: number;
};
type LiveTranscriptEvent = {
    callId: string;
    segment: LiveTranscriptSegment;
};

type ThemePreference = "system" | "light" | "dark" | `plugin:${string}`;
/**
 * What a TypeSafe key check answered.
 *
 * `ok` means the classifier answered this key at its own address. A refusal
 * carries the HTTP `status` and `message` when TypeSafe sent one; `message` is
 * provider text with the key already redacted.
 */
type JevKeyCheckResult = {
    ok: boolean;
    status?: number;
    message?: string;
};
type TranscriptDisplayMode = "command-first" | "fully-folded";
/**
 * How subagents are presented in the transcript (issue #2549).
 *
 * - `transcript` (default, "Topology"): each fan-out is a main-agent card
 *   linked to one node per delegate.
 * - `rows` ("Single rows"): each delegation is its own card with the
 *   delegate's avatar, live status, model and description. Selecting it
 *   opens the delegate's Work panel record.
 *
 * The retired `bar` value (an avatar row above the composer) is still read
 * as `rows`, its closest transcript presentation, without rewriting the
 * stored value. Tool history, lifecycle rows and Work panel records are the
 * same in both styles.
 *
 * Presentation only: neither value changes what a delegate does or what the
 * host executes.
 */
type SubagentStyle = "transcript" | "rows";
/**
 * Preferences for the user-supplied boot animation (D679 / ADR 0338).
 *
 * The file itself is never named here — it is discovered in
 * `<dataDir>/startup/` — so these are only the two choices discovery cannot
 * make: whether to play what it found, and whether a fast boot may cut the
 * playback short.
 */
type StartupAnimationSettings = {
    /** `false` ignores a present file. Absent means play it. */
    enabled?: boolean;
    /**
     * End the animation as soon as the shell has its initial state, instead of
     * letting the video reach its last frame. Absent and `false` play it out,
     * which is the shipped behavior.
     */
    skipWhenReady?: boolean;
};
type AppSettings = {
    imageGeneration?: ImageGenerationBinding | null;
    /** All models marked for image generation; absent falls back to imageGeneration. */
    imageGenerationModels?: ImageGenerationBinding[] | null;
    defaultProviderId?: string;
    defaultModelId?: string;
    /** Per-install update behavior; absent uses the package's safe default. */
    updatePreference?: UpdatePreference;
    /** Release channel the updater follows; absent follows stable. */
    updateChannel?: UpdateChannel;
    /** Last manually announced release; kept local to avoid repeating notices. */
    lastNotifiedUpdateVersion?: string;
    /** Host speech bindings. Absent means voice actions stay disabled. */
    speech?: SpeechSettings;
    /** App-owned real-time voice bindings; separate from local dictation. */
    liveVoice?: LiveVoiceSettings;
    /** Granted native application control (ADR 0342); off and unbound by default. */
    computerUse?: ComputerUseSettings;
    defaultMode: Mode$1;
    /** Extra retry conditions per provider. Absent or empty preserves the default policy. */
    providerRetryRules?: ProviderRetryRule[];
    /**
     * Keep retryable provider/network failures retrying until the request succeeds.
     * Absent and false use the bounded ten-retry policy.
     */
    infiniteProviderRetry?: boolean;
    /** Opt-in local background result delivery; absent means disabled. */
    backgroundJobContinuationEnabled?: boolean;
    /** Allow Agent mode to call TypeSafe Jev for explicit structured classifications. */
    jevEnabled?: boolean;
    /**
     * Offer the sandboxed `codemode` tool in Agent mode (ADR
     * codemode-sandbox-boundary). Off when absent.
     */
    codemodeEnabled?: boolean;
    /** Prevent idle system sleep while this desktop app runs; off when absent. */
    keepAwakeWhileRunning?: boolean;
    foregroundCacheWarmingEnabled?: boolean;
    /** Configured command shell for the agent Bash protocol tool. */
    defaultCommandShell?: CommandShellId;
    /** @deprecated Retained for one-time migration into pi.prompt-enhancement. */
    promptEnhancementCustomTemplate?: boolean;
    /** @deprecated Retained for one-time migration into pi.prompt-enhancement. */
    promptEnhancementUserTemplate?: string;
    /** @deprecated Retained for one-time migration into pi.prompt-enhancement. */
    promptEnhancementProviderId?: string;
    /** @deprecated Retained for one-time migration into pi.prompt-enhancement. */
    promptEnhancementModelId?: string;
    /** @deprecated Retained for one-time migration into pi.prompt-enhancement. */
    promptEnhancementThinkingLevel?: ThinkingLevel;
    defaultPermissionMode?: GlobalPermissionMode;
    theme: ThemePreference;
    /**
     * macOS only: keep the native `sidebar` vibrancy material behind a
     * transparent window surface. This is the shipped look, so absent and `true`
     * both mean translucent; `false` paints an opaque surface, which keeps the
     * window out of WindowServer's per-frame recomposition path (#1064) at the
     * cost of the desktop blur. Other platforms ignore it. Electron fixes
     * `transparent` when the window is created, so a change applies on the next
     * launch.
     */
    macosWindowTranslucency?: boolean;
    /**
     * User-supplied boot animation played from `<dataDir>/startup/` (D679).
     *
     * Absent means the feature is on but dormant: with no file in that directory
     * the boot surface stays the brand splash, which is why no field here has to
     * be written for an existing installation to behave as it always did.
     */
    startupAnimation?: StartupAnimationSettings;
    /** UI language; `auto` (and absent) follows the OS locale. */
    language?: "auto" | "en" | "zh-CN" | "zh-TW" | "tr" | "de" | "es" | "fr" | "ko" | "pt-BR";
    /**
     * Global UI font stack (CSS `font-family` value). Absent means the built-in
     * token stack; bundled open-source families and installed system families
     * are offered by the settings picker.
     */
    fontFamily?: string;
    /**
     * Transcript / markdown reply font stack (CSS `font-family` value) applied
     * to `--font-reply`. Absent and `""` both mean the built-in body stack —
     * system sans plus an explicit CJK tier — which is independent of
     * `fontFamily`, so choosing an interface font never changes the transcript.
     */
    replyFontFamily?: string;
    /**
     * Code/monospace font stack (CSS `font-family` value) applied to
     * `--font-mono`, independent of `fontFamily`, which styles the interface.
     * Absent and `""` both mean the bundled JetBrains Mono token stack, so a
     * stored value from an older build needs no migration.
     */
    codeFontFamily?: string;
    /**
     * Interface type scale (D343). `1` is the product `--text-*` ramp.
     * Absent means 1. Range 0.8–1.5 in 0.025 steps. Window zoom is independent.
     */
    fontScale?: number;
    /**
     * Reply type scale, applied only inside `.prose-chat`, the prompt message
     * bubbles, and the code inside them. Absent means 1 (the default ramp):
     * the reply axis is independent of `fontScale`. A document written before
     * `typographyAxesVersion` that stored only `fontScale` reads with its reply
     * scale pinned to that value once, so its transcript keeps the size it
     * already showed.
     */
    fontScaleReply?: number;
    /**
     * Typography axes this settings document was written with. This build
     * writes `2` (`TYPOGRAPHY_AXES_VERSION`): the reply scale is an independent
     * axis. Absent means the document predates that split, so
     * `normalizeSettings` pins the stored interface scale into `fontScaleReply`
     * once. Portable config sync carries the marker with the typography fields.
     */
    typographyAxesVersion?: number;
    /**
     * Show model reasoning in the transcript. Off keeps the live thinking
     * indicator visible and hides completed reasoning rows and excerpts; absent
     * falls back to the legacy `thinkingDisplayMode`. This is a presentation
     * preference only: it never changes model thinking levels, stored reasoning,
     * export, or execution, and it does not control turn-process folding.
     */
    showThinking?: boolean;
    /**
     * How the assistant turn's process is grouped in the transcript.
     *
     * - `command-first`: run rows stay standalone; other activity groups.
     * - `fully-folded`: the v0.20.0 layout; run rows join activity groups.
     *
     * Absent means `fully-folded`, preserving the released transcript layout.
     * This is presentation only and never changes tool execution or stored data.
     */
    transcriptDisplayMode?: TranscriptDisplayMode;
    /**
     * Fold reasoning that is no longer being generated (issue #2094).
     *
     * Only meaningful while `showThinking` renders reasoning rows. `false` keeps
     * every rendered Thinking row open; absent and `true` fold all of them except
     * the row the live turn is still streaming.
     */
    autoCollapseThinking?: boolean;
    /** Open the context card on entry to a local conversation. Missing means on. */
    sessionContextDefaultOpen?: boolean;
    /**
     * @deprecated Replaced by `transcriptDisplayMode`. Retained for persisted
     * settings and older clients; current rendering no longer reads it.
     */
    keepCommandsExpanded?: boolean;
    /**
     * @deprecated Retained for persisted-settings compatibility. New writes use
     * `showThinking`; this field is read only as a fallback when `showThinking`
     * is absent. An explicit `compact` hides reasoning; `detailed`, an unknown
     * value, or an absent field shows it.
     */
    thinkingDisplayMode?: "detailed" | "compact";
    /**
     * @deprecated Unreleased D343 px field. Reads migrate into `fontScale`
     * as `px / 14`; new writes persist `fontScale` instead.
     */
    fontSize?: number;
    enterToSend: boolean;
    /** Text length above which a plain-text paste becomes a session file reference. */
    largePasteThreshold?: number;
    /**
     * @deprecated No longer read. Compaction derives its budgets from the model
     * window instead of exposing knobs; persisted values are ignored so a
     * session disabled long ago is not stuck without a switch to re-enable it.
     */
    contextCompaction?: ContextCompactionSettings;
    contextStrategy?: string;
    /** User overrides for the shared application shortcut map. */
    keybindings?: KeybindingOverrides;
    /** Unlocks the devtools console (settings button, F12, macOS View menu). */
    developerMode?: boolean;
    /** @deprecated Retained for persisted settings compatibility; the marketplace always uses the official source. */
    pluginMarketSource?: PluginMarketSource;
    /** @deprecated Retained for persisted settings compatibility and ignored by the marketplace. */
    pluginMarketCustomUrl?: string;
    /**
     * Outbound proxy for app-owned HTTP (D340). Absent means System: Chromium
     * follows the OS proxy; Node sidecar traffic stays direct unless Custom
     * is set. See `network-proxy.ts`.
     */
    networkProxy?: NetworkProxySettings;
    /**
     * Trust policy for the network endpoints the user enters themselves: how a
     * user-supplied model base URL, MCP server, or market source is judged.
     * Absent means the defaults in `network-policy.ts`.
     */
    networkPolicy?: NetworkPolicySettings;
    /**
     * Preferred destination when clicking HTTP/HTTPS links in chat messages.
     * `workpanel`: Preview in the Work Panel browser tab (default).
     * `external`: Open directly in the system's default web browser.
     */
    linkOpenTarget?: LinkOpenTarget;
    /**
     * Which context figure the composer ring and its summary lead with (D398).
     * `remaining` (default, absent) counts down from 100%; `used` counts up.
     * Color thresholds always follow remaining capacity, so the warning state
     * does not change meaning with this preference.
     */
    contextUsageDisplay?: ContextUsageDisplay;
    /**
     * Preferred centered chat band width in CSS px (D439). Absent means 760.
     * The live band is `min(available pane, this value)` so a squeezed sidebar
     * or work panel compresses without rewriting the preference.
     */
    chatContentMaxWidth?: number;
    /**
     * Render inline interactive visualizations in the transcript (ADR
     * `gen-ui-inline-visualization`). Absent and false keep the feature off: the
     * system prompt carries no visualization directory, the
     * `pi-desktop/visualize` skill is withheld from the catalog and the `/` menu,
     * and an existing `::visualize` reference line is hidden without loading a
     * card. `true` opts in for local sessions; remote-host sessions stay without
     * it because their tools write on the remote machine.
     */
    inlineVisualizations?: boolean;
    /**
     * Subagent presentation; see `SubagentStyle`. An absent or unknown value
     * reads as `transcript` and a stored legacy `bar` reads as `rows`; reading
     * never persists either result.
     */
    subagentStyle?: SubagentStyle;
    /**
     * Prevent the display from sleeping while the app is running. Uses
     * Electron's `powerSaveBlocker` with `prevent-display-sleep` on all
     * platforms. Absent and false mean the system manages sleep normally.
     */
    preventScreenSleep?: boolean;
    sidebarRunningIndicators?: boolean;
    /** Count badge beside a project name. On unless explicitly disabled. */
    sidebarRunningBadge?: boolean;
    /**
     * Last-reply date shown at the right edge of session rows. Absent means
     * disabled, so a fresh install shows a clean sidebar until the user opts in.
     */
    sidebarSessionTime?: boolean;
    sessionAutoArchiveDays?: 7 | 14 | 30 | null;
    /**
     * Per-module visibility for the left sidebar. Every module is shown unless
     * its key is explicitly `false`, so an absent object keeps the released
     * layout. Settings stays reachable regardless: it has no key here.
     */
    sidebarModules?: SidebarModulePreferences;
    /** Voice input settings (D-voice-runtime). */
    voice?: VoiceInputSettings;
    onboardingDismissed: boolean;
};
type ChineseVariant = "simplified" | "traditional-taiwan" | "traditional-hong-kong";
type VoiceInputSettings = {
    enabled: boolean;
    /** Microphone device ID; null means system default. */
    deviceId: string | null;
    /** Language codes for recognition, e.g. ["zh", "en"]. */
    languages: string[];
    /** Chinese output variant. */
    chineseVariant: ChineseVariant;
    /** Catalog model ID. Empty string means no model selected yet. */
    modelId: string;
};
type LinkOpenTarget = "workpanel" | "external";
type ContextUsageDisplay = "remaining" | "used";
/**
 * Hideable sidebar modules. Child modules (a section's toolbar buttons) only
 * render while their parent section is visible.
 */
type SidebarModuleId = "newTask" | "scheduled" | "pluginMarket" | "pinnedSessions" | "sessions" | "sessionSort" | "newSession" | "projects" | "newProject" | "projectNewTask" | "buildVersion";
/** `false` hides a module; absent or `true` shows it. */
type SidebarModulePreferences = Partial<Record<SidebarModuleId, boolean>>;

/** Shared public types grouped by the owning application domain. */

/** The filesystem level that owns an agent capability. */
type AgentCapabilityLevel = "global" | "project";
/** Transport of an MCP server the user configured themselves. */
type McpTransport = "stdio" | "http";
/**
 * An MCP server the user added directly, without a plugin around it.
 *
 * The shape deliberately mirrors `contributes.mcpServers` (ADR 0038) so both
 * kinds go through one client implementation; what differs is ownership. A user
 * server has no plugin to grant permissions to, so its consent is the act of
 * typing the command or the URL, and its credentials come from `env`/`headers`
 * on the record instead of a plugin's settings.
 */
type McpServerRecord = {
    id: string;
    label: string;
    /** Filesystem ownership, present for the Agent settings management page. */
    level?: AgentCapabilityLevel;
    /** Project root when `level === "project"`. */
    projectPath?: string;
    /** Absolute config path; never used for activation state. */
    path?: string;
    description?: string;
    transport: McpTransport;
    /** stdio: executable name or absolute path. */
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    /** http: absolute endpoint; HTTP is allowed for local and LAN servers. */
    url?: string;
    headers?: Record<string, string>;
    /** Handshake/connection timeout in seconds (optional override). */
    timeoutSeconds?: number;
    enabled: boolean;
    scope?: ActivationScope;
    createdAt: string;
    updatedAt: string;
};
/** Fields accepted when creating or editing a user MCP server. */
type McpServerInput = {
    id: string;
    label?: string;
    level?: AgentCapabilityLevel;
    projectPath?: string;
    description?: string;
    transport: McpTransport;
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    url?: string;
    headers?: Record<string, string>;
    /** Set to null to clear an existing server-specific timeout override. */
    timeoutSeconds?: number | null;
    enabled?: boolean;
    scope?: ActivationScope;
};
type McpConnectionState = "idle" | "connecting" | "ready" | "failed";
/** Live connection state of one user MCP server, as the Extensions page shows it. */
type McpServerStatus = {
    serverId: string;
    state: McpConnectionState;
    /** Tools discovered by the last successful `tools/list`. */
    toolCount: number;
    toolNames?: string[];
    message?: string;
    updatedAt: number;
    hasOauth?: boolean;
    authRequired?: boolean;
    /**
     * The server stayed above the per-workspace active-server cap, so it was
     * excluded from that workspace's session (#2734); it may still be connected
     * for another workspace. Its configuration is intact; disable or remove
     * other servers to bring it under the cap.
     */
    skippedOverCap?: boolean;
};
/** Progress of one MCP OAuth login attempt, pushed to the renderer. */
type McpOAuthLoginErrorCode = "MCP_OAUTH_DCR_UNAVAILABLE";
type McpOAuthLoginEvent = {
    loginId: string;
    serverId: string;
} & ({
    kind: "authUrl";
    url: string;
    instructions?: string;
    opened: boolean;
} | {
    kind: "progress";
    message: string;
} | {
    kind: "done";
    status: McpServerStatus;
} | {
    kind: "error";
    message: string;
    errorCode?: McpOAuthLoginErrorCode;
} | {
    kind: "cancelled";
});
/**
 * A skill document the user owns, stored under `~/.agents/skills` or a
 * project's `.agents/skills` directory.
 *
 * Reaches the model through the same catalog-plus-`Skill`-tool path as built-in
 * and plugin skills (D174), so the three are indistinguishable once loaded.
 */
type UserSkillRecord = {
    /** Slug used both as the directory name and as the id the model passes. */
    id: string;
    name: string;
    /** Filesystem ownership, present for the Agent settings management page. */
    level?: AgentCapabilityLevel;
    /** Project root when `level === "project"`. */
    projectPath?: string;
    description?: string;
    enabled: boolean;
    scope?: ActivationScope;
    /** `created` writes a template; `imported` copies an existing document. */
    source: "created" | "imported";
    /** Absolute path of the document, for opening it in the editor. */
    path: string;
    /** Bytes of the document, so the list can flag one that grew past the cap. */
    sizeBytes: number;
    createdAt: string;
    updatedAt: string;
};
/** A skill bundled with PI-Desktop and enabled globally by default. */
type BuiltinSkillRecord = {
    id: string;
    name: string;
    description?: string;
    enabled: boolean;
};
type UserSkillInput = {
    id?: string;
    name: string;
    level?: AgentCapabilityLevel;
    projectPath?: string;
    description?: string;
    body?: string;
    enabled?: boolean;
    scope?: ActivationScope;
};
/**
 * A global subagent definition the user owns, stored as `~/.agents/subagents/<id>.md`
 * (D202, ADR 0063). Project roots do not provide subagent definitions.
 *
 * `id` and `name` are deliberately the same string: the name
 * is the handle the model passes to `Task`, and keeping the document named after
 * it is what lets the UI tell which source won a name.
 */
type UserSubagentRecord = {
    id: string;
    name: string;
    /** Subagents are global-only; the level is explicit for the settings API. */
    level?: "global";
    description: string;
    enabled: boolean;
    scope?: ActivationScope;
    /**
     * Resolved tool grant, never empty. May start with `inherit` when the
     * document opts into the parent session catalog (ADR 0246).
     */
    tools: string[];
    /** `<provider>/<model>` pin, resolved against providers at launch. */
    model?: string;
    /** Ordered fallback pins; empty clears the list, absent preserves it on update. */
    fallbackModels?: string[];
    extensionLoading?: SubagentExtensionLoading;
    privateSkills?: SubagentPrivateSkill[];
    thinkingLevel?: SubagentThinkingLevel;
    /** Output-token cap for one delegate response; omitted follows the model. */
    maxTokens?: number;
    /** Absolute path of the document, for revealing it. */
    path: string;
    sizeBytes: number;
    createdAt: string;
    updatedAt: string;
};
type UserSubagentInput = {
    id?: string;
    name?: string;
    description?: string;
    body?: string;
    tools?: string[];
    /** Empty string clears the pin; absent leaves it unchanged. */
    model?: string;
    /** Ordered fallback pins; empty clears the list, absent preserves it on update. */
    fallbackModels?: string[];
    /** Empty object clears the overrides; absent preserves them on update. */
    extensionLoading?: SubagentExtensionLoading;
    /** One-use preview IDs issued by Host for this save, never filesystem paths. */
    privateSkillImports?: string[];
    thinkingLevel?: SubagentThinkingLevel | "";
    /** `0` clears the override; absent leaves it unchanged. */
    /** `0` clears the cap; absent leaves it unchanged. */
    maxTokens?: number;
    enabled?: boolean;
    scope?: ActivationScope;
};

/** Shared public types grouped by the owning application domain. */

type MarketPluginSummary = {
    id: string;
    name: string;
    description: string;
    author: string;
    iconUrl?: string;
    latestVersion: string;
    downloads?: number;
    updatedAt: string;
    /** Category labels in the app's language, for display. */
    categories?: string[];
    /** The canonical category ids, for filtering. */
    categoryIds?: string[];
    permissionSummary: string[];
    verified?: boolean;
    /** Catalog v2 trust tier, as the host is willing to render it. */
    trust?: MarketTrust;
    publisherId?: string;
    installed?: boolean;
    installedVersion?: string;
    updateAvailable?: boolean;
    /** False when `latestVersion` has no published package to download yet. */
    installable?: boolean;
    /** True when every catalog version of this plugin has been withdrawn. */
    yanked?: boolean;
};
/** Orders `market.browse` accepts; `recommended` is a seeded shuffle. */
type MarketBrowseSort = "recommended" | "popular" | "updated" | "name";
type MarketBrowseQuery = {
    query?: string;
    category?: string;
    sort?: MarketBrowseSort;
    /** Keeps a `recommended` order stable across the pages of one session. */
    seed?: number;
    /** 1-based. */
    page?: number;
    /** Defaults to 24, capped at 60 by the host. */
    pageSize?: number;
};
/** One category and how many of the query's matches carry it. */
type MarketCategoryFacet = {
    /** The canonical category id; what a filter selects. */
    id: string;
    /** The label for the app's language, when the source published one. */
    name?: string;
    count: number;
};
/** One page of the marketplace, as `market.browse` answers it. */
type MarketBrowseResult = {
    plugins: MarketPluginSummary[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
    sort: MarketBrowseSort;
    categories: MarketCategoryFacet[];
    /** `remote`: the plugin center answered; `local`: the cached snapshot did. */
    source: "remote" | "local";
    /** Why the plugin center's page was not used, when `source` is `local`. */
    fallbackReason?: string;
    providerId: string;
    sourceUrl: string;
};
type MarketPluginDetail = MarketPluginSummary & {
    readmeMarkdown?: string;
    versions: Array<{
        version: string;
        publishedAt: string;
        changelog?: string;
        minPiDesktop?: string;
        shasum: string;
        url: string;
        sizeBytes: number;
        permissions: string[];
        /** Withdrawn: still listed in history, never offered for install. */
        yanked?: boolean;
        yankedReason?: string;
        provenance?: MarketProvenance;
        review?: MarketReview;
        signature?: string;
        signatureAlg?: string;
        keyId?: string;
    }>;
    screenshots?: string[];
    homepage?: string;
    repository?: string;
    permissions: string[];
    safetyNotes?: string;
};
type PluginInstallResult = {
    plugin: PluginSummary;
    upgraded: boolean;
    permissionDiff: string[];
};
/** Aggregated visible reviews for one plugin. */
type PluginReviewSummary = {
    pluginId: string;
    /** One-decimal average of visible ratings; null when nothing is visible. */
    ratingAvg: number | null;
    ratingCount: number;
    /** Floor star buckets: index 0 is 1 star, index 4 is 5 stars. */
    ratingDist: [number, number, number, number, number];
    positiveCount: number;
    neutralCount: number;
    negativeCount: number;
};
/** Moderation state of one review. Public reads carry `visible` only. */
type PluginReviewStatus = "visible" | "pending" | "hidden" | "deleted";
/**
 * One public review. The account id, a hidden reason, and moderation data are
 * never part of the public shape; the author is shown by `authorName` only.
 */
type PluginReview = {
    id: string;
    pluginId: string;
    authorName: string;
    /** Rating in half stars, 2..10 (one to five whole stars). */
    ratingHalfStars: number;
    body: string;
    status: PluginReviewStatus;
    pluginVersion: string;
    helpfulCount: number;
    createdAt: string;
    updatedAt: string;
    editedAt: string | null;
};
/** One page of public reviews plus the trusted center webpage for the plugin. */
type PluginReviewPage = {
    reviews: PluginReview[];
    nextCursor: string | null;
    summary: PluginReviewSummary;
    /** Built by the host from the effective trusted center origin. */
    reviewUrl: string;
};
/** What one review read asks for. */
type PluginReviewQuery = {
    pluginId: string;
    cursor?: string;
    limit?: number;
    sentiment?: "all" | "positive" | "neutral" | "negative";
    sort?: "newest" | "helpful";
};
/**
 * One row of a marketplace card's review ticker.
 *
 * The center selects these; the client never re-ranks them. The body is a
 * single quiet line on the card, not a full review surface.
 */
type PluginReviewTickerRow = {
    id: string;
    authorName: string;
    ratingHalfStars: number;
    body: string;
    helpfulCount: number;
    createdAt: string;
};
/** The selected rows for one plugin, best first, at most ten. */
type PluginReviewTicker = {
    pluginId: string;
    rows: PluginReviewTickerRow[];
};

/** One entry of the composer "/" menu, merged from command and skill sources (D123). */
type ComposerCommand = {
    /** Slash name typed after "/"; unique across the merged list. */
    name: string;
    kind: "template" | "builtin" | "plugin" | "extension" | "skill" | "mcp";
    /** Display title (templates use their name). */
    title: string;
    description?: string;
    /** Template frontmatter `argument-hint`, shown as ghost text. */
    argumentHint?: string;
    /** Template provenance; project templates override user-global ones. */
    source?: "project" | "user";
    /** Palette command id for builtin/plugin execution. */
    id?: string;
    /** Skill id passed to the model's Skill tool. */
    skillId?: string;
    /** Active user MCP server selected for this prompt. */
    mcpServerId?: string;
    /** Exact host tool name, absent for a whole-server selection. */
    mcpToolName?: string;
};

/** Shared public types grouped by the owning application domain. */
type DiffLineType = "add" | "del" | "context";
type DiffLine = {
    type: DiffLineType;
    text: string;
};
type DiffHunk = {
    /** Raw `@@ -a,b +c,d @@ …` header line. */
    header: string;
    lines: DiffLine[];
};
type ReviewContextLines = 1 | 3 | 5;
type ReviewTurn = {
    id: string;
    userMessageId: string;
    createdAt: string;
    title: string;
    changeCount: number;
    /** Deduplicated recorded operation totals, not a net diff; null/absent means unknown. */
    additions?: number | null;
    deletions?: number | null;
};
type ReviewTurnsPage = {
    turns: ReviewTurn[];
    nextBefore?: number;
};
type ReviewHistoryChange = {
    message: UiMessage;
    root?: string;
};
type ReviewChangesPage = {
    turnId: string | null;
    changes: ReviewHistoryChange[];
    nextOffset?: number;
};
type ReviewContextResult = {
    hunks: DiffHunk[];
    unavailable?: "legacy" | "binary" | "tooLarge";
};
type ReviewRollbackStatus = "rolledBack" | "alreadyRolledBack" | "conflict" | "unavailable";
type ReviewRollbackResult = {
    status: ReviewRollbackStatus;
    snapshotId: string;
    messageId?: string;
    path?: string;
};
type ReviewFileRollbackResult = {
    status: ReviewRollbackStatus;
    changes: ReviewRollbackResult[];
};
type DiffFileStatus = "added" | "modified" | "deleted" | "renamed" | "untracked";
type DiffFile = {
    path: string;
    oldPath?: string;
    status: DiffFileStatus;
    additions: number;
    deletions: number;
    binary?: boolean;
    /** Patch exceeded the per-file cap; hunks are omitted. */
    tooLarge?: boolean;
    hunks: DiffHunk[];
};
type WorkspaceDiff = {
    /** Workspace root is a git work tree. */
    repo: boolean;
    /** No pending changes (only meaningful when repo). */
    clean: boolean;
    files: DiffFile[];
    /** File list hit the cap; more changes exist than listed. */
    truncated?: boolean;
};
type BrowserState = {
    /** Main-owned origin for retained browser resource tabs. */
    sessionId?: string;
    tabId?: string;
    /** Navigation failure; the previous document must not be presented as ready. */
    loadError?: string;
    url: string;
    title: string;
    isLoading: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
    /** The toolbar's mute choice, present while the tab has a live guest. */
    audioMuted?: boolean;
    /** The page is currently producing audio (reported even while muted). */
    audible?: boolean;
};

type ProviderImportSummary = {
    imported: Array<{
        sourceId: string;
        providerId: string;
    }>;
    skipped: Array<{
        sourceId: string;
        reason: string;
    }>;
    defaultSet: boolean;
};

/**
 * Renderer-facing shape of one paired remote `pi-host`. The device token that
 * authenticates the connection stays inside Electron main — the renderer only
 * sees the routing key, label, URL, and last-known live-connection state so
 * the Settings row can render a status pill without a second round trip.
 *
 * Companion of `RemoteHostRecord` inside main (which additionally carries
 * `deviceToken`). See ADR 0286 §Registry and R2b pairing UX.
 */

/**
 * How the desktop reaches a paired host.
 *
 * - `direct`: a URL the user supplied, including a forward they opened
 *   themselves with `ssh -L` (`RemoteHostPairRequest`).
 * - `ssh`: a host the desktop bootstrapped itself and keeps a port forward
 *   open for (spec §5.2). The stored URL is derived from that forward, so the
 *   SSH descriptor is the durable half of the record.
 */
type RemoteHostTransport = "direct" | "ssh";
/**
 * How the desktop authenticates the SSH session itself.
 *
 * - `key`: the user's agent, `~/.ssh/config`, and identity files — the only
 *   mode that existed before password auth, and still the default.
 * - `password`: the desktop supplies a login password through OpenSSH's
 *   askpass helper. The secret is never an `ssh` argument and never appears in
 *   a renderer payload; it is stored encrypted (see `RemoteHostSshMetadata`).
 */
type RemoteHostSshAuth = "key" | "password";
/**
 * The SSH descriptor a bootstrapped host reconnects through. Persisted in the
 * host record so the forward can be re-established on the next launch without
 * another bootstrap.
 *
 * The password for an `auth: "password"` descriptor is deliberately *not* part
 * of this shape: this type is persisted in plaintext metadata and is echoed
 * back to the renderer inside `RemoteHostBootstrapResult`. The secret lives in
 * a separate encrypted record field instead.
 */
type RemoteHostSshMetadata = {
    /** Host name or address as `ssh` receives it (no `user@` prefix). */
    host: string;
    /** `ssh -p` value; absent means the SSH default. */
    port?: number;
    /** `ssh` login user; absent means the local user name. */
    user?: string;
    /** `ssh -i` value; absent means the agent and `~/.ssh/config` decide. */
    identityFile?: string;
    /** Absent means `key`, so descriptors written before password auth read back unchanged. */
    auth?: RemoteHostSshAuth;
    /** `pi-host`'s loopback port on the remote machine. */
    remotePort: number;
    /** Release version the bootstrap installed, checked against `APP_VERSION`. */
    version: string;
    /** Identity enrolled during bootstrap; absent on older descriptors. */
    hostId?: string;
};
type RemoteHostConnectionStatus = "connected" | "connecting" | "reconnecting" | "disconnected" | "action-required";
type RemoteHostSummary = {
    hostKey: string;
    label: string;
    url: string;
    connected: boolean;
    /** Additive display state; absent on summaries produced by older desktop versions. */
    status?: RemoteHostConnectionStatus;
    /** Absent on records written before the SSH bootstrap existed → `direct`. */
    transport?: RemoteHostTransport;
};
/**
 * Input for `remoteHostPair`. The pairing token is single-use and expiring
 * (spec §3.4); the desktop uses it once on the upgrade to call
 * `connection/pair`, exchanges it for a durable device token, and stores that
 * token encrypted with the OS keychain via `safeStorage`.
 */
type RemoteHostPairRequest = {
    /** RACP endpoint URL, or the whole code `pi-host pair` prints; that code carries its own token. */
    url: string;
    /** `ppt1.` pairing token the host issued in its bootstrap output. */
    pairingToken: string;
    /** Human label; the host records it against the minted device. */
    label: string;
    /**
     * Optional stable routing key. Absent means the desktop mints one from the
     * URL host + label; a caller may supply its own to keep the id predictable.
     */
    hostKey?: string;
};
type RemoteHostPairResult = {
    host: RemoteHostSummary;
};
/**
 * Input for `remoteHostBootstrap`: install and pair a `pi-host` on a machine
 * the user can already reach over SSH (spec §5.2). The desktop uses the user's
 * own SSH configuration and keys, so no credential ever crosses this IPC
 * channel.
 */
type RemoteHostBootstrapRequest = {
    /** Human label for the host list, and the device label the host records. */
    label: string;
    /** SSH host name or address, without a `user@` prefix. */
    host: string;
    /** `ssh -p` value; absent means the SSH default. */
    port?: number;
    /** SSH login user; absent means the local user name. */
    user?: string;
    /** `ssh -i` value; absent means the agent and `~/.ssh/config` decide. */
    identityFile?: string;
    /**
     * Loopback port `pi-host` should bind on the remote machine. `0` or absent
     * lets the host pick a free port and report it back.
     */
    remotePort?: number;
    /** Optional stable routing key; absent means the desktop mints one. */
    hostKey?: string;
    /**
     * SSH login password, when the user chose password auth instead of a key.
     * Absent keeps the key/agent path byte-for-byte unchanged. It is passed to
     * the `ssh` client through an askpass helper, never as an argument, and is
     * persisted encrypted with the OS keychain so the next launch can reconnect.
     * A newline cannot be expressed — OpenSSH reads the helper's answer up to the
     * first line break — so such a value is rejected with `INVALID_ARGUMENT`.
     */
    password?: string;
};
type RemoteHostBootstrapResult = {
    host: RemoteHostSummary;
    /** The descriptor the desktop reconnects through on later launches. */
    ssh: RemoteHostSshMetadata;
    /** Ordered bootstrap steps that completed, for a Settings progress line. */
    steps: string[];
};
type RemoteHostProjectsResult = {
    projects: RacpProjectSummary[];
};
type RemoteHostBrowseProjectsResult = {
    path: string;
    parent?: string;
    entries: {
        name: string;
        path: string;
    }[];
};
type RemoteHostRegisterProjectResult = {
    project: RacpProjectSummary & {
        path?: string;
    };
};
type RemoteHostSessionsResult = {
    sessions: SessionSummary[];
};
type RemoteHostCreateSessionResult = {
    session: SessionSummary;
};

/**
 * Public contracts for the Host-owned portable configuration synchronizer.
 *
 * Responses contain redacted status only. S3 secrets and backup passwords are
 * accepted as transient inputs; vault keys and portable secret values are
 * never returned to the renderer.
 */
declare const CONFIG_SYNC_CATEGORIES: readonly ["application", "providers", "credentials", "mcp", "skills", "subagents", "instructions", "plugins", "automation", "memory"];
type ConfigSyncCategory = (typeof CONFIG_SYNC_CATEGORIES)[number];
type ConfigSyncStatus = "notConfigured" | "locked" | "upToDate" | "localChangesPending" | "syncing" | "offline" | "unsupportedServer" | "conflict" | "awaitingActivation" | "paused" | "error";
type ConfigSyncMode = "sync" | "backup";
type ConfigSyncCategorySelection = Record<ConfigSyncCategory, boolean>;
/**
 * The step a run is in. `capture` collects the local snapshot, `download` reads
 * the remote revision's resources, `merge` reconciles both, `upload` writes the
 * merged revision's resources, and `apply` writes the result locally.
 * Immutable remote objects are retained; there is no physical cleanup phase.
 */
type ConfigSyncPhase = "capture" | "download" | "merge" | "upload" | "apply";
/**
 * What a running sync is doing, reported while it runs.
 *
 * The sync is a single request, so without these the interface has nothing to
 * show between the click and the answer. `done`/`total` are that phase's units
 * — objects for `download`/`upload` and entities for `capture`/`merge`/`apply`.
 * `total === 0` means the size of the phase is not known in advance.
 * `bytesDone`/`bytesTotal` are a byte pair that only
 * `upload` reports in full — `download` reports `bytesDone` alone, because a
 * remote manifest names resources by id rather than by length — and
 * `bytesTotal === 0` means the byte count is not known.
 */
type ConfigSyncProgress = {
    phase: ConfigSyncPhase;
    done: number;
    total: number;
    bytesDone: number;
    bytesTotal: number;
};
type ConfigSyncPreview = {
    supported: number;
    excluded: number;
    secretBearing: number;
    mappingRequired: number;
    conflicts: number;
    pendingActivation: number;
    categories: Array<{
        category: ConfigSyncCategory;
        supported: number;
        excluded: number;
        secretBearing: number;
        mappingRequired: number;
    }>;
};
type ConfigSyncPendingApproval = {
    id: string;
    domain: ConfigSyncCategory;
    entityId: string;
    label: string;
    reason: "newDevice" | "securityChange" | "dependency" | "mapping" | "conflict";
    digest: string;
    createdAt: string;
    mappingKey?: string;
};
type ConfigSyncProjectMapping = {
    logicalId: string;
    path?: string;
    paths?: string[];
};
type ConfigSyncHistoryEntry = {
    revisionId: string;
    createdAt: string;
    parentRevisionIds: string[];
    entityCount: number;
    resourceCount: number;
    current: boolean;
};
type ConfigSyncState = {
    configured: boolean;
    enabled: boolean;
    paused: boolean;
    locked: boolean;
    status: ConfigSyncStatus;
    endpoint?: string;
    region?: string;
    bucket?: string;
    prefix?: string;
    accessKeyId?: string;
    pathStyle: boolean;
    deviceLabel?: string;
    mode: ConfigSyncMode;
    categories: ConfigSyncCategorySelection;
    includeSecrets: boolean;
    includeMemory: boolean;
    automaticSync: boolean;
    lastRunAt?: string;
    lastSuccessAt?: string;
    lastError?: string;
    lastRevisionId?: string;
    pendingApprovals: ConfigSyncPendingApproval[];
    mappings: ConfigSyncProjectMapping[];
    preview?: ConfigSyncPreview;
};
type ConfigSyncConfigureInput = {
    endpoint: string;
    region: string;
    bucket: string;
    prefix: string;
    accessKeyId: string;
    /** Omitted fields reuse saved credentials only for the same connection. */
    secretAccessKey?: string;
    /** Empty string explicitly clears a saved session token. */
    sessionToken?: string;
    pathStyle?: boolean;
    deviceLabel: string;
    /** Required when creating or unlocking the encrypted vault. */
    backupPassword: string;
    mode?: ConfigSyncMode;
    categories?: Partial<ConfigSyncCategorySelection>;
    includeSecrets?: boolean;
    includeMemory?: boolean;
    automaticSync?: boolean;
};
type ConfigSyncTestInput = Omit<ConfigSyncConfigureInput, "backupPassword">;
type ConfigSyncTestResult = {
    ok: true;
    conditionalWrites: true;
};
type ConfigSyncApprovalInput = {
    approvalId: string;
    digest: string;
};
type ConfigSyncChangePasswordInput = {
    currentPassword: string;
    newPassword: string;
};
type ConfigSyncRestoreInput = {
    revisionId: string;
    acknowledgePropagation: boolean;
};

type Static$2<T extends Type.TSchema> = Type.Static<T>;
declare const RacpEventEnvelopeSchema: Type.TObject<{
    eventId: Type.TString;
    scope: Type.TUnion<[Type.TLiteral<"session">, Type.TLiteral<"host">]>;
    sessionId: Type.TOptional<Type.TString>;
    turnId: Type.TOptional<Type.TString>;
    epoch: Type.TString;
    /** Present on durable events only. */
    sequence: Type.TOptional<Type.TInteger>;
    /** Present on ephemeral events only: the last durable sequence they follow. */
    afterSequence: Type.TOptional<Type.TInteger>;
    revision: Type.TInteger;
    kind: Type.TUnion<[Type.TLiteral<"session.created">, Type.TLiteral<"session.changed">, Type.TLiteral<"session.archived">, Type.TLiteral<"host.changed">, Type.TLiteral<"turn.queued">, Type.TLiteral<"turn.started">, Type.TLiteral<"turn.completed">, Type.TLiteral<"turn.interrupted">, Type.TLiteral<"turn.failed">, Type.TLiteral<"turn.canceled">, Type.TLiteral<"turn.activity">, Type.TLiteral<"item.started">, Type.TLiteral<"item.delta">, Type.TLiteral<"item.completed">, Type.TLiteral<"tool.progress">, Type.TLiteral<"terminal.changed">, Type.TLiteral<"terminal.output">, Type.TLiteral<"approval.requested">, Type.TLiteral<"approval.resolved">, Type.TLiteral<"input.requested">, Type.TLiteral<"input.resolved">, Type.TLiteral<"resync.required">]>;
    occurredAt: Type.TString;
    parentToolCallId: Type.TOptional<Type.TString>;
    nestedParentToolCallId: Type.TOptional<Type.TString>;
    agentName: Type.TOptional<Type.TString>;
    payload: Type.TUnknown;
}>;
type RacpEventEnvelope = Static$2<typeof RacpEventEnvelopeSchema>;

type WorkspaceToolResult = {
    ok: boolean;
    content: unknown;
    isError?: boolean;
    errorCode?: string;
    toolCallId?: string;
};

/**
 * The direct-to-Desktop LAN browser profile (proposed WebUI MVP).
 * No native paths, host RPC or provider secrets cross this boundary.
 */

declare const LAN_TEMPORARY_PROJECT = "__temporary__";
interface LanProject {
    id: string;
    label: string;
    pinned: boolean;
    archived: boolean;
    revision: string;
}
type LanSessionStatus = "idle" | "running" | "waiting";
interface LanSession {
    id: string;
    projectId: string | null;
    title: string;
    pinned: boolean;
    archived: boolean;
    revision: string;
    /** Visible, but written by something else than a person, so nothing can be sent. */
    readOnly: boolean;
    /** How the session works when it is not an ordinary Agent conversation. */
    mode?: "ptc" | "plan" | "goal" | "expert";
    status: LanSessionStatus;
    updatedAt: string;
    /**
     * Display name of the owning project, so cross-project lists can say where a
     * conversation lives. `null` for temporary conversations. Optional: absent
     * from responses of builds that predate it.
     */
    projectLabel?: string | null;
    /**
     * The parent project is archived. History stays readable, but nothing can
     * be sent or queued until the project is restored. Independent of the
     * session's own `archived` flag. Optional: absent from older builds.
     */
    projectArchived?: boolean;
    /** Works in its own Git checkout, which can be merged into the project. */
    isolated?: boolean;
}
interface LanPage<T> {
    items: T[];
    nextCursor: string | null;
}
/** Filename and size only, never a native path or attachment bytes. */
interface LanAttachmentSummary {
    kind: "file" | "image";
    name: string;
    size?: number;
}
interface LanMessage {
    id: string;
    role: "user" | "assistant" | "tool";
    text: string;
    attachments?: LanAttachmentSummary[];
    /** What a tool worked on: its command, file or search, on one line. */
    summary?: string;
    failed?: boolean;
}
/** A pending tool request, with what the tool would do. Sent only to a device that may decide it. */
interface LanToolApproval {
    requestId: string;
    turnId: string;
    toolName: string;
    reason: string;
    risk: "low" | "medium" | "high";
    /** The subagent that asked. */
    agentName?: string;
    /** The tool's arguments in reading order; long values are cut. */
    details: Array<{
        name: string;
        text: string;
    }>;
    /** Requests waiting behind this one. */
    more: number;
}
/** Questions the agent waits on. Sent only to a device that may answer. */
interface LanInputRequest {
    inputId: string;
    questions: Array<{
        question: string;
        options: Array<{
            label: string;
            description?: string;
        }>;
        multiSelect: boolean;
    }>;
}
/** An expert's result to confirm. Sent only to a device that may decide it. */
type LanExpertConfirmation = Pick<ExpertConfirmationRequest, "confirmationId" | "sessionId" | "title" | "summary" | "expertLabel" | "actions">;
/** A Plan or Goal waiting for approval. Sent only to a device that may decide it. */
interface LanProposal {
    approvalId: string;
    kind: ProposalKind;
    title: string;
    question: string;
    markdown: string;
    permissionModes: RacpPermissionMode[];
}
interface LanConversation {
    session: LanSession;
    messages: LanPage<LanMessage>;
    /** Streaming assistant text of the active turn, not yet persisted. */
    liveText: string | null;
    activeTurnId: string | null;
    waiting: "approval" | "input" | null;
    /** What this device may decide or answer now. Older Desktop builds omit these. */
    toolApproval?: LanToolApproval | null;
    input?: LanInputRequest | null;
    proposal?: LanProposal | null;
    confirmation?: LanExpertConfirmation | null;
    queue: Array<{
        id: string;
        text: string;
        attachments?: LanAttachmentSummary[];
    }>;
    modelLabel: string | null;
    /** Whether the session is eligible for model changes when idle. */
    canSelectModel?: boolean;
    /** Reasoning choice for the current model. Present only with `canSelectModel`; older Desktop builds omit it. */
    thinking?: LanThinking | null;
    /** Present only where this browser can send attachments. */
    attachmentLimits?: {
        count: number;
        fileBytes: number;
        totalBytes: number;
    };
}
/** The session's next-turn reasoning level and the levels its model accepts. */
interface LanThinking {
    level: SessionThinkingLevel;
    /** Ordered choices; a single entry means the model has no reasoning control. */
    levels: SessionThinkingLevel[];
    /** Compare-before-write token; changes when the session's project or model moves. */
    revision: string;
}
/** A checked-file summary of one session, never a native path. */
interface LanContextFile {
    /** Workspace-relative path; anything outside the root is shown as `.../name`. */
    path: string;
    /** Provenance label such as `workspace`, never a native path. */
    root?: string;
    additions: number;
    deletions: number;
}
type LanContextTodoStatus = "pending" | "in_progress" | "completed" | "cancelled";
interface LanContextTodo {
    content: string;
    status: LanContextTodoStatus;
}
/**
 * The read-only session context shown by the WebUI's context card: the branch,
 * the files this session changed and the live checklist. Optional groups are
 * empty when the session has none; `failed` reports a partial read.
 */
interface LanSessionContext {
    branch: string | null;
    /** A checkout with a tip but no branch (detached HEAD). */
    detached: boolean;
    changes: {
        total: number;
        files: LanContextFile[];
    };
    todos: {
        items: LanContextTodo[];
        done: number;
        total: number;
    } | null;
    /** At least one of branch, files or checklist could not be read. */
    failed?: boolean;
}
interface LanModelRef {
    providerId: string;
    modelId: string;
}
/** An intentionally narrow projection of a configured chat model. */
interface LanModelOption extends LanModelRef {
    label: string;
    providerLabel: string;
}
interface LanModelCatalog {
    items: LanModelOption[];
    selected: LanModelRef | null;
    revision: string;
}
/** The access levels Settings offers, as role sets (ADR racp-unified-control). */
declare const DEVICE_ACCESS_LEVELS: {
    readonly view: readonly ["viewer"];
    readonly operate: readonly ["controller"];
    readonly approve: readonly ["controller", "approver"];
    readonly full: readonly ["owner"];
};
type DeviceAccessLevel = keyof typeof DEVICE_ACCESS_LEVELS;
declare function deviceAccessLevel(roles: readonly RacpRole[]): DeviceAccessLevel;
declare const mayApprove: (roles: readonly RacpRole[]) => boolean;

/**
 * Shared vocabulary for the skill market surface.
 *
 * A skill entry points at one markdown document (SKILL.md-style: optional
 * frontmatter over an instruction body). Installing resolves the document and
 * feeds it through the existing `skills.create` write path — the host renders
 * its own frontmatter, so the market only ever needs to split, never to
 * reformat. Nothing here performs I/O; catalog JSON sources and the built-in
 * picks share these rules.
 */

type SkillCatalogCategory = "workflow" | "writing" | "coding" | "data" | "docs";
type SkillCatalogEntry = {
    id: string;
    name: string;
    description?: string;
    author?: string;
    homepage?: string;
    /** Absolute https URL of the raw markdown document. */
    url: string;
    categories?: SkillCatalogCategory[];
    verified?: boolean;
    version?: string;
    notes?: string;
};

type RacpOperationRole = RacpRole | "authenticated";
/**
 * How a repeated request behaves (spec §6.2.2): `key` deduplicates on the
 * idempotency key, `natural` has no further effect when repeated, and `none`
 * is a read or high-frequency input.
 */
type RacpIdempotency = "key" | "natural" | "none";
type RacpOperationDefinition<Params extends Type.TSchema = Type.TSchema, Result extends Type.TSchema = Type.TSchema> = {
    role: RacpOperationRole;
    idempotency: RacpIdempotency;
    params: Params;
    result: Result;
};

/**
 * Shared vocabulary for the MCP market surface.
 *
 * A market entry is a *template* for a user MCP server: browse, fill in a few
 * values, and it becomes a regular `McpServerInput` that goes through the
 * existing upsert path. Nothing here performs I/O, so the renderer ships the
 * builtin catalog and a later main-process fetch layer shares the same rules.
 */

type McpCatalogCategory = "devtools" | "web" | "docs" | "data" | "productivity";
/** One value the install template may need, surfaced as a form row. */
type McpCatalogRequiredEnv = {
    name: string;
    description?: string;
    optional?: boolean;
    /** Prefilled in the install form; explicit values win over it. */
    defaultValue?: string;
};
/** A registry header token resolves to a form input or a non-editable literal. */
type McpCatalogHeaderBinding = {
    input: string;
} | {
    value: string;
};
type McpCatalogEntry = {
    id: string;
    name: string;
    description?: string;
    author?: string;
    homepage?: string;
    categories?: McpCatalogCategory[];
    verified?: boolean;
    transport: "stdio" | "http";
    /** stdio template. `${NAME}` placeholders allowed throughout. */
    command?: string;
    args?: string[];
    env?: Record<string, string>;
    /** Public HTTPS template; only legacy `${NAME}` URL tokens are expanded. */
    url?: string;
    headers?: Record<string, string>;
    /**
     * Header-local token bindings. When present (even empty), every unbound token
     * stays literal, including in headers without a binding map.
     */
    headerBindings?: Record<string, Record<string, McpCatalogHeaderBinding>>;
    requiredEnv?: McpCatalogRequiredEnv[];
    prerequisites?: string[];
    notes?: string;
};

/**
 * Adapter from the official MCP Registry (registry.modelcontextprotocol.io)
 * server records to market catalog templates.
 *
 * Pure mapping only — the network lives in the Electron main process, the
 * same split models.dev uses. A record the registry lists but that carries no
 * runnable form (no npm/pypi package and no https remote) maps to null: the
 * market never saves a template it could not start.
 */

/** One user-configurable market source. */
type MarketSourceKind = "registry" | "catalog";
type MarketSource = {
    id: string;
    name: string;
    url: string;
    kind: MarketSourceKind;
    /** The shipped default; the UI does not offer a remove button for it. */
    builtin?: boolean;
};

/** One importable MCP server or skill found on the Host. */
type RacpImportCandidate = {
    sourcePath: string;
} & Record<string, unknown>;
type RacpImportScan = {
    candidates: RacpImportCandidate[];
    sources: Array<Record<string, unknown>>;
};
type RacpImportResult = {
    imported: Array<Record<string, unknown>>;
    skipped: Array<Record<string, unknown>>;
    failed: Array<Record<string, unknown>>;
};

/** A conversation a task may continue, without its content or model. */
type RacpScheduledSession = Pick<SessionSummary, "id" | "title" | "projectPath" | "mode" | "updatedAt">;

/**
 * User-triggered import of signed-in Chrome cookies into the work browser.
 *
 * The renderer only sees profile names and counts. Cookie names and values
 * never cross the IPC boundary.
 */
type ChromeCookieProfile = {
    /** Directory name under Chrome's user data dir, e.g. "Default" or "Profile 1". */
    id: string;
    /** Display name from Chrome's Local State, falling back to `id`. */
    name: string;
};
type BrowserCookieImportStatus = {
    /** False on platforms where Chrome cookie decryption is not implemented. */
    supported: boolean;
    profiles: ChromeCookieProfile[];
};
type BrowserCookieImportResult = {
    imported: number;
    /** Expired cookies. */
    skipped: number;
    /** Rows that could not be decrypted or that Electron rejected. */
    failed: number;
};

/** Desktop-owned bootstrap storage preferences; never synchronized between devices. */
type StorageInfo = {
    dataPath: string;
    browserPath: string;
    managed: boolean;
    cacheBytes: number;
    pendingPath: string | null;
    lastError: string | null;
    backupPaths: string[];
};

/** `picture` is absent when nothing changed since `after`, or when there is nothing to show. */
type RacpBrowserFrame = {
    state: BrowserState;
    tag?: string;
    picture?: {
        mimeType: string;
        data: string;
    };
};

/** One message of a call's audio port; `pcm16` is base64. */
type RacpLiveAudioMessage = {
    kind: string;
    pcm16?: string;
} & Record<string, unknown>;
type RacpLiveEvent = {
    kind: "view";
    view: LiveCallView;
} | {
    kind: "control";
    control: LiveControlEvent;
} | {
    kind: "transcript";
    transcript: LiveTranscriptEvent;
}
/** The audio port of a call whose audio passes through the Host. */
 | {
    kind: "port";
    callId: string;
    nonce: string;
} | {
    kind: "audio";
    callId: string;
    message: RacpLiveAudioMessage;
};

/**
 * Shared vocabulary for the model configuration surface.
 *
 * A service's own endpoint is the source of truth for which models it serves;
 * models.dev enriches those rows with published metadata. This module owns what
 * both sides of the IPC boundary agree on: the wire API styles, how a published
 * `npm` adapter maps onto one, how a published record becomes a persisted
 * binding, and the shared capability and formatting helpers.
 *
 * Nothing here performs I/O, so the renderer, the Electron main process and the
 * tests share one implementation instead of re-deriving these rules per surface.
 */

/** Wire protocol a provider row speaks. Mirrors the runtime adapter list. */
declare const API_STYLES: readonly ["chat_completions", "responses", "anthropic_messages", "google_generative_ai", "openai_codex_responses", "pi_messages", "opencode_go"];
type CatalogApiStyle = (typeof API_STYLES)[number];

/**
 * Parse model/provider configuration from the same local agent stores the
 * session importer already scans. Secrets stay on the draft; the public
 * candidate sent to the renderer never includes a key.
 *
 * Explicit import only — D007 still forbids auto-import of `~/.pi`.
 */

declare const MODEL_CONFIG_IMPORT_SOURCES: readonly ["claude-code", "opencode", "codex", "pi", "cc-switch"];
type ModelConfigImportSource = (typeof MODEL_CONFIG_IMPORT_SOURCES)[number];
type ModelConfigImportCandidate = {
    source: ModelConfigImportSource;
    externalId: string;
    name: string;
    baseUrl: string | null;
    apiStyle: CatalogApiStyle;
    modelIds: string[];
    hasSecret: boolean;
};

type RacpModelCatalogStatus = {
    loaded: boolean;
    source: "bundled" | "remote" | "empty";
    fetchedAt?: string;
    providerCount: number;
    modelCount: number;
    lastError?: string;
};
type RacpModelList = {
    models: ModelInfo[];
    source?: string;
    error?: unknown;
} & Record<string, unknown>;

/** The operation catalog (spec §6): one entry per operation, no profiles. */
declare const RACP_OPERATIONS: {
    "provider/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        providers: ProviderPublic[];
    }>>;
    "provider/reorder": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        targetId: Type.TString;
        placement: Type.TUnion<[Type.TLiteral<"before">, Type.TLiteral<"after">]>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "provider/create": RacpOperationDefinition<Type.TObject<{
        vendorKey: Type.TOptional<Type.TString>;
        type: Type.TOptional<Type.TUnion<[Type.TLiteral<"native">, Type.TLiteral<"openai_compatible">, Type.TLiteral<"custom">]>>;
        protocol: Type.TOptional<Type.TString>;
        baseUrl: Type.TOptional<Type.TString>;
        authKind: Type.TOptional<Type.TString>;
        models: Type.TOptional<Type.TArray<Type.TUnsafe<ModelBinding>>>;
        defaultModelId: Type.TOptional<Type.TString>;
        secretValue: Type.TOptional<Type.TString>;
        apiStyle: Type.TOptional<Type.TString>;
        oauthAccountLabel: Type.TOptional<Type.TString>;
        headers: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
        supportsReasoning: Type.TOptional<Type.TBoolean>;
        supportedThinkingLevels: Type.TOptional<Type.TArray<Type.TUnsafe<"low" | "medium" | "high" | "off" | "minimal" | "xhigh" | "max">>>;
        contextWindow: Type.TOptional<Type.TNumber>;
        maxOutputTokens: Type.TOptional<Type.TNumber>;
        temperature: Type.TOptional<Type.TNumber>;
        name: Type.TString;
    }>, Type.TUnsafe<{
        provider: ProviderPublic;
    }>>;
    "provider/update": RacpOperationDefinition<Type.TObject<{
        vendorKey: Type.TOptional<Type.TString>;
        type: Type.TOptional<Type.TUnion<[Type.TLiteral<"native">, Type.TLiteral<"openai_compatible">, Type.TLiteral<"custom">]>>;
        protocol: Type.TOptional<Type.TString>;
        baseUrl: Type.TOptional<Type.TString>;
        authKind: Type.TOptional<Type.TString>;
        models: Type.TOptional<Type.TArray<Type.TUnsafe<ModelBinding>>>;
        defaultModelId: Type.TOptional<Type.TString>;
        secretValue: Type.TOptional<Type.TString>;
        apiStyle: Type.TOptional<Type.TString>;
        oauthAccountLabel: Type.TOptional<Type.TString>;
        headers: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
        supportsReasoning: Type.TOptional<Type.TBoolean>;
        supportedThinkingLevels: Type.TOptional<Type.TArray<Type.TUnsafe<"low" | "medium" | "high" | "off" | "minimal" | "xhigh" | "max">>>;
        contextWindow: Type.TOptional<Type.TNumber>;
        maxOutputTokens: Type.TOptional<Type.TNumber>;
        temperature: Type.TOptional<Type.TNumber>;
        id: Type.TString;
        name: Type.TOptional<Type.TString>;
        enabled: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        provider: ProviderPublic | null;
    }>>;
    "provider/setModelContextPercent": RacpOperationDefinition<Type.TObject<{
        providerId: Type.TString;
        modelId: Type.TString;
        percent: Type.TInteger;
    }>, Type.TUnsafe<{
        provider: ProviderPublic;
    }>>;
    "provider/delete": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "provider/setSecret": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        secretValue: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        provider: ProviderPublic | null;
    }>>;
    "provider/testConnection": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        ok: boolean;
        network?: string;
        status?: number;
        errorCode?: string;
        message?: string;
    }>>;
    "provider/listModels": RacpOperationDefinition<Type.TObject<{
        providerId: Type.TOptional<Type.TString>;
        baseUrl: Type.TOptional<Type.TString>;
        apiKey: Type.TOptional<Type.TString>;
        apiStyle: Type.TOptional<Type.TString>;
        headers: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
        source: Type.TOptional<Type.TUnion<[Type.TLiteral<"cache">, Type.TLiteral<"refresh">]>>;
    }>, Type.TUnsafe<RacpModelList>>;
    "provider/lookupModel": RacpOperationDefinition<Type.TObject<{
        modelId: Type.TString;
        baseUrl: Type.TOptional<Type.TString>;
        providerId: Type.TOptional<Type.TString>;
        vendorKey: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        info: ModelInfo | null;
    }>>;
    "provider/refreshModelCatalog": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        refreshed: boolean;
        status: RacpModelCatalogStatus;
    }>>;
    "provider/modelCatalogStatus": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        status: RacpModelCatalogStatus;
    }>>;
    "provider/oauthVendors": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        vendors: OAuthVendor[];
    }>>;
    "provider/oauthStart": RacpOperationDefinition<Type.TObject<{
        vendorId: Type.TString;
    }>, Type.TObject<{
        loginId: Type.TString;
    }>>;
    "provider/oauthEvents": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
        after: Type.TInteger;
    }>, Type.TUnsafe<{
        events: OAuthLoginEvent[];
    }>>;
    "provider/oauthRespond": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
        promptId: Type.TString;
        value: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "provider/oauthCancel": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "provider/oauthDelete": RacpOperationDefinition<Type.TObject<{
        providerId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/providerCatalog": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        entries: PluginProviderCatalogMeta[];
    }>>;
    "modelConfig/importScan": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        providers: ModelConfigImportCandidate[];
    }>>;
    "modelConfig/importRun": RacpOperationDefinition<Type.TObject<{
        items: Type.TArray<Type.TUnsafe<ModelConfigImportCandidate>>;
    }>, Type.TUnsafe<{
        imported: number;
        skipped: number;
        failed: number;
    }>>;
    "setting/get": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        settings: AppSettings;
    }>>;
    "setting/set": RacpOperationDefinition<Type.TObject<{
        patch: Type.TUnsafe<Partial<AppSettings>>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "network/testProxy": RacpOperationDefinition<Type.TObject<{
        settings: Type.TUnsafe<NetworkProxySettings>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
        error: Type.TOptional<Type.TString>;
    }>>;
    "commandShell/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<CommandShellCatalog>>;
    "secret/set": RacpOperationDefinition<Type.TObject<{
        value: Type.TString;
        secretRef: Type.TLiteral<"secret:app:typesafe-jev">;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "secret/delete": RacpOperationDefinition<Type.TObject<{
        secretRef: Type.TLiteral<"secret:app:typesafe-jev">;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "secret/has": RacpOperationDefinition<Type.TObject<{
        secretRef: Type.TLiteral<"secret:app:typesafe-jev">;
    }>, Type.TObject<{
        has: Type.TBoolean;
    }>>;
    "jev/test": RacpOperationDefinition<Type.TObject<{
        apiKey: Type.TString;
    }>, Type.TUnsafe<JevKeyCheckResult>>;
    "remoteHost/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        hosts: RemoteHostSummary[];
    }>>;
    "remoteHost/pair": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<RemoteHostPairRequest>;
    }>, Type.TUnsafe<RemoteHostPairResult>>;
    "remoteHost/bootstrap": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<RemoteHostBootstrapRequest>;
    }>, Type.TUnsafe<RemoteHostBootstrapResult>>;
    "remoteHost/reconnect": RacpOperationDefinition<Type.TObject<{
        hostKey: Type.TString;
    }>, Type.TUnsafe<{
        host: RemoteHostSummary;
    }>>;
    "remoteHost/remove": RacpOperationDefinition<Type.TObject<{
        hostKey: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "configSync/getState": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/progress": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        progress: ConfigSyncProgress | null;
    }>>;
    "configSync/configure": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncConfigureInput>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/test": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncTestInput>;
    }>, Type.TUnsafe<ConfigSyncTestResult>>;
    "configSync/syncNow": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/pause": RacpOperationDefinition<Type.TObject<{
        paused: Type.TBoolean;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/unlock": RacpOperationDefinition<Type.TObject<{
        backupPassword: Type.TString;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/approve": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncApprovalInput>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/reject": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncApprovalInput>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/mapProject": RacpOperationDefinition<Type.TObject<{
        logicalId: Type.TString;
        path: Type.TOptional<Type.TString>;
        paths: Type.TOptional<Type.TArray<Type.TString>>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/listHistory": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        history: ConfigSyncHistoryEntry[];
    }>>;
    "configSync/restore": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncRestoreInput>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/changePassword": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnsafe<ConfigSyncChangePasswordInput>;
    }>, Type.TUnsafe<ConfigSyncState>>;
    "configSync/disconnect": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<ConfigSyncState>>;
    "voice/liveStatus": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<LiveStatus>>;
    "voice/livePrepare": RacpOperationDefinition<Type.TObject<{
        requestId: Type.TString;
        bindingId: Type.TString;
        expectedSettingsRevision: Type.TInteger;
        initialMuted: Type.TBoolean;
        workTarget: Type.TOptional<Type.TObject<{
            workSessionId: Type.TString;
        }>>;
        shareSelectedSessionContext: Type.TOptional<Type.TBoolean>;
        clientId: Type.TString;
    }>, Type.TUnsafe<LivePreparedCall>>;
    "voice/liveConnect": RacpOperationDefinition<Type.TObject<{
        offerSdp: Type.TOptional<Type.TString>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<LiveConnectResult>>;
    "voice/liveReceive": RacpOperationDefinition<Type.TObject<{
        after: Type.TInteger;
        clientId: Type.TString;
    }>, Type.TUnsafe<{
        events: RacpLiveEvent[];
        next: number;
    }>>;
    "voice/liveSend": RacpOperationDefinition<Type.TObject<{
        batch: Type.TInteger;
        messages: Type.TArray<Type.TUnsafe<RacpLiveAudioMessage>>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/liveSetMuted": RacpOperationDefinition<Type.TObject<{
        muted: Type.TBoolean;
        captureEpoch: Type.TInteger;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<LiveCallView>>;
    "voice/liveReportMedia": RacpOperationDefinition<Type.TUnion<[Type.TObject<{
        kind: Type.TLiteral<"microphone-active">;
        active: Type.TBoolean;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        kind: Type.TLiteral<"phase">;
        phase: Type.TUnion<[Type.TLiteral<"connecting">, Type.TLiteral<"connected">]>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        kind: Type.TLiteral<"activity">;
        userSpeaking: Type.TOptional<Type.TBoolean>;
        assistantSpeaking: Type.TOptional<Type.TBoolean>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        kind: Type.TLiteral<"playback-activity">;
        active: Type.TBoolean;
        ready: Type.TBoolean;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        kind: Type.TLiteral<"playback-blocked">;
        blocked: Type.TBoolean;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        kind: Type.TLiteral<"released">;
        callId: Type.TString;
        clientId: Type.TString;
    }>]>, Type.TUnsafe<LiveCallView>>;
    "voice/liveReportPlayback": RacpOperationDefinition<Type.TObject<{
        cursors: Type.TArray<Type.TObject<{
            itemId: Type.TString;
            contentIndex: Type.TInteger;
            playedSamples: Type.TInteger;
            sampleRate: Type.TLiteral<24000>;
        }>>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/liveReportDelegation": RacpOperationDefinition<Type.TObject<{
        delegationId: Type.TString;
        instruction: Type.TString;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<{
        accepted: boolean;
    }>>;
    "voice/liveReportControlApplied": RacpOperationDefinition<Type.TObject<{
        actionId: Type.TString;
        applied: Type.TBoolean;
        errorCode: Type.TOptional<Type.TString>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/liveHeartbeat": RacpOperationDefinition<Type.TObject<{
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/liveEnd": RacpOperationDefinition<Type.TUnion<[Type.TObject<{
        reason: Type.TUnsafe<LiveEndReason>;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TObject<{
        requestId: Type.TString;
        reason: Type.TLiteral<"user-cancelled-start">;
        clientId: Type.TString;
    }>]>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/liveWorkResolveSelection": RacpOperationDefinition<Type.TObject<{
        selectionRef: Type.TString;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<{
        kind: "session";
        sessionId: string;
    } | {
        kind: "project";
        projectPath: string;
    }>>;
    "voice/liveWorkStopOperation": RacpOperationDefinition<Type.TObject<{
        operationId: Type.TString;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<LiveWorkStopOperationResult>>;
    "voice/liveWorkCancelQueuedOperation": RacpOperationDefinition<Type.TObject<{
        operationId: Type.TString;
        callId: Type.TString;
        clientId: Type.TString;
    }>, Type.TUnsafe<LiveWorkCancelQueuedOperationResult>>;
    "plugin/views": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        views: PluginViewMeta[];
        panels: Array<{
            pluginId: string;
            title: string;
        }>;
    }>>;
    "plugin/viewOpen": RacpOperationDefinition<Type.TObject<{
        width: Type.TInteger;
        height: Type.TInteger;
        sessionId: Type.TString;
        pluginId: Type.TString;
        viewId: Type.TString;
    }>, Type.TUnsafe<{
        pageId: string;
        title: string;
    }>>;
    "plugin/openPanel": RacpOperationDefinition<Type.TObject<{
        width: Type.TInteger;
        height: Type.TInteger;
        sessionId: Type.TString;
        pluginId: Type.TString;
    }>, Type.TUnsafe<{
        pageId: string;
        title: string;
    }>>;
    "plugin/viewClose": RacpOperationDefinition<Type.TObject<{
        pageId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/getFrame": RacpOperationDefinition<Type.TObject<{
        pageId: Type.TString;
        after: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        title: string;
        tag?: string;
        picture?: {
            mimeType: string;
            data: string;
        };
    }>>;
    "plugin/input": RacpOperationDefinition<Type.TObject<{
        pageId: Type.TString;
        input: Type.TUnion<[Type.TObject<{
            type: Type.TLiteral<"tap">;
            x: Type.TNumber;
            y: Type.TNumber;
        }>, Type.TObject<{
            type: Type.TLiteral<"scroll">;
            x: Type.TNumber;
            y: Type.TNumber;
            dx: Type.TNumber;
            dy: Type.TNumber;
        }>, Type.TObject<{
            type: Type.TLiteral<"text">;
            text: Type.TString;
        }>, Type.TObject<{
            type: Type.TLiteral<"key">;
            key: Type.TUnsafe<"Enter" | "Backspace" | "Tab" | "Escape" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight">;
        }>]>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/contextCardsRead": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        cards: ContextCardGroup[];
    }>>;
    "plugin/contextCardsAction": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        pluginId: Type.TString;
        id: Type.TString;
        generation: Type.TString;
        itemId: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/composerTransform": RacpOperationDefinition<Type.TObject<{
        pluginId: Type.TString;
        id: Type.TString;
        text: Type.TString;
        modelKey: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        text: Type.TString;
    }>>;
    "browser/getPages": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        pages: BrowserState[];
    }>>;
    "browser/getFrame": RacpOperationDefinition<Type.TObject<{
        after: Type.TOptional<Type.TString>;
        sessionId: Type.TString;
        tabId: Type.TString;
    }>, Type.TUnsafe<RacpBrowserFrame>>;
    "browser/navigate": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        tabId: Type.TOptional<Type.TString>;
        url: Type.TString;
    }>, Type.TUnsafe<{
        tabId: string;
        state: BrowserState | null;
    }>>;
    "browser/action": RacpOperationDefinition<Type.TObject<{
        action: Type.TUnsafe<"stop" | "back" | "forward" | "reload">;
        sessionId: Type.TString;
        tabId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "browser/input": RacpOperationDefinition<Type.TObject<{
        input: Type.TUnion<[Type.TObject<{
            type: Type.TLiteral<"tap">;
            x: Type.TNumber;
            y: Type.TNumber;
        }>, Type.TObject<{
            type: Type.TLiteral<"scroll">;
            x: Type.TNumber;
            y: Type.TNumber;
            dx: Type.TNumber;
            dy: Type.TNumber;
        }>, Type.TObject<{
            type: Type.TLiteral<"text">;
            text: Type.TString;
        }>, Type.TObject<{
            type: Type.TLiteral<"key">;
            key: Type.TUnsafe<"Enter" | "Backspace" | "Tab" | "Escape" | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight">;
        }>]>;
        sessionId: Type.TString;
        tabId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "expert/list": RacpOperationDefinition<Type.TObject<{
        projectId: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        experts: ExpertCatalogEntry[];
    }>>;
    "expert/resolve": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        resolution: ExpertResolutionStatus | null;
    }>>;
    "expert/pendingConfirmations": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        confirmations: ExpertConfirmationRequest[];
    }>>;
    "expert/confirmResolve": RacpOperationDefinition<Type.TObject<{
        confirmationId: Type.TString;
        sessionId: Type.TString;
        actionId: Type.TString;
        note: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        confirmation: ExpertConfirmationRequest;
    }>>;
    "task/enterPlan": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        ok: true;
        task: SessionTaskSlot;
    }>>;
    "task/exitPlan": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        ok: true;
        task: SessionTaskSlot;
    }>>;
    "task/startGoal": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        objective: Type.TString;
        acceptance: Type.TOptional<Type.TString>;
        maxTurns: Type.TOptional<Type.TInteger>;
    }>, Type.TUnsafe<{
        ok: true;
        task: SessionTaskSlot;
    }>>;
    "mode/catalog": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<unknown>>;
    "mode/read": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<unknown>>;
    "mode/validate": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        source: Type.TString;
    }>, Type.TUnsafe<unknown>>;
    "mode/skills": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<unknown>>;
    "mode/runGet": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        run?: ModeRun | null;
        continue?: boolean;
    }>>;
    "mode/runControl": RacpOperationDefinition<Type.TObject<{
        action: Type.TUnsafe<ModeControlAction>;
        sessionId: Type.TString;
        runId: Type.TString;
        expectedRevision: Type.TInteger;
    }>, Type.TUnsafe<{
        run?: ModeRun | null;
        continue?: boolean;
    }>>;
    "mode/runUpdate": RacpOperationDefinition<Type.TObject<{
        input: Type.TOptional<Type.TString>;
        budget: Type.TOptional<Type.TObject<{
            maxTurns: Type.TUnion<[Type.TInteger, Type.TNull]>;
            maxTokens: Type.TUnion<[Type.TInteger, Type.TNull]>;
        }>>;
        sessionId: Type.TString;
        runId: Type.TString;
        expectedRevision: Type.TInteger;
    }>, Type.TUnsafe<{
        run?: ModeRun | null;
        continue?: boolean;
    }>>;
    "mode/runResolve": RacpOperationDefinition<Type.TObject<{
        action: Type.TUnsafe<ModeResolveAction>;
        sessionId: Type.TString;
        runId: Type.TString;
        expectedRevision: Type.TInteger;
    }>, Type.TUnsafe<{
        run?: ModeRun | null;
        continue?: boolean;
    }>>;
    "extension/commandRun": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        name: Type.TString;
        args: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "extension/uiRespond": RacpOperationDefinition<Type.TObject<{
        promptId: Type.TString;
        value: Type.TOptional<Type.TUnion<[Type.TString, Type.TBoolean]>>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/collaborationList": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<SessionCollaborationList>>;
    "session/retractPendingPrompt": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        userMessageId: Type.TString;
        turnId: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        ok: true;
        retracted: boolean;
        removedCount: number;
        reason?: string;
    }>>;
    "speech/getStatus": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<SpeechStatus>>;
    "speech/transcribe": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        attachmentId: Type.TString;
        mimeType: Type.TOptional<Type.TString>;
        language: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        text: Type.TString;
    }>>;
    "speech/synthesize": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        text: Type.TString;
        voice: Type.TOptional<Type.TString>;
        format: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        mimeType: Type.TString;
        dataUrl: Type.TOptional<Type.TString>;
    }>>;
    "voice/getModels": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        models: unknown[];
    }>>;
    "voice/downloadModel": RacpOperationDefinition<Type.TObject<{
        modelId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/deleteModel": RacpOperationDefinition<Type.TObject<{
        modelId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "voice/updateSettings": RacpOperationDefinition<Type.TObject<{
        settings: Type.TUnsafe<Record<string, unknown>>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "remoteHost/projects": RacpOperationDefinition<Type.TObject<{
        hostKey: Type.TString;
    }>, Type.TUnsafe<RemoteHostProjectsResult>>;
    "remoteHost/browseProjects": RacpOperationDefinition<Type.TObject<{
        path: Type.TOptional<Type.TString>;
        hostKey: Type.TString;
    }>, Type.TUnsafe<RemoteHostBrowseProjectsResult>>;
    "remoteHost/registerProject": RacpOperationDefinition<Type.TObject<{
        path: Type.TString;
        hostKey: Type.TString;
    }>, Type.TUnsafe<RemoteHostRegisterProjectResult>>;
    "remoteHost/sessions": RacpOperationDefinition<Type.TObject<{
        hostKey: Type.TString;
    }>, Type.TUnsafe<RemoteHostSessionsResult>>;
    "remoteHost/createSession": RacpOperationDefinition<Type.TObject<{
        projectId: Type.TString;
        title: Type.TOptional<Type.TString>;
        mode: Type.TOptional<Type.TUnsafe<NonNullable<"agent" | "ptc" | "plan" | "goal" | undefined>>>;
        permissionMode: Type.TOptional<Type.TUnsafe<NonNullable<"ask" | "accept-edits" | "auto" | undefined>>>;
        hostKey: Type.TString;
    }>, Type.TUnsafe<RemoteHostCreateSessionResult>>;
    "remoteHost/syncProviders": RacpOperationDefinition<Type.TObject<{
        providerIds: Type.TArray<Type.TString>;
        setDefault: Type.TBoolean;
        hostKey: Type.TString;
    }>, Type.TUnsafe<ProviderImportSummary>>;
    "projectGroup/createRemote": RacpOperationDefinition<Type.TObject<{
        name: Type.TString;
        path: Type.TString;
        hostKey: Type.TString;
    }>, Type.TUnsafe<{
        group: ProjectGroupRecord;
    }>>;
    "session/searchContext": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        messageId: Type.TString;
        query: Type.TString;
        direction: Type.TOptional<Type.TUnsafe<NonNullable<"after" | "around" | "before" | undefined>>>;
    }>, Type.TUnsafe<SessionSearchContext>>;
    "session/usageCost": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<SessionUsageCost>>;
    "session/collaboration": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<SessionCollaborationSummary>>;
    "session/moveProject": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        projectId: Type.TUnion<[Type.TString, Type.TNull]>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/deleteMessage": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        messageId: Type.TString;
    }>, Type.TUnsafe<{
        ok: true;
        deleted: boolean;
        deletedCount: number;
    }>>;
    "session/replaceMessages": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        messages: Type.TArray<Type.TUnsafe<UiMessage>>;
    }>, Type.TUnsafe<unknown>>;
    "session/importScan": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        sessions: ImportCandidate[];
        truncated?: Partial<Record<ImportSource, number>>;
    }>>;
    "session/importRun": RacpOperationDefinition<Type.TObject<{
        items: Type.TArray<Type.TUnsafe<ImportCandidate>>;
    }>, Type.TUnsafe<ImportRunResult>>;
    "turn/reorder": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
        direction: Type.TUnion<[Type.TLiteral<"up">, Type.TLiteral<"down">]>;
    }>, Type.TUnsafe<{
        moved: boolean;
    }>>;
    "subagentRun/list": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        subagents: SubagentLiveSummary[];
        pendingDeliveryCount: number;
    }>>;
    "subagentRun/stop": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        delegationIds: Type.TOptional<Type.TArray<Type.TString>>;
    }>, Type.TUnsafe<AgentStopSubagentsResponse>>;
    "backgroundTask/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<BackgroundTasksListResult>>;
    "backgroundTask/output": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        stdoutOffset: Type.TOptional<Type.TInteger>;
        stderrOffset: Type.TOptional<Type.TInteger>;
    }>, Type.TUnsafe<BackgroundTaskOutput>>;
    "backgroundTask/stop": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        ok: boolean;
        found: boolean;
    }>>;
    "backgroundTask/stopSession": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        ok: boolean;
        stopped: number;
    }>>;
    "backgroundTask/cancelContinuation": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "goal/get": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<GoalResult>>;
    "goal/start": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        objective: Type.TString;
        acceptance: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        budget: Type.TOptional<Type.TObject<{
            maxTurns: Type.TUnion<[Type.TInteger, Type.TNull]>;
            maxTokens: Type.TUnion<[Type.TInteger, Type.TNull]>;
        }>>;
    }>, Type.TUnsafe<GoalResult>>;
    "goal/update": RacpOperationDefinition<Type.TObject<{
        objective: Type.TOptional<Type.TString>;
        acceptance: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        maxTurns: Type.TOptional<Type.TUnion<[Type.TInteger, Type.TNull]>>;
        maxTokens: Type.TOptional<Type.TUnion<[Type.TInteger, Type.TNull]>>;
        sessionId: Type.TString;
        expectedRevision: Type.TInteger;
    }>, Type.TUnsafe<GoalResult>>;
    "goal/setStatus": RacpOperationDefinition<Type.TObject<{
        status: Type.TUnsafe<SessionGoalStatus>;
        sessionId: Type.TString;
        expectedRevision: Type.TInteger;
    }>, Type.TUnsafe<GoalSetStatusResult>>;
    "goal/clear": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "worktree/preview": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<WorktreeMergePreview>>;
    "worktree/merge": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        previewToken: Type.TString;
    }>, Type.TUnsafe<WorktreeMergeOutcome>>;
    "worktree/sync": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<WorktreeSyncOutcome>>;
    "worktree/behind": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<{
        commits: number;
    }>>;
    "worktree/behindAll": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<WorktreeBehindCounts>>;
    "worktree/pendingWork": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<WorktreePendingWork>>;
    "worktree/setupLog": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<WorktreeSetupLog>>;
    "worktree/probe": RacpOperationDefinition<Type.TObject<{
        projectId: Type.TString;
    }>, Type.TUnsafe<WorktreeProbeResult>>;
    "worktree/setupCommandGet": RacpOperationDefinition<Type.TObject<{
        projectId: Type.TString;
    }>, Type.TUnsafe<{
        command: string | null;
    }>>;
    "worktree/setupCommandSet": RacpOperationDefinition<Type.TObject<{
        projectId: Type.TString;
        command: Type.TUnion<[Type.TString, Type.TNull]>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "workspace/resolveRef": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        ref: Type.TString;
        allowDirectory: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<FsChatRefResolveResult>>;
    "workspace/index": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<FsIndexResult>>;
    "workspace/search": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        query: Type.TString;
    }>, Type.TUnsafe<FsIndexResult>>;
    "workspace/reviewTurns": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        before: Type.TOptional<Type.TNumber>;
        limit: Type.TOptional<Type.TInteger>;
    }>, Type.TUnsafe<ReviewTurnsPage>>;
    "workspace/reviewChanges": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        turnId: Type.TOptional<Type.TString>;
        snapshotId: Type.TOptional<Type.TString>;
        offset: Type.TOptional<Type.TInteger>;
        limit: Type.TOptional<Type.TInteger>;
    }>, Type.TUnsafe<ReviewChangesPage>>;
    "workspace/reviewContext": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        snapshotId: Type.TString;
        context: Type.TUnsafe<ReviewContextLines>;
    }>, Type.TUnsafe<ReviewContextResult>>;
    "workspace/reviewRollback": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        snapshotId: Type.TString;
    }>, Type.TUnsafe<ReviewRollbackResult>>;
    "workspace/reviewRollbackFile": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        snapshotId: Type.TString;
    }>, Type.TUnsafe<ReviewFileRollbackResult>>;
    "composer/commands": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TOptional<Type.TString>;
        mode: Type.TOptional<Type.TString>;
        skillsOnly: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        commands: ComposerCommand[];
    }>>;
    "stat/getTokenUsageHistory": RacpOperationDefinition<Type.TObject<{
        startDate: Type.TOptional<Type.TNumber>;
        endDate: Type.TOptional<Type.TNumber>;
        bucket: Type.TOptional<Type.TUnion<[Type.TLiteral<"day">, Type.TLiteral<"week">, Type.TLiteral<"month">]>>;
    }>, Type.TUnsafe<TokenUsageHistoryResult>>;
    "projectGroup/create": RacpOperationDefinition<Type.TObject<{
        name: Type.TString;
        folders: Type.TArray<Type.TString>;
    }>, Type.TUnsafe<{
        group: ProjectGroupRecord;
    }>>;
    "projectGroup/rename": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
        name: Type.TString;
    }>, Type.TUnsafe<{
        group: ProjectGroupRecord;
    }>>;
    "projectGroup/update": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
        name: Type.TString;
        folders: Type.TArray<Type.TString>;
        primary: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        group: ProjectGroupRecord;
    }>>;
    "projectGroup/memoryGet": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
    }>, Type.TUnsafe<{
        memory: ProjectMemory;
    }>>;
    "projectGroup/memorySave": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
        entries: Type.TArray<Type.TUnsafe<ProjectMemoryEntry>>;
    }>, Type.TUnsafe<{
        memory: ProjectMemory;
    }>>;
    "projectGroup/instructionsGet": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
    }>, Type.TUnsafe<{
        content: string;
    }>>;
    "projectGroup/instructionsSave": RacpOperationDefinition<Type.TObject<{
        groupId: Type.TString;
        content: Type.TString;
    }>, Type.TUnsafe<{
        content: string;
    }>>;
    "project/memoryGet": RacpOperationDefinition<Type.TObject<{
        projectPath: Type.TString;
    }>, Type.TUnsafe<{
        memory: ProjectMemory;
    }>>;
    "project/memorySave": RacpOperationDefinition<Type.TObject<{
        projectPath: Type.TString;
        entries: Type.TArray<Type.TUnsafe<ProjectMemoryEntry>>;
    }>, Type.TUnsafe<{
        memory: ProjectMemory;
    }>>;
    "project/remove": RacpOperationDefinition<Type.TObject<{
        path: Type.TString;
        deleteGroup: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        removed: boolean;
        sessionsRemoved: number;
        removedPaths?: string[];
    }>>;
    "project/clone": RacpOperationDefinition<Type.TObject<{
        url: Type.TString;
        parentPath: Type.TString;
    }>, Type.TUnsafe<{
        path: string;
        name: string;
    }>>;
    "notification/list": RacpOperationDefinition<Type.TObject<{
        unreadOnly: Type.TOptional<Type.TBoolean>;
        limit: Type.TOptional<Type.TInteger>;
    }>, Type.TUnsafe<NotificationListResult>>;
    "notification/markRead": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "notification/markAllRead": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "notification/clear": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "update/getState": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<UpdateState>>;
    "update/check": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<UpdateState>>;
    "update/download": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<UpdateState>>;
    "update/install": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        accepted: Type.TLiteral<true>;
    }>>;
    "update/dismiss": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "storage/get": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<StorageInfo>>;
    "storage/clearCache": RacpOperationDefinition<Type.TObject<{
        language: Type.TString;
    }>, Type.TObject<{
        accepted: Type.TLiteral<true>;
    }>>;
    "storage/removeBackup": RacpOperationDefinition<Type.TObject<{
        language: Type.TString;
    }>, Type.TObject<{
        accepted: Type.TLiteral<true>;
    }>>;
    "browserCookie/status": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<BrowserCookieImportStatus>>;
    "browserCookie/import": RacpOperationDefinition<Type.TObject<{
        profile: Type.TString;
    }>, Type.TUnsafe<BrowserCookieImportResult>>;
    "browserCookie/clear": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "computer/capabilities": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<ComputerCapabilities>>;
    "computer/requestPermission": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<ComputerCapabilities>>;
    "computer/grantDescribe": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        grant: ComputerGrantView | null;
    }>>;
    "computer/grantRevoke": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        revoked: boolean;
    }>>;
    "scheduled/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        tasks: ScheduledTask[];
    }>>;
    "scheduled/create": RacpOperationDefinition<Type.TObject<{
        prompt: Type.TString;
        title: Type.TOptional<Type.TString>;
        cadence: Type.TOptional<Type.TUnsafe<ScheduledTaskCadence>>;
        enabled: Type.TOptional<Type.TBoolean>;
        schedule: Type.TOptional<Type.TUnion<[Type.TUnsafe<ScheduledTaskSchedule>, Type.TNull]>>;
        workspacePath: Type.TOptional<Type.TString>;
        permissionMode: Type.TOptional<Type.TUnsafe<GlobalPermissionMode>>;
        thinkingLevel: Type.TOptional<Type.TUnion<[Type.TUnsafe<NonNullable<"low" | "medium" | "high" | "off" | "minimal" | "xhigh" | "max" | "omit" | undefined>>, Type.TNull]>>;
        sessionMode: Type.TOptional<Type.TUnsafe<NonNullable<ScheduledSessionMode | undefined>>>;
        targetSessionId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        providerId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        modelId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    }>, Type.TUnsafe<{
        task: ScheduledTask;
    }>>;
    "scheduled/update": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        prompt: Type.TOptional<Type.TString>;
        title: Type.TOptional<Type.TString>;
        cadence: Type.TOptional<Type.TUnsafe<ScheduledTaskCadence>>;
        enabled: Type.TOptional<Type.TBoolean>;
        schedule: Type.TOptional<Type.TUnion<[Type.TUnsafe<ScheduledTaskSchedule>, Type.TNull]>>;
        workspacePath: Type.TOptional<Type.TString>;
        permissionMode: Type.TOptional<Type.TUnsafe<GlobalPermissionMode>>;
        thinkingLevel: Type.TOptional<Type.TUnion<[Type.TUnsafe<NonNullable<"low" | "medium" | "high" | "off" | "minimal" | "xhigh" | "max" | "omit" | undefined>>, Type.TNull]>>;
        sessionMode: Type.TOptional<Type.TUnsafe<NonNullable<ScheduledSessionMode | undefined>>>;
        targetSessionId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        providerId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        modelId: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    }>, Type.TUnsafe<{
        task: ScheduledTask;
    }>>;
    "scheduled/delete": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "scheduled/execute": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        sessionId: string;
    }>>;
    "scheduled/listRuns": RacpOperationDefinition<Type.TObject<{
        taskId: Type.TOptional<Type.TString>;
        limit: Type.TOptional<Type.TInteger>;
        latestPerTask: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        runs: ScheduledTaskRun[];
    }>>;
    "scheduled/targets": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        projects: ProjectRecord[];
        sessions: RacpScheduledSession[];
    }>>;
    "plugin/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        plugins: PluginSummary[];
    }>>;
    "plugin/services": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        services: PluginServiceStatus[];
    }>>;
    "plugin/themes": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        themes: PluginTheme[];
    }>>;
    "plugin/scenicThemesDestinations": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        destinations: PluginScenicThemesDestinationMeta[];
    }>>;
    "plugin/scenicThemesSetBlur": RacpOperationDefinition<Type.TObject<{
        pluginId: Type.TString;
        themeId: Type.TString;
        blur: Type.TInteger;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/enable": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/disable": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/uninstall": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/setAutoUpdate": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/setScope": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        scope: Type.TUnsafe<ActivationScope>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/settingsGet": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        settings: PluginSettingDefinition[];
    }>>;
    "plugin/settingsSet": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        settings: Type.TUnsafe<Record<string, unknown>>;
    }>, Type.TUnsafe<{
        settings: PluginSettingDefinition[];
    }>>;
    "plugin/reload": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        review?: PluginPermissionReview;
    }>>;
    "plugin/reloadConfirm": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        grantedPermissions: Type.TArray<Type.TString>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "plugin/installFromPackage": RacpOperationDefinition<Type.TObject<{
        attachmentId: Type.TString;
    }>, Type.TUnsafe<{
        result: PluginInstallResult;
    }>>;
    "market/refresh": RacpOperationDefinition<Type.TObject<{
        force: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        pluginCount: number;
    } & Record<string, unknown>>>;
    "market/search": RacpOperationDefinition<Type.TObject<{
        query: Type.TOptional<Type.TString>;
        category: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        plugins: MarketPluginSummary[];
    } & Record<string, unknown>>>;
    "market/browse": RacpOperationDefinition<Type.TObject<{
        query: Type.TUnsafe<MarketBrowseQuery>;
    }>, Type.TUnsafe<MarketBrowseResult>>;
    "market/getDetail": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        plugin: MarketPluginDetail;
    }>>;
    "market/install": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        version: Type.TOptional<Type.TString>;
        enable: Type.TOptional<Type.TBoolean>;
        autoUpdate: Type.TOptional<Type.TBoolean>;
        grantedPermissions: Type.TOptional<Type.TArray<Type.TString>>;
    }>, Type.TUnsafe<{
        result: PluginInstallResult;
    }>>;
    "market/installProgress": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        progress: PluginInstallProgress | null;
    }>>;
    "market/cancelInstall": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        cancelled: boolean;
        id: string;
    }>>;
    "market/checkUpdates": RacpOperationDefinition<Type.TObject<{
        refreshRemote: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        updates: unknown[];
        plugins: PluginSummary[];
    }>>;
    "market/applyUpdates": RacpOperationDefinition<Type.TObject<{
        onlyAuto: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        results: PluginInstallResult[];
        plugins: PluginSummary[];
    }>>;
    "market/reviewSummaries": RacpOperationDefinition<Type.TObject<{
        pluginIds: Type.TArray<Type.TString>;
    }>, Type.TUnsafe<{
        summaries: Record<string, PluginReviewSummary>;
    }>>;
    "market/reviewTickers": RacpOperationDefinition<Type.TObject<{
        pluginIds: Type.TArray<Type.TString>;
    }>, Type.TUnsafe<{
        tickers: Record<string, PluginReviewTicker>;
    }>>;
    "market/reviews": RacpOperationDefinition<Type.TObject<{
        query: Type.TUnsafe<PluginReviewQuery>;
    }>, Type.TUnsafe<PluginReviewPage>>;
    "projectGroup/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        groups: ProjectGroupRecord[];
    }>>;
    "mcp/list": RacpOperationDefinition<Type.TObject<{
        catalogOnly: Type.TOptional<Type.TBoolean>;
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        servers: McpServerRecord[];
        statuses: McpServerStatus[];
    }>>;
    "mcp/upsert": RacpOperationDefinition<Type.TObject<{
        server: Type.TUnsafe<McpServerInput>;
    }>, Type.TUnsafe<{
        server: McpServerRecord;
    }>>;
    "mcp/remove": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "mcp/setEnabled": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "mcp/setScope": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        scope: Type.TUnsafe<ActivationScope>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "mcp/transfer": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        from: Type.TObject<{
            level: Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>;
            projectPath: Type.TOptional<Type.TString>;
        }>;
        to: Type.TObject<{
            level: Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>;
            projectPath: Type.TOptional<Type.TString>;
        }>;
    }>, Type.TUnsafe<{
        server: McpServerRecord;
    }>>;
    "mcp/test": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
    }>, Type.TUnsafe<{
        status: McpServerStatus;
    }>>;
    "mcp/marketSearch": RacpOperationDefinition<Type.TObject<{
        query: Type.TString;
        sources: Type.TArray<Type.TUnsafe<MarketSource>>;
        more: Type.TOptional<Type.TBoolean>;
    }>, Type.TUnsafe<{
        entries: McpCatalogEntry[];
        failedSources?: string[];
        exhausted?: boolean;
    }>>;
    "mcp/importScan": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<RacpImportScan>>;
    "mcp/importRun": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        mode: Type.TOptional<Type.TUnion<[Type.TLiteral<"copy">, Type.TLiteral<"link">]>>;
        items: Type.TArray<Type.TUnsafe<RacpImportCandidate>>;
    }>, Type.TUnsafe<RacpImportResult>>;
    "mcp/oauthStart": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
    }>, Type.TObject<{
        loginId: Type.TString;
    }>>;
    "mcp/oauthEvents": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
        after: Type.TInteger;
    }>, Type.TUnsafe<{
        events: McpOAuthLoginEvent[];
    }>>;
    "mcp/oauthRespond": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
        url: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "mcp/oauthCancel": RacpOperationDefinition<Type.TObject<{
        loginId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "skill/list": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        skills: UserSkillRecord[];
    }>>;
    "skill/builtinList": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        builtins: BuiltinSkillRecord[];
    }>>;
    "skill/builtinSetEnabled": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TUnsafe<{
        id: string;
        enabled: boolean;
    }>>;
    "skill/read": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
    }>, Type.TUnsafe<{
        skill: UserSkillRecord | null;
        body?: string;
    }>>;
    "skill/create": RacpOperationDefinition<Type.TObject<{
        skill: Type.TUnsafe<UserSkillInput>;
    }>, Type.TUnsafe<{
        skill: UserSkillRecord;
    }>>;
    "skill/update": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        skill: Type.TUnsafe<Omit<UserSkillInput, "id">>;
    }>, Type.TUnsafe<{
        skill: UserSkillRecord;
    }>>;
    "skill/remove": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "skill/setEnabled": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "skill/setScope": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        scope: Type.TUnsafe<ActivationScope>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "skill/transfer": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        from: Type.TObject<{
            level: Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>;
            projectPath: Type.TOptional<Type.TString>;
        }>;
        to: Type.TObject<{
            level: Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>;
            projectPath: Type.TOptional<Type.TString>;
        }>;
    }>, Type.TUnsafe<{
        skill: UserSkillRecord;
    }>>;
    "skill/marketSearch": RacpOperationDefinition<Type.TObject<{
        query: Type.TString;
        sources: Type.TArray<Type.TUnsafe<{
            id: string;
            name: string;
            url: string;
        }>>;
    }>, Type.TUnsafe<{
        entries: SkillCatalogEntry[];
        failedSources?: string[];
    } & Record<string, unknown>>>;
    "skill/marketFetch": RacpOperationDefinition<Type.TObject<{
        entry: Type.TUnsafe<SkillCatalogEntry>;
    }>, Type.TUnsafe<{
        name?: string;
        description?: string;
        body: string;
        resources?: Array<{
            path: string;
            body: string;
        }>;
    }>>;
    "skill/import": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        attachmentId: Type.TString;
    }>, Type.TUnsafe<{
        skill: UserSkillRecord;
    }>>;
    "skill/importScan": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<RacpImportScan>>;
    "skill/importRun": RacpOperationDefinition<Type.TObject<{
        level: Type.TOptional<Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>>;
        projectPath: Type.TOptional<Type.TString>;
        mode: Type.TOptional<Type.TUnion<[Type.TLiteral<"copy">, Type.TLiteral<"link">]>>;
        items: Type.TArray<Type.TUnsafe<RacpImportCandidate>>;
    }>, Type.TUnsafe<RacpImportResult>>;
    "subagent/list": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        subagents: UserSubagentRecord[];
    }>>;
    "subagent/catalog": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TOptional<Type.TString>;
        mode: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        subagents: SubagentDefinition[];
        builtins: Array<SubagentDefinition & {
            enabled: boolean;
        }>;
        diagnostics: unknown[];
        projectPath: string | null;
    }>>;
    "subagent/read": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TUnsafe<{
        subagent: UserSubagentRecord | null;
        body?: string;
    }>>;
    "subagent/create": RacpOperationDefinition<Type.TObject<{
        subagent: Type.TUnsafe<UserSubagentInput>;
    }>, Type.TUnsafe<{
        subagent: UserSubagentRecord;
    }>>;
    "subagent/update": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        subagent: Type.TUnsafe<Omit<UserSubagentInput, "id">>;
    }>, Type.TUnsafe<{
        subagent: UserSubagentRecord;
    }>>;
    "subagent/remove": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "subagent/setEnabled": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "subagent/setBuiltinEnabled": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        enabled: Type.TBoolean;
    }>, Type.TUnsafe<{
        id: string;
        enabled: boolean;
    }>>;
    "subagent/setScope": RacpOperationDefinition<Type.TObject<{
        id: Type.TString;
        scope: Type.TUnsafe<ActivationScope>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "agent/instructionsGet": RacpOperationDefinition<Type.TObject<{
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        global: AgentInstructionFile;
        project?: AgentInstructionFile;
    }>>;
    "agent/instructionsSave": RacpOperationDefinition<Type.TObject<{
        scope: Type.TUnion<[Type.TLiteral<"global">, Type.TLiteral<"project">]>;
        content: Type.TString;
        projectPath: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        file: AgentInstructionFile;
    }>>;
    "terminal/open": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        cols: Type.TOptional<Type.TInteger>;
        rows: Type.TOptional<Type.TInteger>;
        terminalId: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        terminalId: Type.TString;
        replay: Type.TString;
        cols: Type.TInteger;
        rows: Type.TInteger;
    }>>;
    "terminal/input": RacpOperationDefinition<Type.TObject<{
        terminalId: Type.TString;
        data: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "terminal/resize": RacpOperationDefinition<Type.TObject<{
        terminalId: Type.TString;
        cols: Type.TInteger;
        rows: Type.TInteger;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "terminal/close": RacpOperationDefinition<Type.TObject<{
        terminalId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "turn/start": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        idempotencyKey: Type.TOptional<Type.TString>;
        admission: Type.TOptional<Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>>;
        input: Type.TObject<{
            text: Type.TString;
            attachments: Type.TOptional<Type.TArray<Type.TString>>;
            sessionMessageId: Type.TOptional<Type.TString>;
            messageId: Type.TOptional<Type.TString>;
            startGoal: Type.TOptional<Type.TBoolean>;
        }>;
        context: Type.TObject<{
            requestId: Type.TString;
            idempotencyKey: Type.TOptional<Type.TString>;
            expectedRevision: Type.TOptional<Type.TInteger>;
            traceparent: Type.TOptional<Type.TString>;
        }>;
    }>, Type.TObject<{
        accepted: Type.TLiteral<true>;
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
        cursor: Type.TObject<{
            epoch: Type.TString;
            sequence: Type.TInteger;
        }>;
        promotion: Type.TOptional<Type.TLiteral<"degraded">>;
    }>>;
    "turn/steer": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
        input: Type.TObject<{
            text: Type.TString;
            attachments: Type.TOptional<Type.TArray<Type.TString>>;
        }>;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "turn/get": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "turn/stop": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "turn/interrupt": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "turn/cancel": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "turn/prioritize": RacpOperationDefinition<Type.TObject<{
        turnId: Type.TString;
    }>, Type.TObject<{
        turn: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
            admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
            queuePosition: Type.TOptional<Type.TInteger>;
            effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            idempotencyKey: Type.TOptional<Type.TString>;
            startedAt: Type.TOptional<Type.TString>;
            endedAt: Type.TOptional<Type.TString>;
            error: Type.TOptional<Type.TObject<{
                code: Type.TString;
                message: Type.TString;
                retriable: Type.TBoolean;
                traceId: Type.TString;
                details: Type.TOptional<Type.TUnknown>;
            }>>;
        }>;
    }>>;
    "approval/respond": RacpOperationDefinition<Type.TObject<{
        approvalId: Type.TString;
        decision: Type.TUnion<[Type.TLiteral<"allow-once">, Type.TLiteral<"allow-session">, Type.TLiteral<"deny">, Type.TLiteral<"approve">, Type.TLiteral<"reject">]>;
        permissionMode: Type.TOptional<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>;
        context: Type.TObject<{
            requestId: Type.TString;
            idempotencyKey: Type.TOptional<Type.TString>;
            expectedRevision: Type.TOptional<Type.TInteger>;
            traceparent: Type.TOptional<Type.TString>;
        }>;
    }>, Type.TObject<{
        approvalId: Type.TString;
        status: Type.TUnion<[Type.TLiteral<"resolved">, Type.TLiteral<"expired">, Type.TLiteral<"canceled">]>;
        decision: Type.TOptional<Type.TUnion<[Type.TLiteral<"allow-once">, Type.TLiteral<"allow-session">, Type.TLiteral<"deny">, Type.TLiteral<"approve">, Type.TLiteral<"reject">]>>;
        permissionMode: Type.TOptional<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>;
        alreadyResolved: Type.TBoolean;
        revision: Type.TInteger;
    }>>;
    "input/respond": RacpOperationDefinition<Type.TObject<{
        inputId: Type.TString;
        answers: Type.TArray<Type.TUnion<[Type.TArray<Type.TString>, Type.TNull]>>;
        context: Type.TObject<{
            requestId: Type.TString;
            idempotencyKey: Type.TOptional<Type.TString>;
            expectedRevision: Type.TOptional<Type.TInteger>;
            traceparent: Type.TOptional<Type.TString>;
        }>;
    }>, Type.TUnsafe<unknown>>;
    "attachment/create": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TOptional<Type.TString>;
        name: Type.TString;
        mimeType: Type.TString;
        sizeBytes: Type.TInteger;
        sha256: Type.TString;
    }>, Type.TObject<{
        attachment: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TOptional<Type.TString>;
            name: Type.TString;
            mimeType: Type.TString;
            sizeBytes: Type.TInteger;
            sha256: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"pending">, Type.TLiteral<"ready">, Type.TLiteral<"expired">, Type.TLiteral<"rejected">]>;
            expiresAt: Type.TString;
        }>;
    }>>;
    "attachment/append": RacpOperationDefinition<Type.TObject<{
        attachmentId: Type.TString;
        offset: Type.TInteger;
        data: Type.TString;
    }>, Type.TObject<{
        receivedBytes: Type.TInteger;
    }>>;
    "attachment/complete": RacpOperationDefinition<Type.TObject<{
        attachmentId: Type.TString;
    }>, Type.TObject<{
        attachment: Type.TObject<{
            id: Type.TString;
            sessionId: Type.TOptional<Type.TString>;
            name: Type.TString;
            mimeType: Type.TString;
            sizeBytes: Type.TInteger;
            sha256: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"pending">, Type.TLiteral<"ready">, Type.TLiteral<"expired">, Type.TLiteral<"rejected">]>;
            expiresAt: Type.TString;
        }>;
    }>>;
    "blob/read": RacpOperationDefinition<Type.TObject<{
        ref: Type.TString;
        offset: Type.TInteger;
        length: Type.TInteger;
    }>, Type.TObject<{
        data: Type.TString;
        sizeBytes: Type.TInteger;
        eof: Type.TBoolean;
    }>>;
    "tools/advertise": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        tools: Type.TArray<Type.TUnknown>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/list": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        sessions: Type.TArray<Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>>;
    }>>;
    "session/get": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TObject<{
        session: Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>;
    }>>;
    "session/create": RacpOperationDefinition<Type.TObject<{
        mode: Type.TOptional<Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>>;
        providerId: Type.TOptional<Type.TString>;
        modelId: Type.TOptional<Type.TString>;
        thinkingLevel: Type.TOptional<Type.TString>;
        permissionMode: Type.TOptional<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>;
        title: Type.TOptional<Type.TString>;
        projectId: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        session: Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>;
    }>>;
    "session/attach": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        role: Type.TOptional<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
        after: Type.TOptional<Type.TObject<{
            epoch: Type.TString;
            sequence: Type.TInteger;
        }>>;
        includeSnapshot: Type.TOptional<Type.TBoolean>;
    }>, Type.TObject<{
        session: Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>;
        role: Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>;
        replayComplete: Type.TBoolean;
        resyncReason: Type.TOptional<Type.TUnion<[Type.TLiteral<"epoch">, Type.TLiteral<"evicted">, Type.TLiteral<"ahead">]>>;
        snapshot: Type.TOptional<Type.TObject<{
            session: Type.TObject<{
                id: Type.TString;
                title: Type.TString;
                projectId: Type.TOptional<Type.TString>;
                workspaceLabel: Type.TOptional<Type.TString>;
                mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
                status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
                planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
                permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
                activeTurnId: Type.TOptional<Type.TString>;
                queuedTurnIds: Type.TArray<Type.TString>;
                revision: Type.TInteger;
                createdAt: Type.TString;
                updatedAt: Type.TString;
            }>;
            activeTurn: Type.TOptional<Type.TObject<{
                id: Type.TString;
                sessionId: Type.TString;
                status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
                admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
                queuePosition: Type.TOptional<Type.TInteger>;
                effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
                idempotencyKey: Type.TOptional<Type.TString>;
                startedAt: Type.TOptional<Type.TString>;
                endedAt: Type.TOptional<Type.TString>;
                error: Type.TOptional<Type.TObject<{
                    code: Type.TString;
                    message: Type.TString;
                    retriable: Type.TBoolean;
                    traceId: Type.TString;
                    details: Type.TOptional<Type.TUnknown>;
                }>>;
            }>>;
            queuedTurns: Type.TArray<Type.TObject<{
                id: Type.TString;
                sessionId: Type.TString;
                status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
                admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
                queuePosition: Type.TOptional<Type.TInteger>;
                effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
                idempotencyKey: Type.TOptional<Type.TString>;
                startedAt: Type.TOptional<Type.TString>;
                endedAt: Type.TOptional<Type.TString>;
                error: Type.TOptional<Type.TObject<{
                    code: Type.TString;
                    message: Type.TString;
                    retriable: Type.TBoolean;
                    traceId: Type.TString;
                    details: Type.TOptional<Type.TUnknown>;
                }>>;
            }>>;
            items: Type.TArray<Type.TObject<{
                id: Type.TString;
                turnId: Type.TString;
                itemType: Type.TUnion<[Type.TLiteral<"message">, Type.TLiteral<"tool">, Type.TLiteral<"compaction">]>;
                status: Type.TUnion<[Type.TLiteral<"streaming">, Type.TLiteral<"completed">]>;
                sequence: Type.TOptional<Type.TInteger>;
                createdAt: Type.TString;
                parentToolCallId: Type.TOptional<Type.TString>;
                nestedParentToolCallId: Type.TOptional<Type.TString>;
                agentName: Type.TOptional<Type.TString>;
                content: Type.TUnknown;
            }>>;
            activeItems: Type.TArray<Type.TObject<{
                id: Type.TString;
                turnId: Type.TString;
                itemType: Type.TUnion<[Type.TLiteral<"message">, Type.TLiteral<"tool">, Type.TLiteral<"compaction">]>;
                status: Type.TUnion<[Type.TLiteral<"streaming">, Type.TLiteral<"completed">]>;
                sequence: Type.TOptional<Type.TInteger>;
                createdAt: Type.TString;
                parentToolCallId: Type.TOptional<Type.TString>;
                nestedParentToolCallId: Type.TOptional<Type.TString>;
                agentName: Type.TOptional<Type.TString>;
                content: Type.TUnknown;
            }>>;
            pendingApprovals: Type.TArray<Type.TObject<{
                id: Type.TString;
                sessionId: Type.TString;
                turnId: Type.TString;
                kind: Type.TUnion<[Type.TLiteral<"tool">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
                summary: Type.TString;
                expiresAt: Type.TString;
                revision: Type.TInteger;
                toolName: Type.TOptional<Type.TString>;
                risk: Type.TOptional<Type.TUnion<[Type.TLiteral<"low">, Type.TLiteral<"medium">, Type.TLiteral<"high">]>>;
                agentName: Type.TOptional<Type.TString>;
                parentToolCallId: Type.TOptional<Type.TString>;
                nestedParentToolCallId: Type.TOptional<Type.TString>;
                title: Type.TOptional<Type.TString>;
                question: Type.TOptional<Type.TString>;
                artifact: Type.TOptional<Type.TObject<{
                    relativePath: Type.TString;
                    sha256: Type.TString;
                    sizeBytes: Type.TInteger;
                }>>;
                allowedDecisions: Type.TArray<Type.TUnion<[Type.TLiteral<"allow-once">, Type.TLiteral<"allow-session">, Type.TLiteral<"deny">, Type.TLiteral<"approve">, Type.TLiteral<"reject">]>>;
                allowedPermissionModes: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>>;
            }>>;
            pendingInputs: Type.TArray<Type.TObject<{
                id: Type.TString;
                sessionId: Type.TString;
                turnId: Type.TString;
                expiresAt: Type.TString;
                agentName: Type.TOptional<Type.TString>;
                parentToolCallId: Type.TOptional<Type.TString>;
                nestedParentToolCallId: Type.TOptional<Type.TString>;
                questions: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    question: Type.TString;
                    options: Type.TArray<Type.TString>;
                    multiSelect: Type.TBoolean;
                }>>;
            }>>;
            hasMoreHistory: Type.TBoolean;
            cursor: Type.TObject<{
                epoch: Type.TString;
                sequence: Type.TInteger;
            }>;
            revision: Type.TInteger;
            generatedAt: Type.TString;
        }>>;
    }>>;
    "session/history": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        beforeItemId: Type.TOptional<Type.TString>;
        limit: Type.TOptional<Type.TInteger>;
    }>, Type.TObject<{
        items: Type.TArray<Type.TObject<{
            id: Type.TString;
            turnId: Type.TString;
            itemType: Type.TUnion<[Type.TLiteral<"message">, Type.TLiteral<"tool">, Type.TLiteral<"compaction">]>;
            status: Type.TUnion<[Type.TLiteral<"streaming">, Type.TLiteral<"completed">]>;
            sequence: Type.TOptional<Type.TInteger>;
            createdAt: Type.TString;
            parentToolCallId: Type.TOptional<Type.TString>;
            nestedParentToolCallId: Type.TOptional<Type.TString>;
            agentName: Type.TOptional<Type.TString>;
            content: Type.TUnknown;
        }>>;
        hasMore: Type.TBoolean;
        revision: Type.TInteger;
    }>>;
    "session/configure": RacpOperationDefinition<Type.TObject<{
        mode: Type.TOptional<Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>>;
        providerId: Type.TOptional<Type.TString>;
        modelId: Type.TOptional<Type.TString>;
        thinkingLevel: Type.TOptional<Type.TString>;
        permissionMode: Type.TOptional<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>;
        sessionId: Type.TString;
    }>, Type.TObject<{
        session: Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>;
    }>>;
    "session/fork": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        title: Type.TOptional<Type.TString>;
        throughMessageId: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        session: Type.TObject<{
            id: Type.TString;
            title: Type.TString;
            projectId: Type.TOptional<Type.TString>;
            workspaceLabel: Type.TOptional<Type.TString>;
            mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
            status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
            planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
            permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            activeTurnId: Type.TOptional<Type.TString>;
            queuedTurnIds: Type.TArray<Type.TString>;
            revision: Type.TInteger;
            createdAt: Type.TString;
            updatedAt: Type.TString;
        }>;
    }>>;
    "session/rename": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        title: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/deriveTitle": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        title: Type.TString;
    }>, Type.TObject<{
        updated: Type.TBoolean;
    }>>;
    "session/delete": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/compact": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TObject<{
        accepted: Type.TBoolean;
    }>>;
    "session/archive": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/revoke": RacpOperationDefinition<Type.TObject<{
        deviceId: Type.TString;
    }>, Type.TObject<{
        revoked: Type.TBoolean;
    }>>;
    "project/catalog": RacpOperationDefinition<Type.TObject<{
        query: Type.TOptional<Type.TString>;
        archived: Type.TOptional<Type.TBoolean>;
        cursor: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<LanPage<LanProject>>>;
    "project/organize": RacpOperationDefinition<Type.TObject<{
        revision: Type.TString;
        name: Type.TOptional<Type.TString>;
        pinned: Type.TOptional<Type.TBoolean>;
        archived: Type.TOptional<Type.TBoolean>;
        projectId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/catalog": RacpOperationDefinition<Type.TObject<{
        query: Type.TOptional<Type.TString>;
        archived: Type.TOptional<Type.TBoolean>;
        cursor: Type.TOptional<Type.TString>;
        projectId: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<LanPage<LanSession>>>;
    "session/search": RacpOperationDefinition<Type.TObject<{
        query: Type.TString;
        cursor: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<LanPage<{
        session: LanSession;
        matches: Array<{
            messageId: string;
            role: "user" | "assistant";
            snippet: string;
        }>;
    }>>>;
    "session/organize": RacpOperationDefinition<Type.TObject<{
        revision: Type.TString;
        name: Type.TOptional<Type.TString>;
        pinned: Type.TOptional<Type.TBoolean>;
        archived: Type.TOptional<Type.TBoolean>;
        sessionId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/conversation": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<LanConversation>>;
    "session/transcript": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        cursor: Type.TString;
    }>, Type.TUnsafe<LanPage<LanMessage>>>;
    "session/models": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<LanModelCatalog>>;
    "session/selectModel": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        providerId: Type.TString;
        modelId: Type.TString;
        revision: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/selectThinking": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        level: Type.TString;
        revision: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "session/context": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<LanSessionContext>>;
    "project/list": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        projects: Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
            archived: Type.TBoolean;
        }>>;
    }>>;
    "project/register": RacpOperationDefinition<Type.TObject<{
        path: Type.TString;
    }>, Type.TObject<{
        project: Type.TIntersect<[Type.TObject<{
            id: Type.TString;
            label: Type.TString;
            archived: Type.TBoolean;
        }>, Type.TObject<{
            path: Type.TString;
        }>]>;
    }>>;
    "project/browse": RacpOperationDefinition<Type.TObject<{
        path: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        path: Type.TString;
        parent: Type.TOptional<Type.TString>;
        entries: Type.TArray<Type.TObject<{
            name: Type.TString;
            path: Type.TString;
        }>>;
    }>>;
    "workspace/list": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        path: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<{
        entries: FsEntry[];
    }>>;
    "workspace/read": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        path: Type.TOptional<Type.TString>;
    }>, Type.TUnsafe<FsReadResult>>;
    "workspace/diff": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
    }>, Type.TUnsafe<WorkspaceDiff>>;
    "workspace/toolExecute": RacpOperationDefinition<Type.TObject<{
        path: Type.TString;
        sessionId: Type.TString;
        turnId: Type.TString;
        toolCallId: Type.TString;
        toolName: Type.TUnion<[Type.TLiteral<"Read">, Type.TLiteral<"Glob">, Type.TLiteral<"Grep">, Type.TLiteral<"Write">, Type.TLiteral<"Edit">, Type.TLiteral<"Bash">]>;
        args: Type.TRecord<"^.*$", Type.TUnknown>;
        timeoutMs: Type.TOptional<Type.TInteger>;
        expectedCommandShellId: Type.TOptional<Type.TString>;
        expectedCommandShellDialect: Type.TOptional<Type.TUnion<[Type.TLiteral<"posix">, Type.TLiteral<"powershell">, Type.TLiteral<"cmd">]>>;
    }>, Type.TUnsafe<WorkspaceToolResult>>;
    "workspace/toolAbort": RacpOperationDefinition<Type.TObject<{
        sessionId: Type.TString;
        toolCallId: Type.TString;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "workspace/toolShell": RacpOperationDefinition<Type.TObject<{}>, Type.TUnsafe<{
        shell: CommandShellOption;
    }>>;
    "workspace/files": RacpOperationDefinition<Type.TUnion<[Type.TObject<{
        path: Type.TString;
        operation: Type.TUnion<[Type.TLiteral<"list">, Type.TLiteral<"read">, Type.TLiteral<"index">, Type.TLiteral<"resolve">, Type.TLiteral<"image">, Type.TLiteral<"diff">, Type.TLiteral<"instructions">]>;
        ref: Type.TOptional<Type.TString>;
        mimeType: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        path: Type.TString;
        operation: Type.TLiteral<"skills.list">;
    }>, Type.TObject<{
        path: Type.TString;
        operation: Type.TLiteral<"skills.read">;
        id: Type.TString;
    }>]>, Type.TUnsafe<unknown>>;
    "workspace/pluginFiles": RacpOperationDefinition<Type.TObject<{
        path: Type.TString;
        ref: Type.TString;
        operation: Type.TUnion<[Type.TLiteral<"list">, Type.TLiteral<"preview">]>;
        scope: Type.TArray<Type.TString>;
    }>, Type.TUnion<[Type.TObject<{
        kind: Type.TLiteral<"list">;
        entries: Type.TArray<Type.TObject<{
            name: Type.TString;
            path: Type.TString;
            isDirectory: Type.TBoolean;
            size: Type.TOptional<Type.TInteger>;
            mtimeMs: Type.TOptional<Type.TNumber>;
        }>>;
    }>, Type.TObject<{
        size: Type.TInteger;
        mtimeMs: Type.TNumber;
        kind: Type.TLiteral<"text">;
        content: Type.TString;
    }>, Type.TObject<{
        size: Type.TInteger;
        mtimeMs: Type.TNumber;
        kind: Type.TLiteral<"image">;
        dataUrl: Type.TString;
    }>, Type.TObject<{
        size: Type.TInteger;
        mtimeMs: Type.TNumber;
        kind: Type.TUnion<[Type.TLiteral<"binary">, Type.TLiteral<"tooLarge">]>;
    }>]>>;
    "connection/initialize": RacpOperationDefinition<Type.TObject<{
        protocolVersion: Type.TString;
        client: Type.TObject<{
            name: Type.TString;
            version: Type.TString;
        }>;
        bindings: Type.TArray<Type.TUnion<[Type.TLiteral<"RACP-WS">, Type.TLiteral<"RACP-HTTP">, Type.TLiteral<"RACP-GRPC">]>>;
        capabilities: Type.TObject<{
            eventReplay: Type.TOptional<Type.TBoolean>;
            approvals: Type.TOptional<Type.TBoolean>;
            inputRequests: Type.TOptional<Type.TBoolean>;
            attachments: Type.TOptional<Type.TBoolean>;
            turnQueue: Type.TOptional<Type.TBoolean>;
            hostEvents: Type.TOptional<Type.TBoolean>;
            history: Type.TOptional<Type.TBoolean>;
            toolRelay: Type.TOptional<Type.TBoolean>;
            terminal: Type.TOptional<Type.TBoolean>;
        }>;
        maxReceiveBytes: Type.TOptional<Type.TInteger>;
    }>, Type.TObject<{
        protocolVersion: Type.TString;
        server: Type.TObject<{
            name: Type.TString;
            version: Type.TString;
            hostId: Type.TOptional<Type.TString>;
            kind: Type.TOptional<Type.TUnion<[Type.TLiteral<"desktop">, Type.TLiteral<"pi-host">]>>;
        }>;
        operations: Type.TOptional<Type.TArray<Type.TString>>;
        connectionId: Type.TString;
        principal: Type.TObject<{
            subject: Type.TString;
            roles: Type.TArray<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
        }>;
        capabilities: Type.TObject<{
            eventReplay: Type.TBoolean;
            snapshot: Type.TBoolean;
            approvals: Type.TBoolean;
            inputRequests: Type.TBoolean;
            attachments: Type.TBoolean;
            serverRequests: Type.TBoolean;
            turnQueue: Type.TBoolean;
            hostEvents: Type.TBoolean;
            history: Type.TBoolean;
            remoteHostProfile: Type.TBoolean;
            toolRelay: Type.TBoolean;
            terminal: Type.TBoolean;
            workspaceTools: Type.TOptional<Type.TBoolean>;
            workspaceFiles: Type.TOptional<Type.TBoolean>;
            workspacePluginFiles: Type.TOptional<Type.TBoolean>;
            notifications: Type.TBoolean;
            bindings: Type.TArray<Type.TUnion<[Type.TLiteral<"RACP-WS">, Type.TLiteral<"RACP-HTTP">, Type.TLiteral<"RACP-GRPC">]>>;
        }>;
        limits: Type.TObject<{
            maxFrameBytes: Type.TInteger;
            maxPromptBytes: Type.TInteger;
            maxAttachmentBytes: Type.TInteger;
            maxSubscriptionsPerConnection: Type.TInteger;
            maxQueuedTurnsPerSession: Type.TInteger;
            replayWindowEvents: Type.TInteger;
            replayWindowMs: Type.TInteger;
            maxConnectedClients: Type.TInteger;
            terminalReplayRingBytes: Type.TInteger;
            maxOpenTerminalsPerSession: Type.TInteger;
        }>;
        policy: Type.TObject<{
            remoteMaxPermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
            applyCeilingToPairedDevices: Type.TBoolean;
            approvalLifetimeMs: Type.TInteger;
        }>;
    }>>;
    "connection/ping": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        ok: Type.TBoolean;
        serverTime: Type.TString;
    }>>;
    "connection/pair": RacpOperationDefinition<Type.TObject<{
        deviceLabel: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        deviceId: Type.TString;
        deviceToken: Type.TString;
        roles: Type.TArray<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
    }>>;
    "device/list": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        devices: Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"browser">, Type.TLiteral<"app">, Type.TLiteral<"desktop">]>;
            roles: Type.TArray<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
            lastSeenAt: Type.TString;
            current: Type.TBoolean;
        }>>;
    }>>;
    "device/setRoles": RacpOperationDefinition<Type.TObject<{
        deviceId: Type.TString;
        roles: Type.TArray<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
    "device/revoke": RacpOperationDefinition<Type.TObject<{
        deviceId: Type.TString;
    }>, Type.TObject<{
        revoked: Type.TBoolean;
    }>>;
    "host/list": RacpOperationDefinition<Type.TObject<{}>, Type.TObject<{
        hosts: Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
            status: Type.TUnion<[Type.TLiteral<"online">, Type.TLiteral<"offline">]>;
            lastSeenAt: Type.TString;
            protocolVersion: Type.TString;
        }>>;
    }>>;
    "events/subscribe": RacpOperationDefinition<Type.TObject<{
        scope: Type.TUnion<[Type.TLiteral<"session">, Type.TLiteral<"host">]>;
        sessionId: Type.TOptional<Type.TString>;
        after: Type.TOptional<Type.TObject<{
            epoch: Type.TString;
            sequence: Type.TInteger;
        }>>;
    }>, Type.TObject<{
        subscriptionId: Type.TString;
        scope: Type.TUnion<[Type.TLiteral<"session">, Type.TLiteral<"host">]>;
        sessionId: Type.TOptional<Type.TString>;
        starting: Type.TObject<{
            epoch: Type.TString;
            sequence: Type.TInteger;
        }>;
        replayComplete: Type.TBoolean;
        resyncReason: Type.TOptional<Type.TUnion<[Type.TLiteral<"epoch">, Type.TLiteral<"evicted">, Type.TLiteral<"ahead">]>>;
    }>>;
    "events/unsubscribe": RacpOperationDefinition<Type.TObject<{
        subscriptionId: Type.TString;
    }>, Type.TObject<{
        removed: Type.TBoolean;
    }>>;
    "events/ack": RacpOperationDefinition<Type.TObject<{
        subscriptionId: Type.TString;
        sequence: Type.TInteger;
    }>, Type.TObject<{
        ok: Type.TBoolean;
    }>>;
};
type RacpOperation = keyof typeof RACP_OPERATIONS;
type RacpParams<K extends RacpOperation> = Type.Static<(typeof RACP_OPERATIONS)[K]["params"]>;
type RacpResult<K extends RacpOperation> = Type.Static<(typeof RACP_OPERATIONS)[K]["result"]>;
/**
 * Whether a principal's roles admit an operation. Roles are additive
 * (spec §6.2): `owner` implies every other role, `approver` and
 * `controller` imply `viewer`, but `approver` does not imply `controller`
 * and vice versa.
 */
declare function rolesAllowOperation(roles: readonly RacpRole[], operation: RacpOperation): boolean;

type Static$1<T extends Type.TSchema> = Type.Static<T>;
declare const RacpInitializeResultSchema: Type.TObject<{
    protocolVersion: Type.TString;
    server: Type.TObject<{
        name: Type.TString;
        version: Type.TString;
        /** Stable identity of this Host, minted once at first start (D448). */
        hostId: Type.TOptional<Type.TString>;
        /** Absent on a 1.0 Host. For display only: clients decide from `operations`. */
        kind: Type.TOptional<Type.TUnion<[Type.TLiteral<"desktop">, Type.TLiteral<"pi-host">]>>;
    }>;
    /** Operations this Host can perform now; absent on a 1.0 Host (spec §3.1). */
    operations: Type.TOptional<Type.TArray<Type.TString>>;
    connectionId: Type.TString;
    principal: Type.TObject<{
        subject: Type.TString;
        roles: Type.TArray<Type.TUnion<[Type.TLiteral<"viewer">, Type.TLiteral<"controller">, Type.TLiteral<"approver">, Type.TLiteral<"owner">]>>;
    }>;
    capabilities: Type.TObject<{
        eventReplay: Type.TBoolean;
        snapshot: Type.TBoolean;
        approvals: Type.TBoolean;
        inputRequests: Type.TBoolean;
        attachments: Type.TBoolean;
        serverRequests: Type.TBoolean;
        turnQueue: Type.TBoolean;
        hostEvents: Type.TBoolean;
        history: Type.TBoolean;
        remoteHostProfile: Type.TBoolean;
        toolRelay: Type.TBoolean;
        terminal: Type.TBoolean;
        workspaceTools: Type.TOptional<Type.TBoolean>;
        workspaceFiles: Type.TOptional<Type.TBoolean>;
        workspacePluginFiles: Type.TOptional<Type.TBoolean>;
        notifications: Type.TBoolean;
        bindings: Type.TArray<Type.TUnion<[Type.TLiteral<"RACP-WS">, Type.TLiteral<"RACP-HTTP">, Type.TLiteral<"RACP-GRPC">]>>;
    }>;
    limits: Type.TObject<{
        maxFrameBytes: Type.TInteger;
        maxPromptBytes: Type.TInteger;
        maxAttachmentBytes: Type.TInteger;
        maxSubscriptionsPerConnection: Type.TInteger;
        maxQueuedTurnsPerSession: Type.TInteger;
        replayWindowEvents: Type.TInteger;
        replayWindowMs: Type.TInteger;
        maxConnectedClients: Type.TInteger;
        terminalReplayRingBytes: Type.TInteger;
        maxOpenTerminalsPerSession: Type.TInteger;
    }>;
    policy: Type.TObject<{
        remoteMaxPermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
        applyCeilingToPairedDevices: Type.TBoolean;
        approvalLifetimeMs: Type.TInteger;
    }>;
}>;
type RacpInitializeResult = Static$1<typeof RacpInitializeResultSchema>;

/** Canonical resources (spec §5). */

type Static<T extends Type.TSchema> = Type.Static<T>;
declare const RacpSessionSchema: Type.TObject<{
    id: Type.TString;
    title: Type.TString;
    projectId: Type.TOptional<Type.TString>;
    workspaceLabel: Type.TOptional<Type.TString>;
    mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
    status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
    planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
    permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
    activeTurnId: Type.TOptional<Type.TString>;
    queuedTurnIds: Type.TArray<Type.TString>;
    revision: Type.TInteger;
    createdAt: Type.TString;
    updatedAt: Type.TString;
}>;
type RacpSession = Static<typeof RacpSessionSchema>;
declare const RacpRemoteErrorSchema: Type.TObject<{
    code: Type.TString;
    message: Type.TString;
    retriable: Type.TBoolean;
    traceId: Type.TString;
    details: Type.TOptional<Type.TUnknown>;
}>;
type RacpRemoteError = Static<typeof RacpRemoteErrorSchema>;
declare const RacpTurnSchema: Type.TObject<{
    id: Type.TString;
    sessionId: Type.TString;
    status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
    admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
    queuePosition: Type.TOptional<Type.TInteger>;
    effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
    idempotencyKey: Type.TOptional<Type.TString>;
    startedAt: Type.TOptional<Type.TString>;
    endedAt: Type.TOptional<Type.TString>;
    error: Type.TOptional<Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        retriable: Type.TBoolean;
        traceId: Type.TString;
        details: Type.TOptional<Type.TUnknown>;
    }>>;
}>;
type RacpTurn = Static<typeof RacpTurnSchema>;
declare const RacpApprovalResultSchema: Type.TObject<{
    approvalId: Type.TString;
    status: Type.TUnion<[Type.TLiteral<"resolved">, Type.TLiteral<"expired">, Type.TLiteral<"canceled">]>;
    decision: Type.TOptional<Type.TUnion<[Type.TLiteral<"allow-once">, Type.TLiteral<"allow-session">, Type.TLiteral<"deny">, Type.TLiteral<"approve">, Type.TLiteral<"reject">]>>;
    permissionMode: Type.TOptional<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>;
    alreadyResolved: Type.TBoolean;
    revision: Type.TInteger;
}>;
type RacpApprovalResult = Static<typeof RacpApprovalResultSchema>;
declare const RacpProjectSummarySchema: Type.TObject<{
    id: Type.TString;
    label: Type.TString;
    archived: Type.TBoolean;
}>;
type RacpProjectSummary = Static<typeof RacpProjectSummarySchema>;
declare const RacpSessionSnapshotSchema: Type.TObject<{
    session: Type.TObject<{
        id: Type.TString;
        title: Type.TString;
        projectId: Type.TOptional<Type.TString>;
        workspaceLabel: Type.TOptional<Type.TString>;
        mode: Type.TUnion<[Type.TLiteral<"agent">, Type.TLiteral<"ptc">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
        status: Type.TUnion<[Type.TLiteral<"idle">, Type.TLiteral<"running">, Type.TLiteral<"waiting_permission">, Type.TLiteral<"aborted">, Type.TLiteral<"error">]>;
        planningState: Type.TUnion<[Type.TLiteral<"inactive">, Type.TLiteral<"planning">, Type.TLiteral<"awaiting_approval">]>;
        permissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
        activeTurnId: Type.TOptional<Type.TString>;
        queuedTurnIds: Type.TArray<Type.TString>;
        revision: Type.TInteger;
        createdAt: Type.TString;
        updatedAt: Type.TString;
    }>;
    activeTurn: Type.TOptional<Type.TObject<{
        id: Type.TString;
        sessionId: Type.TString;
        status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
        admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
        queuePosition: Type.TOptional<Type.TInteger>;
        effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
        idempotencyKey: Type.TOptional<Type.TString>;
        startedAt: Type.TOptional<Type.TString>;
        endedAt: Type.TOptional<Type.TString>;
        error: Type.TOptional<Type.TObject<{
            code: Type.TString;
            message: Type.TString;
            retriable: Type.TBoolean;
            traceId: Type.TString;
            details: Type.TOptional<Type.TUnknown>;
        }>>;
    }>>;
    queuedTurns: Type.TArray<Type.TObject<{
        id: Type.TString;
        sessionId: Type.TString;
        status: Type.TUnion<[Type.TLiteral<"queued">, Type.TLiteral<"running">, Type.TLiteral<"waiting_approval">, Type.TLiteral<"waiting_input">, Type.TLiteral<"completed">, Type.TLiteral<"interrupted">, Type.TLiteral<"failed">, Type.TLiteral<"canceled">]>;
        admission: Type.TUnion<[Type.TLiteral<"reject_if_busy">, Type.TLiteral<"queue">]>;
        queuePosition: Type.TOptional<Type.TInteger>;
        effectivePermissionMode: Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>;
        idempotencyKey: Type.TOptional<Type.TString>;
        startedAt: Type.TOptional<Type.TString>;
        endedAt: Type.TOptional<Type.TString>;
        error: Type.TOptional<Type.TObject<{
            code: Type.TString;
            message: Type.TString;
            retriable: Type.TBoolean;
            traceId: Type.TString;
            details: Type.TOptional<Type.TUnknown>;
        }>>;
    }>>;
    items: Type.TArray<Type.TObject<{
        id: Type.TString;
        turnId: Type.TString;
        itemType: Type.TUnion<[Type.TLiteral<"message">, Type.TLiteral<"tool">, Type.TLiteral<"compaction">]>;
        status: Type.TUnion<[Type.TLiteral<"streaming">, Type.TLiteral<"completed">]>;
        sequence: Type.TOptional<Type.TInteger>;
        createdAt: Type.TString;
        parentToolCallId: Type.TOptional<Type.TString>;
        nestedParentToolCallId: Type.TOptional<Type.TString>;
        agentName: Type.TOptional<Type.TString>;
        content: Type.TUnknown;
    }>>;
    activeItems: Type.TArray<Type.TObject<{
        id: Type.TString;
        turnId: Type.TString;
        itemType: Type.TUnion<[Type.TLiteral<"message">, Type.TLiteral<"tool">, Type.TLiteral<"compaction">]>;
        status: Type.TUnion<[Type.TLiteral<"streaming">, Type.TLiteral<"completed">]>;
        sequence: Type.TOptional<Type.TInteger>;
        createdAt: Type.TString;
        parentToolCallId: Type.TOptional<Type.TString>;
        nestedParentToolCallId: Type.TOptional<Type.TString>;
        agentName: Type.TOptional<Type.TString>;
        content: Type.TUnknown;
    }>>;
    pendingApprovals: Type.TArray<Type.TObject<{
        id: Type.TString;
        sessionId: Type.TString;
        turnId: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"tool">, Type.TLiteral<"plan">, Type.TLiteral<"goal">]>;
        summary: Type.TString;
        expiresAt: Type.TString;
        revision: Type.TInteger;
        toolName: Type.TOptional<Type.TString>;
        risk: Type.TOptional<Type.TUnion<[Type.TLiteral<"low">, Type.TLiteral<"medium">, Type.TLiteral<"high">]>>;
        agentName: Type.TOptional<Type.TString>;
        parentToolCallId: Type.TOptional<Type.TString>;
        nestedParentToolCallId: Type.TOptional<Type.TString>;
        title: Type.TOptional<Type.TString>;
        question: Type.TOptional<Type.TString>;
        artifact: Type.TOptional<Type.TObject<{
            relativePath: Type.TString;
            sha256: Type.TString;
            sizeBytes: Type.TInteger;
        }>>;
        allowedDecisions: Type.TArray<Type.TUnion<[Type.TLiteral<"allow-once">, Type.TLiteral<"allow-session">, Type.TLiteral<"deny">, Type.TLiteral<"approve">, Type.TLiteral<"reject">]>>;
        allowedPermissionModes: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"ask">, Type.TLiteral<"accept-edits">, Type.TLiteral<"auto">]>>>;
    }>>;
    pendingInputs: Type.TArray<Type.TObject<{
        id: Type.TString;
        sessionId: Type.TString;
        turnId: Type.TString;
        expiresAt: Type.TString;
        agentName: Type.TOptional<Type.TString>;
        parentToolCallId: Type.TOptional<Type.TString>;
        nestedParentToolCallId: Type.TOptional<Type.TString>;
        questions: Type.TArray<Type.TObject<{
            id: Type.TString;
            question: Type.TString;
            options: Type.TArray<Type.TString>;
            multiSelect: Type.TBoolean;
        }>>;
    }>>;
    hasMoreHistory: Type.TBoolean;
    cursor: Type.TObject<{
        epoch: Type.TString;
        sequence: Type.TInteger;
    }>;
    revision: Type.TInteger;
    generatedAt: Type.TString;
}>;
type RacpSessionSnapshot = Static<typeof RacpSessionSnapshotSchema>;

/**
 * A failure that crosses a RACP boundary. The code is a shared
 * `AppError` code (spec §13); `retriable` follows the RACP table unless the
 * thrower overrides it.
 */
declare class RacpError extends Error {
    readonly code: string;
    readonly retriable: boolean;
    readonly details?: unknown;
    constructor(code: RacpErrorCode | string, message: string, options?: {
        retriable?: boolean;
        details?: unknown;
    });
    toRemoteError(traceId: string): RacpRemoteError;
}
declare function isRacpError(value: unknown): value is RacpError;

/** One client-side transport connection: the thing `ws` (or a test pair) provides. */
interface ClientTransport {
    send(frame: string): void;
    close(code?: number, reason?: string): void;
    onMessage(handler: (frame: string) => void): void;
    onClose(handler: (info: {
        code: number;
        reason: string;
    }) => void): void;
    onError(handler: (error: Error) => void): void;
}
/** Opens a transport; rejects with a typed error when the connection cannot be made. */
type ClientTransportFactory = () => Promise<ClientTransport>;
type RacpClientState = "disconnected" | "connecting" | "connected" | "reconnecting" | "error";
type SubscriptionClosedNotice = {
    subscriptionId: string;
    error: RacpRemoteError;
    lastSafeCursor: RacpCursor;
};
type RacpClientOptions = {
    transport: ClientTransportFactory;
    client: {
        name: string;
        version: string;
    };
    /** Answer a server-initiated request (`approval/request`, `input/request`, `tool/execute`). */
    onServerRequest?: (method: string, params: unknown) => Promise<unknown>;
    onEvent?: (envelope: RacpEventEnvelope) => void;
    onSubscriptionClosed?: (notice: SubscriptionClosedNotice) => void;
    onStateChange?: (state: RacpClientState, error?: RacpError) => void;
    /** Re-establish subscriptions after a reconnect. */
    onReconnected?: (client: RacpClient) => Promise<void> | void;
    log?: (level: "info" | "warn", message: string, data?: Record<string, unknown>) => void;
    requestTimeoutMs?: number;
    reconnect?: {
        enabled: boolean;
        baseDelayMs?: number;
        maxDelayMs?: number;
        maxAttempts?: number;
    };
    sleep?: (ms: number) => Promise<void>;
};
/**
 * The `RACP-WS` client core. Requests are correlated by id, server requests
 * are answered through `onServerRequest`, and a dropped transport reconnects
 * with bounded backoff. Reconnect never re-sends an in-flight mutation: the
 * pending calls of the old connection are rejected with `HOST_DISCONNECTED`,
 * and the caller retries with the same idempotency key if it wants to (spec
 * §4.1, §10). Durable events are tracked per session so a subscription can
 * resume from its last cursor.
 */
declare class RacpClient {
    private readonly options;
    private transport;
    private keepalive;
    private lastError;
    /** Ends the current backoff wait early. */
    private skipBackoff;
    private pending;
    private counter;
    private stateValue;
    private closedByUser;
    private suspended;
    private reconnectAttempt;
    private reconnecting;
    private initializeResult;
    private readonly cursors;
    private hostCursor;
    private generation;
    private connecting;
    constructor(options: RacpClientOptions);
    get state(): RacpClientState;
    get initialized(): RacpInitializeResult | null;
    /** Last durable cursor seen for a session, for `after` on resubscribe. */
    cursorFor(sessionId: string): RacpCursor | undefined;
    cursorForHost(): RacpCursor | undefined;
    connect(): Promise<RacpInitializeResult>;
    close(): Promise<void>;
    /**
     * Run one catalog operation with its typed parameters and result. Reuse the
     * idempotency key when retrying the same intent after a lost reply.
     */
    call<K extends RacpOperation>(operation: K, params: RacpParams<K>, options?: {
        timeoutMs?: number;
        idempotencyKey?: string;
    }): Promise<RacpResult<K>>;
    /**
     * Whether the connected Host performs an operation. A 1.0 Host sends no list;
     * its fixed catalog minus the capabilities it lacks answers instead.
     */
    supports(operation: RacpOperation): boolean;
    /** Release the socket while an app is in the background; cursors are kept. */
    suspend(): void;
    /** Return to the foreground: reconnect now instead of waiting out a backoff. */
    resume(): void;
    /**
     * The device woke up, the network changed or the user came back. Verifies a
     * live connection instead of replacing it, and otherwise retries now, also
     * after a failed first connection or a spent retry budget.
     */
    wake(): void;
    request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T>;
    private send;
    /** Let go of the current transport together with everything that watches it. */
    private detach;
    private assertCurrent;
    private open;
    private handleFrame;
    private track;
    private answerServerRequest;
    private handleClose;
    private startReconnecting;
    private reconnectLoop;
    private rejectPending;
    private setState;
}

type RacpFeedOptions = {
    client: Pick<RacpClient, "request">;
    /** Replace the session's state: the first view, or replay could not close a gap. */
    onSnapshot: (snapshot: RacpSessionSnapshot) => void;
    /** Apply one event, in order and without duplicates. */
    onEvent: (envelope: RacpEventEnvelope) => void;
    /** Host events were missed; refetch lists. */
    onHostResync?: () => void;
    onError?: (error: unknown, sessionId?: string) => void;
};
/**
 * Keeps a set of session streams and the Host stream current. It resumes from a
 * cursor when the Host can replay and falls back to a snapshot when it cannot,
 * so a view only handles "replace" and "apply". Wire `handle`, `closed` and
 * `reconnected` to the matching `RacpClient` options.
 */
declare function createRacpFeed(options: RacpFeedOptions): {
    /** Follow a session, resuming from a saved cursor when the Host still can. */
    watch(sessionId: string, cursor?: RacpCursor): Promise<void>;
    unwatch(sessionId: string): Promise<void>;
    watchHost(cursor?: RacpCursor): Promise<void>;
    /** Positions to persist, so a later launch resumes instead of refetching. */
    cursors(): {
        host?: RacpCursor;
        sessions: Record<string, RacpCursor>;
    };
    /** `RacpClient` `onEvent`. */
    handle: (envelope: RacpEventEnvelope) => void;
    /** `RacpClient` `onSubscriptionClosed`. */
    closed: (notice: {
        subscriptionId: string;
    }) => void;
    /** `RacpClient` `onReconnected`: continue every stream where it stopped. */
    reconnected(): Promise<void>;
    dispose(): Promise<void>;
};
type RacpFeed = ReturnType<typeof createRacpFeed>;

/** What a pairing QR code carries. The token is single-use and short-lived. */
type NativePairing = {
    endpoints: string[];
    hostId: string;
    /** base64url X25519 public key. */
    hostPublicKey: string;
    pairingToken: string;
    expiresAt: string;
};
declare function formatPairingUri(pairing: NativePairing): string;
/** Returns `null` for anything that is not a pairing code this client understands. */
declare function parsePairingUri(uri: string): NativePairing | null;
type NoiseTransportOptions = {
    url: string;
    hostId: string;
    hostPublicKey: string;
    /** Device or pairing token, sent only inside the encrypted channel. */
    token: string;
    connectTimeoutMs?: number;
    WebSocket?: typeof WebSocket;
};
/**
 * Encrypted transport for installed apps. A wrong Host key fails the
 * connection for good: there is no plaintext fallback, and the user must pair
 * again (ADR racp-native-secure-channel).
 */
declare function noiseTransport(options: NoiseTransportOptions): ClientTransportFactory;
type PairedNativeDevice = {
    url: string;
    hostId: string;
    hostPublicKey: string;
    deviceId: string;
    deviceToken: string;
};
/** Spend a pairing code on the first endpoint that answers. Store the result in secure storage. */
declare function pairNativeDevice(pairing: NativePairing, options: {
    label: string;
    client: {
        name: string;
        version: string;
    };
    WebSocket?: typeof WebSocket;
}): Promise<PairedNativeDevice>;

type NoiseKeyPair = {
    publicKey: Uint8Array;
    secretKey: Uint8Array;
};
/** Needs a secure source; React Native apps must install `crypto.getRandomValues`. */
declare const generateNoiseKeyPair: () => NoiseKeyPair;
declare const noisePublicKey: (secretKey: Uint8Array) => Uint8Array;
declare class CipherState {
    private readonly key;
    private counter;
    constructor(key: Uint8Array);
    private nonce;
    encrypt(plaintext: Uint8Array, ad?: Uint8Array): Uint8Array;
    /** Throws on a forged, reordered or repeated message: its counter no longer fits. */
    decrypt(ciphertext: Uint8Array, ad?: Uint8Array): Uint8Array;
}
/** Attachment digests; `crypto.subtle` is missing on plain HTTP pages. */
declare const sha256Hex: (bytes: Uint8Array) => string;
/** An established channel. Frames of any size travel as ordered records. */
declare class NoiseChannel {
    private readonly sending;
    private readonly receiving;
    readonly handshakeHash: Uint8Array;
    private readonly parts;
    private received;
    constructor(sending: CipherState, receiving: CipherState, handshakeHash: Uint8Array);
    encryptMessage(plaintext: Uint8Array): Uint8Array;
    decryptMessage(ciphertext: Uint8Array): Uint8Array;
    /** Encrypt one text frame. The first plaintext byte marks the last record. */
    seal(frame: string): Uint8Array[];
    /** Feed one record; returns the frame it completes. Throws when it is not authentic or too large. */
    open(record: Uint8Array, maxFrameBytes: number): string | null;
}
type HandshakeOptions = {
    prologue: Uint8Array;
    ephemeral?: NoiseKeyPair;
};
/** The client side: `-> e, es` then `<- e, ee`. */
declare class NoiseInitiator {
    private readonly remoteStatic;
    private readonly state;
    private readonly ephemeral;
    constructor(remoteStatic: Uint8Array, options: HandshakeOptions);
    /** Leave the payload empty in production: the first message can be replayed. */
    start(payload?: Uint8Array): Uint8Array;
    /** Throws unless the Host holds the expected static key. */
    finish(message: Uint8Array): {
        channel: NoiseChannel;
        payload: Uint8Array;
    };
}
/** The Host side: answers one initiator message. */
declare function respondNoise(message: Uint8Array, local: NoiseKeyPair, options: HandshakeOptions & {
    payload?: Uint8Array;
}): {
    reply: Uint8Array;
    channel: NoiseChannel;
    payload: Uint8Array;
};
/** Binds the handshake to this protocol and one Host. */
declare function noisePrologue(subprotocol: string, hostId: string): Uint8Array;

type RacpStream = {
    sessionId?: string;
    cursor?: RacpCursor;
    subscriptionId?: string;
    paused: boolean;
    seen: Set<string>;
    ack?: number;
    acknowledging?: Promise<void>;
};
/**
 * Subscriptions with automatic acknowledgement, de-duplication and gap
 * detection. The Host closes a subscriber that leaves durable events
 * unacknowledged, so every client goes through this. It owns only its own
 * subscriptions; other raw-event consumers stay untouched.
 */
declare function createRacpSubscriptions(options: {
    client: {
        request<T = unknown>(method: string, params?: unknown): Promise<T>;
    };
    alive: () => boolean;
    handle: (event: RacpEventEnvelope) => void;
    recover: (sessionId?: string) => void;
    log: (message: string, error: unknown) => void;
}): {
    streams: Map<string, RacpStream>;
    get(sessionId?: string): RacpStream | undefined;
    remove(sessionId?: string): Promise<void>;
    subscribe(sessionId?: string, cursor?: RacpCursor): Promise<boolean>;
    handle(envelope: RacpEventEnvelope): void;
    closed(subscriptionId: string): void;
    pause(): void;
    clear(disconnected?: boolean): Promise<void>;
};

type WebSocketTransportOptions = {
    url: string;
    connectTimeoutMs?: number;
    /** Defaults to the platform `WebSocket` of browsers and React Native. */
    WebSocket?: typeof WebSocket;
};
/**
 * Transport over the platform `WebSocket`. That API cannot set headers, so the
 * credential is the browser's cookie; Node clients use the header profile in
 * `@pi-desktop/racp`.
 */
declare function webSocketTransport(options: WebSocketTransportOptions): ClientTransportFactory;

export { LAN_TEMPORARY_PROJECT, NoiseChannel, NoiseInitiator, RACP_CHUNK_BYTES, RacpClient, RacpError, base64urlnopad, createRacpFeed, createRacpSubscriptions, deviceAccessLevel, formatPairingUri, generateNoiseKeyPair, isRacpError, mayApprove, noisePrologue, noisePublicKey, noiseTransport, pairNativeDevice, parsePairingUri, respondNoise, rolesAllowOperation, sha256Hex, webSocketTransport };
export type { ClientTransport, ClientTransportFactory, DeviceAccessLevel, LanConversation, LanExpertConfirmation, LanInputRequest, LanMessage, LanModelCatalog, LanModelOption, LanPage, LanProject, LanProposal, LanSession, LanThinking, LanToolApproval, NativePairing, NoiseKeyPair, NoiseTransportOptions, PairedNativeDevice, RacpApprovalResult, RacpClientOptions, RacpClientState, RacpEventEnvelope, RacpFeed, RacpFeedOptions, RacpInitializeResult, RacpOperation, RacpParams, RacpPermissionMode, RacpResult, RacpRole, RacpSession, RacpStream, RacpTurn, SubscriptionClosedNotice, WebSocketTransportOptions };
