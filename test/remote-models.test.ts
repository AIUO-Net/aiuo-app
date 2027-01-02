import { describe, expect, it } from "vitest";

import {
  findModelOption,
  notifyRemoteModelsChanged,
  remoteModelsVersion,
  resolveInitialRemoteModel,
  resolveRemoteModels,
  sameModelRef,
  type RemoteProviderSummary,
} from "@/machines/remote-models";

describe("remote model catalog and per-machine defaults", () => {
  it("keeps supported thinking levels and hides off-only controls for new sessions", () => {
    const { items } = resolveRemoteModels([{
      id: "p", name: "P", enabled: true, authKind: "none",
      models: [
        { id: "a", thinkingLevels: ["off", "high", "max"], defaultThinkingLevel: "high" },
        { id: "b", thinkingLevels: ["off"] },
        { id: "c", thinkingLevels: ["low"], defaultThinkingLevel: "high" },
      ],
    }]);
    expect(items[0]?.thinking).toEqual({ levels: ["omit", "off", "high", "max"], level: "high" });
    expect(items[1]?.thinking).toBeUndefined();
    expect(items[2]?.thinking).toEqual({ levels: ["omit", "low"], level: "omit" });
  });

  it("resolves distinct model catalogs and defaults independently for different machines", () => {
    const machineAProviders: RemoteProviderSummary[] = [
      {
        id: "anthropic",
        name: "Anthropic",
        enabled: true,
        authKind: "api_key",
        hasSecret: true,
        models: [{ id: "claude-opus-4-6", alias: "Claude Opus 4.6" }, { id: "claude-sonnet-4-6" }],
      },
    ];
    const machineBProviders: RemoteProviderSummary[] = [
      {
        id: "openai-oauth",
        name: "ChatGPT",
        enabled: true,
        authKind: "oauth",
        hasOauth: true,
        models: [],
        defaultModelId: "gpt-5.4",
      },
      {
        id: "ollama",
        name: "Ollama",
        enabled: true,
        authKind: "none",
        hasSecret: false,
        models: [{ id: "qwen3:32b" }],
      },
    ];

    const resA = resolveRemoteModels(machineAProviders, {
      defaultProviderId: "anthropic",
      defaultModelId: "CLAUDE-OPUS-4-6",
    });
    const resB = resolveRemoteModels(machineBProviders, {
      defaultProviderId: "openai-oauth",
      defaultModelId: "gpt-5.4",
    });

    expect(resA.items.map((m) => `${m.providerId}/${m.modelId}`)).toEqual([
      "anthropic/claude-opus-4-6",
      "anthropic/claude-sonnet-4-6",
    ]);
    expect(resA.defaultRef).toEqual({ providerId: "anthropic", modelId: "claude-opus-4-6" });

    // OAuth provider with only legacy defaultModelId and authKind === "none" local provider are both included.
    expect(resB.items.map((m) => `${m.providerId}/${m.modelId}`)).toEqual([
      "openai-oauth/gpt-5.4",
      "ollama/qwen3:32b",
    ]);
    expect(resB.defaultRef).toEqual({ providerId: "openai-oauth", modelId: "gpt-5.4" });
  });

  it("falls back to the default provider head model when settings.defaultModelId is empty or stale", () => {
    const providers: RemoteProviderSummary[] = [
      {
        id: "p-first",
        name: "First",
        enabled: true,
        authKind: "api_key",
        hasSecret: true,
        models: [{ id: "old-model" }],
      },
      {
        id: "p-default",
        name: "Default",
        enabled: true,
        authKind: "api_key",
        hasSecret: true,
        models: [{ id: "new-head" }, { id: "new-alt" }],
      },
    ];

    // Stale defaultModelId still naming a model from the previous provider
    expect(
      resolveRemoteModels(providers, { defaultProviderId: "p-default", defaultModelId: "old-model" }).defaultRef,
    ).toEqual({ providerId: "p-default", modelId: "new-head" });

    // Missing defaultModelId with valid defaultProviderId
    expect(resolveRemoteModels(providers, { defaultProviderId: "p-default" }).defaultRef).toEqual({
      providerId: "p-default",
      modelId: "new-head",
    });

    // Disabled / missing defaultProviderId yields null defaultRef
    expect(resolveRemoteModels(providers, { defaultProviderId: "gone", defaultModelId: "x" }).defaultRef).toBeNull();
  });

  it("filters disabled, uncredentialed, extension, and pure image-only models while keeping dual-capability models", () => {
    const providers: RemoteProviderSummary[] = [
      { id: "disabled", name: "Off", enabled: false, authKind: "api_key", hasSecret: true, models: [{ id: "m1" }] },
      { id: "nokey", name: "NoKey", enabled: true, authKind: "api_key", hasSecret: false, models: [{ id: "m2" }] },
      { id: "ext:agent", name: "Ext", enabled: true, authKind: "none", models: [{ id: "m3" }] },
      {
        id: "p1",
        name: "P1",
        enabled: true,
        authKind: "api_key",
        hasSecret: true,
        models: [
          { id: "gpt-image-1" },
          { id: "gemini-2.5-flash-image" },
          { id: "gpt-5.4" },
          { id: "GPT-5.4" }, // duplicate ignoring case
        ],
      },
    ];

    const { items } = resolveRemoteModels(providers, {
      imageGenerationModels: [
        { providerId: "p1", modelId: "gpt-image-1" },
        { providerId: "p1", modelId: "gemini-2.5-flash-image" },
      ],
    });

    expect(items.map((m) => m.modelId)).toEqual(["gemini-2.5-flash-image", "gpt-5.4"]);
  });

  it("follows host default over legacy auto-saved entries and refreshes when host default changes", () => {
    const items = [
      { providerId: "p1", modelId: "m-old", label: "Old", providerLabel: "P1" },
      { providerId: "p1", modelId: "m-default-1", label: "Default 1", providerLabel: "P1" },
      { providerId: "p1", modelId: "m-custom", label: "Custom", providerLabel: "P1" },
      { providerId: "p2", modelId: "m-default-2", label: "Default 2", providerLabel: "P2" },
    ];
    const def1 = { providerId: "p1", modelId: "m-default-1" };
    const def2 = { providerId: "p2", modelId: "m-default-2" };

    // Legacy non-explicit saved entry (written automatically on send by older versions) must NOT override host default.
    expect(resolveInitialRemoteModel(items, { providerId: "p1", modelId: "m-old" }, def1)).toEqual(def1);

    // Explicit user override is respected while the machine's host default stays unchanged.
    const explicit = { providerId: "p1", modelId: "m-custom", explicit: true, hostDefault: def1 };
    expect(resolveInitialRemoteModel(items, explicit, def1)).toEqual({ providerId: "p1", modelId: "m-custom" });

    // Once the machine's host default changes on PI-Desktop, follow the new host default.
    expect(resolveInitialRemoteModel(items, explicit, def2)).toEqual(def2);

    // When no host default is configured, keep explicit override or fall back to first model.
    const explicitNoDefault = { providerId: "p1", modelId: "m-custom", explicit: true, hostDefault: null };
    expect(resolveInitialRemoteModel(items, explicitNoDefault, null)).toEqual({ providerId: "p1", modelId: "m-custom" });
    expect(resolveInitialRemoteModel(items, null, null)).toEqual({ providerId: "p1", modelId: "m-old" });
  });

  it("matches model refs case-insensitively and bumps per-machine version counters independently", () => {
    const items = [{ providerId: "p1", modelId: "Claude-Opus-4-6", label: "Opus", providerLabel: "P1" }];
    expect(sameModelRef({ providerId: "p1", modelId: "claude-opus-4-6" }, items[0])).toBe(true);
    expect(findModelOption(items, { providerId: "p1", modelId: " claude-opus-4-6 " })).toEqual(items[0]);

    const beforeA = remoteModelsVersion.get()["machine-a"] ?? 0;
    const beforeB = remoteModelsVersion.get()["machine-b"] ?? 0;
    notifyRemoteModelsChanged("machine-a");
    expect(remoteModelsVersion.get()["machine-a"]).toBe(beforeA + 1);
    expect(remoteModelsVersion.get()["machine-b"] ?? 0).toBe(beforeB);
  });
});
