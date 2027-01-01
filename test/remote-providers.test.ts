import { describe, expect, it } from "vitest";

import {
  buildRemoteProviderCreateInput,
  buildRemoteProviderUpdateInput,
  presetApiStyle,
  protocolForApiStyle,
  remoteApiStyleFor,
  remoteProviderModelIds,
  type RemoteProvider,
} from "@/machines/remote-providers";

describe("remote provider helpers", () => {
  it("maps presets and existing providers to the right API style and protocol", () => {
    expect(presetApiStyle("openai", "openai")).toBe("responses");
    expect(presetApiStyle("anthropic", "anthropic")).toBe("anthropic_messages");
    expect(presetApiStyle("deepseek", "openai")).toBe("chat_completions");
    expect(protocolForApiStyle("anthropic_messages")).toBe("anthropic");
    expect(protocolForApiStyle("responses")).toBe("openai");
    expect(protocolForApiStyle("chat_completions")).toBe("openai");

    expect(remoteApiStyleFor({ apiStyle: "responses", protocol: "openai_compatible", vendorKey: "openai" })).toBe("responses");
    expect(remoteApiStyleFor({ apiStyle: "anthropic_messages", protocol: "openai_compatible", vendorKey: "custom" })).toBe("anthropic_messages");
    expect(remoteApiStyleFor({ protocol: "openai_compatible", vendorKey: "deepseek" })).toBe("chat_completions");
  });

  it("builds provider/create payloads with deduplicated models and optional secret", () => {
    const withKey = buildRemoteProviderCreateInput({
      name: " DeepSeek ",
      vendorKey: "deepseek",
      baseUrl: "https://api.deepseek.com/v1",
      apiStyle: "chat_completions",
      models: ["deepseek-chat", "DEEPSEEK-CHAT", "deepseek-reasoner"],
      apiKey: " sk-test-123 ",
    });
    expect(withKey).toEqual({
      name: "DeepSeek",
      vendorKey: "deepseek",
      type: "openai_compatible",
      protocol: "openai_compatible",
      baseUrl: "https://api.deepseek.com/v1",
      apiStyle: "chat_completions",
      authKind: "api_key",
      models: [
        { id: "deepseek-chat", contextWindow: 0, maxTokens: 0, thinkingLevels: ["off"], defaultThinkingLevel: null },
        { id: "deepseek-reasoner", contextWindow: 0, maxTokens: 0, thinkingLevels: ["off"], defaultThinkingLevel: null },
      ],
      defaultModelId: "deepseek-chat",
      secretValue: "sk-test-123",
    });

    const withoutKey = buildRemoteProviderCreateInput({
      name: "Ollama",
      vendorKey: "custom",
      baseUrl: "http://127.0.0.1:11434/v1",
      apiStyle: "chat_completions",
      models: ["qwen2.5-coder:32b"],
      lookupMeta: () => ({ contextWindow: 131072, maxOutputTokens: 8192, reasoning: true, source: "models.dev" }),
    });
    expect(withoutKey.authKind).toBe("none");
    expect("secretValue" in withoutKey).toBe(false);
    expect(withoutKey.models).toEqual([
      {
        id: "qwen2.5-coder:32b",
        contextWindow: 131072,
        contextWindowSource: "catalog",
        maxTokens: 8192,
        maxTokensSource: "catalog",
        thinkingLevels: ["off", "low", "medium", "high"],
        defaultThinkingLevel: null,
      },
    ]);
  });

  it("builds provider/update payloads preserving model metadata and existing secret when key is blank", () => {
    const existing: RemoteProvider = {
      id: "prov-1",
      name: "OpenAI",
      vendorKey: "openai",
      type: "openai_compatible",
      protocol: "openai_compatible",
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      authKind: "api_key",
      hasSecret: true,
      apiStyle: "responses",
      supportsReasoning: true,
      supportedThinkingLevels: ["off", "high"],
      createdAt: "2027-01-01T00:00:00.000Z",
      updatedAt: "2027-01-01T00:00:00.000Z",
      models: [
        { id: "gpt-5", contextWindow: 400000, maxTokens: 128000, alias: "GPT-5", thinkingLevels: ["off", "high"], defaultThinkingLevel: "high" },
        { id: "gpt-4.1", contextWindow: 1000000, maxTokens: 32768, thinkingLevels: ["off"], defaultThinkingLevel: null },
      ],
    };

    expect(remoteProviderModelIds(existing)).toEqual(["gpt-5", "gpt-4.1"]);

    const keepKey = buildRemoteProviderUpdateInput(existing, {
      name: "OpenAI Work",
      vendorKey: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiStyle: "responses",
      models: ["gpt-5", "o3"],
      apiKey: "   ",
    });
    expect(keepKey).toEqual({
      id: "prov-1",
      name: "OpenAI Work",
      vendorKey: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiStyle: "responses",
      authKind: "api_key",
      models: [
        { id: "gpt-5", contextWindow: 400000, maxTokens: 128000, alias: "GPT-5", thinkingLevels: ["off", "high"], defaultThinkingLevel: "high" },
        { id: "o3", contextWindow: 0, maxTokens: 0, thinkingLevels: ["off"], defaultThinkingLevel: null },
      ],
      defaultModelId: "gpt-5",
    });
    expect("secretValue" in keepKey).toBe(false);

    const replaceKey = buildRemoteProviderUpdateInput(existing, {
      name: "OpenAI",
      vendorKey: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiStyle: "chat_completions",
      models: ["gpt-5"],
      apiKey: "sk-new-secret",
    });
    expect(replaceKey.secretValue).toBe("sk-new-secret");
    expect(replaceKey.apiStyle).toBe("chat_completions");
  });
});
