import { feel } from "../feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { notifyRemoteModelsChanged, remoteModelsVersion } from "@/machines/remote-models";
import { errorCode } from "@/machines/remote-conversation";
import { serviceAt } from "@/models/makers";
import type { RacpResult } from "@/racp";
import { space, type, useTheme } from "@/theme";
import { AiuoLoader, AiuoLoadingStage } from "@/ui/AiuoLoader";
import { AiuoRefresh } from "@/ui/AiuoRefresh";
import { Button, Empty, Field, HAIR, IconButton, InsetGroup, Row, RowAction, Segmented, Skeleton, Tag, Toggle } from "@/ui/controls";
import { ScalePressable, SoftEnter } from "@/ui/motion";
import { column, underBars } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { Confirm, Sheet } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

type SubTab = "providers" | "mcp" | "skills" | "plugins" | "market" | "subagents";
type MarketPluginItem = RacpResult<"market/search">["plugins"][number];

type DesktopProvider = {
  id: string;
  name: string;
  baseUrl?: string;
  enabled: boolean;
  models?: Array<{ id: string }>;
};
type McpRecord = {
  id: string;
  label?: string;
  level?: "global" | "project";
  projectPath?: string;
  description?: string;
  enabled: boolean;
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
};
type McpStatus = { serverId: string; state: string; toolCount: number; message?: string };
type SkillItem = { id: string; name: string; description?: string; enabled: boolean; builtin?: boolean; level?: "global" | "project"; projectPath?: string };
type PluginItem = { id: string; name: string; version: string; enabled: boolean; status: string; description?: string };
type SubagentItem = { id: string; name?: string; description?: string; enabled: boolean; model?: string; tools?: string[]; thinkingLevel?: string };
const SUBAGENT_THINKING = ["", "low", "medium", "high"] as const;
type SubagentThinkingChoice = (typeof SUBAGENT_THINKING)[number];

export function CapabilitiesTab({ link, top, bottom }: { link: MachineLink; top: number; bottom: number }) {
  const { c, dark } = useTheme();
  const softBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const router = useRouter();
  const modelVersion = useStore(remoteModelsVersion)[link.machine.id] ?? 0;
  const tabs = useMemo((): SubTab[] => {
    const out: SubTab[] = [];
    if (link.supports("provider/list") || link.supports("provider/create")) out.push("providers");
    if (link.supports("mcp/list")) out.push("mcp");
    if (link.supports("skill/list") || link.supports("skill/builtinList")) out.push("skills");
    if (link.supports("plugin/list")) out.push("plugins");
    if (link.supports("market/browse") || link.supports("market/search")) out.push("market");
    if (link.supports("subagent/list")) out.push("subagents");
    return out;
  }, [link]);

  const [tab, setTab] = useState<SubTab>(() => tabs[0] ?? "providers");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [providers, setProviders] = useState<DesktopProvider[] | null>(null);
  const [mcps, setMcps] = useState<{ servers: McpRecord[]; statuses: Map<string, McpStatus> } | null>(null);
  const [skills, setSkills] = useState<SkillItem[] | null>(null);
  const [plugins, setPlugins] = useState<PluginItem[] | null>(null);
  const [market, setMarket] = useState<MarketPluginItem[] | null>(null);
  const [marketQuery, setMarketQuery] = useState("");
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [subagents, setSubagents] = useState<SubagentItem[] | null>(null);

  // Remote Skill editor sheet state
  const [skillSheet, setSkillSheet] = useState<"edit" | "delete" | null>(null);
  const [editingSkill, setEditingSkill] = useState<SkillItem | null>(null);
  const [skillName, setSkillName] = useState("");
  const [skillDesc, setSkillDesc] = useState("");
  const [skillBody, setSkillBody] = useState("");
  const [skillLoading, setSkillLoading] = useState(false);
  const [skillSaving, setSkillSaving] = useState(false);

  // Remote MCP editor sheet state
  const [mcpSheet, setMcpSheet] = useState<"edit" | "delete" | null>(null);
  const [editingMcp, setEditingMcp] = useState<McpRecord | null>(null);
  const [mcpId, setMcpId] = useState("");
  const [mcpLabel, setMcpLabel] = useState("");
  const [mcpTransport, setMcpTransport] = useState<"stdio" | "http">("http");
  const [mcpCommand, setMcpCommand] = useState("");
  const [mcpArgs, setMcpArgs] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpSaving, setMcpSaving] = useState(false);

  // Remote Subagent editor sheet state
  const [subSheet, setSubSheet] = useState<"edit" | "delete" | null>(null);
  const [editingSub, setEditingSub] = useState<SubagentItem | null>(null);
  const [subName, setSubName] = useState("");
  const [subDesc, setSubDesc] = useState("");
  const [subModel, setSubModel] = useState("");
  const [subTools, setSubTools] = useState("inherit");
  const [subThinking, setSubThinking] = useState<SubagentThinkingChoice>("");
  const [subBody, setSubBody] = useState("");
  const [subLoading, setSubLoading] = useState(false);
  const [subSaving, setSubSaving] = useState(false);

  const canSkillCreate = link.supports("skill/create");
  const canSkillEdit = link.supports("skill/read") && link.supports("skill/update");
  const canSkillRemove = link.supports("skill/remove");
  const canMcpUpsert = link.supports("mcp/upsert");
  const canMcpRemove = link.supports("mcp/remove");
  const canMarketInstall = link.supports("market/install");
  const canMarketUpdates = link.supports("market/checkUpdates");
  const canSubCreate = link.supports("subagent/create");
  const canSubEdit = link.supports("subagent/read") && link.supports("subagent/update");
  const canSubRemove = link.supports("subagent/remove");

  const loadMarket = useCallback(async (queryText: string) => {
    const q = queryText.trim();
    if (link.supports("market/browse")) {
      const res = await link.call("market/browse", {
        query: { ...(q ? { query: q } : {}), sort: q ? "popular" : "recommended", page: 1, pageSize: 30 },
      });
      setMarket(res.plugins ?? []);
    } else if (link.supports("market/search")) {
      const res = await link.call("market/search", q ? { query: q } : {});
      setMarket(res.plugins ?? []);
    }
  }, [link]);

  const load = useCallback(async (target: SubTab, quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      if (target === "providers" && link.supports("provider/list")) {
        const res = await link.call("provider/list", {});
        setProviders((res.providers ?? []).filter((p) => !p.id.startsWith("ext:")) as DesktopProvider[]);
      } else if (target === "mcp" && link.supports("mcp/list")) {
        const res = await link.call("mcp/list", {});
        setMcps({
          servers: (res.servers ?? []) as McpRecord[],
          statuses: new Map((res.statuses ?? []).map((s) => [s.serverId, s as McpStatus])),
        });
      } else if (target === "skills") {
        const [userRes, builtinRes] = await Promise.all([
          link.supports("skill/list") ? link.call("skill/list", {}).catch(() => ({ skills: [] })) : Promise.resolve({ skills: [] }),
          link.supports("skill/builtinList") ? link.call("skill/builtinList", {}).catch(() => ({ builtins: [] })) : Promise.resolve({ builtins: [] }),
        ]);
        const list: SkillItem[] = [
          ...(userRes.skills ?? []).map((s) => ({ id: s.id, name: s.name, description: s.description, enabled: s.enabled, level: s.level, projectPath: s.projectPath })),
          ...(builtinRes.builtins ?? []).map((b) => ({ id: b.id, name: b.name, description: b.description, enabled: b.enabled, builtin: true })),
        ];
        setSkills(list);
      } else if (target === "plugins" && link.supports("plugin/list")) {
        const res = await link.call("plugin/list", {});
        setPlugins((res.plugins ?? []) as PluginItem[]);
      } else if (target === "market") {
        await loadMarket(marketQuery);
      } else if (target === "subagents" && link.supports("subagent/list")) {
        const res = await link.call("subagent/list", {});
        setSubagents((res.subagents ?? []) as SubagentItem[]);
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setLoading(false);
    }
  }, [link, loadMarket, marketQuery]);

  useEffect(() => { void load(tab, true); }, [load, modelVersion, tab]);

  const tabLabel = (id: SubTab) => {
    switch (id) {
      case "providers": return t("capProviders");
      case "mcp": return t("capMcp");
      case "skills": return t("capSkills");
      case "plugins": return t("capPlugins");
      case "market": return t("capMarket");
      case "subagents": return t("capSubagents");
    }
  };

  const toggleProvider = async (p: DesktopProvider, enabled: boolean) => {
    setProviders((prev) => prev?.map((x) => (x.id === p.id ? { ...x, enabled } : x)) ?? prev);
    try {
      await link.call("provider/update", { id: p.id, enabled });
      notifyRemoteModelsChanged(link.machine.id);
    } catch (err) {
      setProviders((prev) => prev?.map((x) => (x.id === p.id ? { ...x, enabled: p.enabled } : x)) ?? prev);
      toast(errorText(errorCode(err)));
    }
  };

  const testProvider = async (p: DesktopProvider) => {
    setBusyId(`prov:${p.id}`);
    try {
      const res = await link.call("provider/testConnection", { id: p.id });
      toast(res.ok ? `${p.name} · ${t("testOk")}` : `${p.name} · ${res.message || t("testFailed")}`);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyId(null);
    }
  };

  const toggleMcp = async (m: McpRecord, enabled: boolean) => {
    setMcps((prev) => prev ? { ...prev, servers: prev.servers.map((x) => (x.id === m.id ? { ...x, enabled } : x)) } : prev);
    try {
      await link.call("mcp/setEnabled", { id: m.id, enabled, ...(m.level ? { level: m.level } : {}), ...(m.projectPath ? { projectPath: m.projectPath } : {}) });
    } catch (err) {
      setMcps((prev) => prev ? { ...prev, servers: prev.servers.map((x) => (x.id === m.id ? { ...x, enabled: m.enabled } : x)) } : prev);
      toast(errorText(errorCode(err)));
    }
  };

  const testMcp = async (m: McpRecord) => {
    setBusyId(`mcp:${m.id}`);
    try {
      const { status } = await link.call("mcp/test", { id: m.id, ...(m.level ? { level: m.level } : {}), ...(m.projectPath ? { projectPath: m.projectPath } : {}) });
      setMcps((prev) => {
        if (!prev) return prev;
        const next = new Map(prev.statuses);
        next.set(m.id, status as McpStatus);
        return { ...prev, statuses: next };
      });
      toast(status.state === "ready" ? `${m.label || m.id} · ${t("mcpTools", { count: status.toolCount })}` : `${m.label || m.id} · ${status.message || t("testFailed")}`);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyId(null);
    }
  };

  const toggleSkill = async (s: SkillItem, enabled: boolean) => {
    setSkills((prev) => prev?.map((x) => (x.id === s.id && Boolean(x.builtin) === Boolean(s.builtin) ? { ...x, enabled } : x)) ?? prev);
    try {
      if (s.builtin) await link.call("skill/builtinSetEnabled", { id: s.id, enabled });
      else await link.call("skill/setEnabled", { id: s.id, enabled, ...(s.level ? { level: s.level } : {}), ...(s.projectPath ? { projectPath: s.projectPath } : {}) });
    } catch (err) {
      setSkills((prev) => prev?.map((x) => (x.id === s.id && Boolean(x.builtin) === Boolean(s.builtin) ? { ...x, enabled: s.enabled } : x)) ?? prev);
      toast(errorText(errorCode(err)));
    }
  };

  const togglePlugin = async (p: PluginItem, enabled: boolean) => {
    setPlugins((prev) => prev?.map((x) => (x.id === p.id ? { ...x, enabled } : x)) ?? prev);
    try {
      await link.call(enabled ? "plugin/enable" : "plugin/disable", { id: p.id });
    } catch (err) {
      setPlugins((prev) => prev?.map((x) => (x.id === p.id ? { ...x, enabled: p.enabled } : x)) ?? prev);
      toast(errorText(errorCode(err)));
    }
  };

  const reloadPlugin = async (p: PluginItem) => {
    setBusyId(`plugin:${p.id}`);
    try {
      await link.call("plugin/reload", { id: p.id });
      toast(`${p.name} · ${t("reloadedToast")}`);
      void load("plugins", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyId(null);
    }
  };

  const toggleSubagent = async (s: SubagentItem, enabled: boolean) => {
    setSubagents((prev) => prev?.map((x) => (x.id === s.id ? { ...x, enabled } : x)) ?? prev);
    try {
      await link.call("subagent/setEnabled", { id: s.id, enabled });
    } catch (err) {
      setSubagents((prev) => prev?.map((x) => (x.id === s.id ? { ...x, enabled: s.enabled } : x)) ?? prev);
      toast(errorText(errorCode(err)));
    }
  };

  const openNewSubagent = () => {
    feel.select();
    setEditingSub(null);
    setSubName("");
    setSubDesc("");
    setSubModel("");
    setSubTools("inherit");
    setSubThinking("");
    setSubBody("");
    setSubLoading(false);
    setSubSheet("edit");
  };

  const openEditSubagent = async (item: SubagentItem) => {
    feel.select();
    setEditingSub(item);
    setSubName(item.name || item.id);
    setSubDesc(item.description ?? "");
    setSubModel(item.model ?? "");
    setSubTools((item.tools ?? ["inherit"]).join(", "));
    setSubThinking(
      item.thinkingLevel && SUBAGENT_THINKING.includes(item.thinkingLevel as SubagentThinkingChoice)
        ? (item.thinkingLevel as SubagentThinkingChoice)
        : "",
    );
    setSubBody("");
    setSubSheet("edit");
    if (!link.supports("subagent/read")) return;
    setSubLoading(true);
    try {
      const res = await link.call("subagent/read", { id: item.id });
      if (res.subagent) {
        setSubName(res.subagent.name || item.id);
        setSubDesc(res.subagent.description ?? "");
        setSubModel(res.subagent.model ?? "");
        setSubTools((res.subagent.tools ?? ["inherit"]).join(", "));
        const lvl = res.subagent.thinkingLevel ?? "";
        setSubThinking(SUBAGENT_THINKING.includes(lvl as SubagentThinkingChoice) ? (lvl as SubagentThinkingChoice) : "");
      }
      setSubBody(res.body ?? "");
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSubLoading(false);
    }
  };

  const saveSubagent = async () => {
    const name = subName.trim();
    if (!name || subSaving) return;
    setSubSaving(true);
    try {
      const parsedTools = subTools
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name,
        description: subDesc.trim() || undefined,
        body: subBody,
        tools: parsedTools.length ? parsedTools : ["inherit"],
        model: subModel.trim(),
        thinkingLevel: subThinking,
      };
      if (editingSub) {
        await link.call("subagent/update", { id: editingSub.id, subagent: payload }, { idempotencyKey: newId() });
      } else {
        await link.call("subagent/create", { subagent: { ...payload, enabled: true } }, { idempotencyKey: newId() });
      }
      setSubSheet(null);
      toast(t("remoteSubagentSavedToast"));
      void load("subagents", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSubSaving(false);
    }
  };

  const removeSubagent = async () => {
    if (!editingSub || !canSubRemove) return;
    try {
      await link.call("subagent/remove", { id: editingSub.id });
      setSubSheet(null);
      toast(t("remoteSubagentRemovedToast"));
      void load("subagents", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  // Remote Skill CRUD handlers
  const openNewSkill = () => {
    feel.select();
    setEditingSkill(null);
    setSkillName("");
    setSkillDesc("");
    setSkillBody("");
    setSkillLoading(false);
    setSkillSheet("edit");
  };

  const openEditSkill = async (item: SkillItem) => {
    feel.select();
    setEditingSkill(item);
    setSkillName(item.name || item.id);
    setSkillDesc(item.description ?? "");
    setSkillBody("");
    setSkillSheet("edit");
    if (!link.supports("skill/read")) return;
    setSkillLoading(true);
    try {
      const res = await link.call("skill/read", {
        id: item.id,
        ...(item.level ? { level: item.level } : {}),
        ...(item.projectPath ? { projectPath: item.projectPath } : {}),
      });
      if (res.skill) {
        setSkillName(res.skill.name || item.id);
        setSkillDesc(res.skill.description ?? "");
      }
      setSkillBody(res.body ?? "");
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSkillLoading(false);
    }
  };

  const saveSkill = async () => {
    const name = skillName.trim();
    if (!name || skillSaving) return;
    setSkillSaving(true);
    try {
      if (editingSkill) {
        await link.call("skill/update", {
          id: editingSkill.id,
          skill: {
            name,
            description: skillDesc.trim() || undefined,
            body: skillBody,
            ...(editingSkill.level ? { level: editingSkill.level } : {}),
            ...(editingSkill.projectPath ? { projectPath: editingSkill.projectPath } : {}),
          },
        }, { idempotencyKey: newId() });
      } else {
        await link.call("skill/create", {
          skill: {
            name,
            level: "global",
            description: skillDesc.trim() || undefined,
            body: skillBody,
            enabled: true,
          },
        }, { idempotencyKey: newId() });
      }
      setSkillSheet(null);
      toast(t("remoteSkillSavedToast"));
      void load("skills", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setSkillSaving(false);
    }
  };

  const removeSkill = async () => {
    if (!editingSkill || !canSkillRemove) return;
    try {
      await link.call("skill/remove", {
        id: editingSkill.id,
        ...(editingSkill.level ? { level: editingSkill.level } : {}),
        ...(editingSkill.projectPath ? { projectPath: editingSkill.projectPath } : {}),
      });
      setSkillSheet(null);
      toast(t("remoteSkillRemovedToast"));
      void load("skills", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  // Remote MCP CRUD handlers
  const openNewMcp = () => {
    feel.select();
    setEditingMcp(null);
    setMcpId("");
    setMcpLabel("");
    setMcpTransport("http");
    setMcpCommand("");
    setMcpArgs("");
    setMcpUrl("");
    setMcpSheet("edit");
  };

  const openEditMcp = (item: McpRecord) => {
    feel.select();
    setEditingMcp(item);
    setMcpId(item.id);
    setMcpLabel(item.label || item.id);
    setMcpTransport(item.transport === "stdio" ? "stdio" : "http");
    setMcpCommand(item.command ?? "");
    setMcpArgs((item.args ?? []).join(" "));
    setMcpUrl(item.url ?? "");
    setMcpSheet("edit");
  };

  const saveMcp = async () => {
    if (mcpSaving) return;
    const label = mcpLabel.trim();
    const derivedId = editingMcp?.id
      || mcpId.trim()
      || label.toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-+|-+$/g, "")
      || `mcp-${newId().slice(0, 6)}`;
    if (mcpTransport === "http" && !mcpUrl.trim()) return;
    if (mcpTransport === "stdio" && !mcpCommand.trim()) return;
    setMcpSaving(true);
    try {
      const parsedArgs = mcpArgs.trim() ? mcpArgs.trim().split(/\s+/) : undefined;
      await link.call("mcp/upsert", {
        server: {
          id: derivedId,
          label: label || derivedId,
          level: editingMcp?.level ?? "global",
          ...(editingMcp?.projectPath ? { projectPath: editingMcp.projectPath } : {}),
          transport: mcpTransport,
          ...(mcpTransport === "stdio"
            ? { command: mcpCommand.trim(), ...(parsedArgs ? { args: parsedArgs } : {}) }
            : { url: mcpUrl.trim() }),
          enabled: editingMcp ? editingMcp.enabled : true,
        },
      }, { idempotencyKey: newId() });
      setMcpSheet(null);
      toast(t("remoteMcpSavedToast"));
      void load("mcp", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setMcpSaving(false);
    }
  };

  const removeMcp = async () => {
    if (!editingMcp || !canMcpRemove) return;
    try {
      await link.call("mcp/remove", {
        id: editingMcp.id,
        ...(editingMcp.level ? { level: editingMcp.level } : {}),
        ...(editingMcp.projectPath ? { projectPath: editingMcp.projectPath } : {}),
      });
      setMcpSheet(null);
      toast(t("remoteMcpRemovedToast"));
      void load("mcp", true);
    } catch (err) {
      toast(errorText(errorCode(err)));
    }
  };

  // Plugin Marketplace handlers
  const installMarketPlugin = async (item: MarketPluginItem) => {
    if (!canMarketInstall || busyId) return;
    feel.select();
    setBusyId(`market:${item.id}`);
    try {
      await link.call(
        "market/install",
        { id: item.id, version: item.latestVersion, enable: true },
        { idempotencyKey: newId(), timeoutMs: 120_000 },
      );
      toast(t("marketInstalledToast", { name: item.name }));
      void loadMarket(marketQuery);
      if (link.supports("plugin/list")) {
        void link.call("plugin/list", {}).then((res) => setPlugins((res.plugins ?? []) as PluginItem[])).catch(() => undefined);
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setBusyId(null);
    }
  };

  const checkMarketUpdates = async () => {
    if (!canMarketUpdates || checkingUpdates) return;
    feel.select();
    setCheckingUpdates(true);
    try {
      const check = await link.call("market/checkUpdates", { refreshRemote: true });
      const count = check.updates?.length ?? 0;
      if (!count) {
        toast(t("marketNoUpdates"));
      } else if (link.supports("market/applyUpdates")) {
        const applied = await link.call("market/applyUpdates", { onlyAuto: false }, { idempotencyKey: newId(), timeoutMs: 120_000 });
        toast(t("marketUpdatedToast", { count: applied.results?.length ?? count }));
        void loadMarket(marketQuery);
      } else {
        toast(t("marketUpdatedToast", { count }));
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setCheckingUpdates(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
    <AiuoRefresh refreshing={loading} onRefresh={() => void load(tab)} top={top}>
      {(refreshProps) => (
    <ScrollView
      {...underBars(top, bottom)}
      {...refreshProps}
      contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: bottom + space.xxl, gap: space.l }]}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l }}>
        {tabs.map((id) => {
          const active = id === tab;
          return (
            <ScalePressable
              key={id}
              scaleTo={0.95}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => { feel.select(); setTab(id); }}
              style={{
                height: 31,
                paddingHorizontal: 14,
                borderRadius: 15.5,
                borderWidth: active ? 0 : HAIR,
                borderColor: softBorder,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: active ? c.ink : c.fill,
              }}
            >
              <Text style={[type.note, { fontWeight: active ? "600" : "500", color: active ? c.onInk : c.ink2 }]}>{tabLabel(id)}</Text>
            </ScalePressable>
          );
        })}
      </ScrollView>

      <SoftEnter key={tab}>
      {tab === "providers" ? (
        providers === null ? <Skeleton rows={3} /> : (
          <View style={{ gap: space.m }}>
            {!providers.length ? <Empty icon="agent" text={t("noModels")} /> : null}
            {providers.length || link.supports("provider/create") ? (
              <InsetGroup>
                {providers.map((p, index) => {
                  const canManage = link.supports("provider/update") || link.supports("provider/delete");
                  const isLast = index === providers.length - 1 && !link.supports("provider/create");
                  return (
                    <Row
                      key={p.id}
                      more={canManage}
                      mark={<ServiceMark id={serviceAt(p.baseUrl ?? "")} color={c.ink} fallback="agent" />}
                      title={p.name}
                      note={t("modelCount", { count: p.models?.length ?? 0 })}
                      last={isLast}
                      onPress={canManage ? () => router.push(`/machine-provider/${encodeURIComponent(link.machine.id)}/${encodeURIComponent(p.id)}`) : undefined}
                      right={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          {link.supports("provider/testConnection") ? (
                            busyId === `prov:${p.id}`
                              ? <View style={{ width: 36, alignItems: "center" }}><AiuoLoader size={15} /></View>
                              : <IconButton name="retry" label={t("testConnection")} size={17} box={36} color={c.ink2} onPress={() => void testProvider(p)} />
                          ) : null}
                          {link.supports("provider/update") ? (
                            <Toggle label={p.name} value={p.enabled} onChange={(next) => void toggleProvider(p, next)} />
                          ) : null}
                        </View>
                      }
                    />
                  );
                })}
                {link.supports("provider/create") ? (
                  <Row
                    last
                    icon="plus"
                    title={t("addProvider")}
                    onPress={() => router.push(`/machine-provider/${encodeURIComponent(link.machine.id)}/new`)}
                  />
                ) : null}
              </InsetGroup>
            ) : null}
          </View>
        )
      ) : null}

      {tab === "mcp" ? (
        mcps === null ? <Skeleton rows={3} /> : (
          <View style={{ gap: space.m }}>
            {!mcps.servers.length ? <Empty icon="tool" text={t("noItems")} /> : null}
            {mcps.servers.length || canMcpUpsert ? (
              <InsetGroup>
                {mcps.servers.map((m, index) => {
                  const st = mcps.statuses.get(m.id);
                  const note = [
                    m.transport,
                    st?.state === "ready" ? t("mcpTools", { count: st.toolCount }) : st?.state === "failed" ? (st.message || t("testFailed")) : null,
                  ].filter(Boolean).join(" · ");
                  const isLast = index === mcps.servers.length - 1 && !canMcpUpsert;
                  return (
                    <Row
                      key={`${m.level ?? "g"}:${m.id}`}
                      icon="tool"
                      more={canMcpUpsert || canMcpRemove}
                      title={m.label || m.id}
                      note={note}
                      last={isLast}
                      onPress={canMcpUpsert || canMcpRemove ? () => openEditMcp(m) : undefined}
                      right={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          {st?.state === "failed" ? <Tag tone="danger" label={t("stepFailed")} /> : null}
                          {link.supports("mcp/test") ? (
                            busyId === `mcp:${m.id}`
                              ? <View style={{ width: 36, alignItems: "center" }}><AiuoLoader size={15} /></View>
                              : <IconButton name="retry" label={t("testConnection")} size={17} box={36} color={c.ink2} onPress={() => void testMcp(m)} />
                          ) : null}
                          {link.supports("mcp/setEnabled") ? (
                            <Toggle label={m.label || m.id} value={m.enabled} onChange={(next) => void toggleMcp(m, next)} />
                          ) : null}
                        </View>
                      }
                    />
                  );
                })}
                {canMcpUpsert ? (
                  <Row last icon="plus" title={t("addRemoteMcp")} onPress={openNewMcp} />
                ) : null}
              </InsetGroup>
            ) : null}
          </View>
        )
      ) : null}

      {tab === "skills" ? (
        skills === null ? <Skeleton rows={3} /> : (
          <View style={{ gap: space.m }}>
            {!skills.length ? <Empty icon="sparkles" text={t("noItems")} /> : null}
            {skills.length || canSkillCreate ? (
              <InsetGroup>
                {skills.map((s, index) => {
                  const canManageSkill = !s.builtin && (canSkillEdit || canSkillRemove);
                  const isLast = index === skills.length - 1 && !canSkillCreate;
                  return (
                    <Row
                      key={`${s.builtin ? "b" : "u"}:${s.id}`}
                      icon="sparkles"
                      more={canManageSkill}
                      title={s.name || s.id}
                      note={s.description || null}
                      last={isLast}
                      onPress={canManageSkill ? () => void openEditSkill(s) : undefined}
                      right={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          {s.builtin ? <Tag label={t("builtinLabel")} /> : null}
                          {(s.builtin ? link.supports("skill/builtinSetEnabled") : link.supports("skill/setEnabled")) ? (
                            <Toggle label={s.name || s.id} value={s.enabled} onChange={(next) => void toggleSkill(s, next)} />
                          ) : null}
                        </View>
                      }
                    />
                  );
                })}
                {canSkillCreate ? (
                  <Row last icon="plus" title={t("addRemoteSkill")} onPress={openNewSkill} />
                ) : null}
              </InsetGroup>
            ) : null}
          </View>
        )
      ) : null}

      {tab === "plugins" ? (
        plugins === null ? <Skeleton rows={3} /> : !plugins.length ? <Empty icon="sliders" text={t("noItems")} /> : (
          <InsetGroup>
            {plugins.map((p, index) => (
              <Row
                key={p.id}
                icon="sliders"
                title={p.name}
                note={[`v${p.version}`, p.description].filter(Boolean).join(" · ")}
                last={index === plugins.length - 1}
                right={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    {p.status === "error" ? <Tag tone="danger" label={t("stepFailed")} /> : null}
                    {p.enabled && link.supports("plugin/reload") ? (
                      busyId === `plugin:${p.id}`
                        ? <View style={{ width: 36, alignItems: "center" }}><AiuoLoader size={15} /></View>
                        : <IconButton name="retry" label={t("reloadPlugin")} size={17} box={36} color={c.ink2} onPress={() => void reloadPlugin(p)} />
                    ) : null}
                    {link.supports("plugin/enable") && link.supports("plugin/disable") ? (
                      <Toggle label={p.name} value={p.enabled} onChange={(next) => void togglePlugin(p, next)} />
                    ) : null}
                  </View>
                }
              />
            ))}
          </InsetGroup>
        )
      ) : null}

      {tab === "market" ? (
        <View style={{ gap: space.m }}>
          <View style={{ paddingHorizontal: space.l, flexDirection: "row", alignItems: "center", gap: space.s }}>
            <View style={{ flex: 1 }}>
              <Field
                label={t("capMarket")}
                placeholder={t("marketSearchPlaceholder")}
                value={marketQuery}
                onChangeText={setMarketQuery}
                onSubmitEditing={() => void load("market")}
                returnKeyType="search"
              />
            </View>
            {canMarketUpdates ? (
              <IconButton
                name="retry"
                label={t("marketCheckUpdates")}
                size={18}
                box={42}
                disabled={checkingUpdates}
                onPress={() => void checkMarketUpdates()}
              />
            ) : null}
          </View>
          {market === null ? <Skeleton rows={4} /> : !market.length ? <Empty icon="sliders" text={t("noItems")} /> : (
            <InsetGroup>
              {market.map((item, index) => {
                const installing = busyId === `market:${item.id}`;
                const meta = [item.author, `v${item.latestVersion}`, item.description].filter(Boolean).join(" · ");
                return (
                  <Row
                    key={item.id}
                    icon="sliders"
                    title={item.name}
                    note={meta}
                    last={index === market.length - 1}
                    right={
                      item.installed && !item.updateAvailable ? (
                        <Tag label={t("marketInstalled")} />
                      ) : canMarketInstall && item.installable !== false ? (
                        <ScalePressable
                          scaleTo={0.96}
                          accessibilityRole="button"
                          accessibilityLabel={item.updateAvailable ? t("marketUpdate") : t("marketInstall")}
                          disabled={installing || busyId !== null}
                          onPress={() => void installMarketPlugin(item)}
                        >
                          <RowAction
                            busy={installing}
                            label={item.updateAvailable ? t("marketUpdate") : t("marketInstall")}
                          />
                        </ScalePressable>
                      ) : null
                    }
                  />
                );
              })}
            </InsetGroup>
          )}
        </View>
      ) : null}

      {tab === "subagents" ? (
        subagents === null ? <Skeleton rows={3} /> : (
          <View style={{ gap: space.m }}>
            {!subagents.length ? <Empty icon="agent" text={t("noItems")} /> : null}
            {subagents.length || canSubCreate ? (
              <InsetGroup>
                {subagents.map((s, index) => {
                  const canManageSub = canSubEdit || canSubRemove;
                  const isLast = index === subagents.length - 1 && !canSubCreate;
                  const note = [s.model, s.description].filter(Boolean).join(" · ");
                  return (
                    <Row
                      key={s.id}
                      icon="agent"
                      more={canManageSub}
                      title={s.name || s.id}
                      note={note || null}
                      last={isLast}
                      onPress={canManageSub ? () => void openEditSubagent(s) : undefined}
                      right={link.supports("subagent/setEnabled") ? (
                        <Toggle label={s.name || s.id} value={s.enabled} onChange={(next) => void toggleSubagent(s, next)} />
                      ) : null}
                    />
                  );
                })}
                {canSubCreate ? (
                  <Row last icon="plus" title={t("addRemoteSubagent")} onPress={openNewSubagent} />
                ) : null}
              </InsetGroup>
            ) : null}
          </View>
        )
      ) : null}
      </SoftEnter>
    </ScrollView>
      )}
    </AiuoRefresh>

    {/* Remote Skill create / edit sheet */}
    <Sheet
      open={skillSheet === "edit"}
      docked
      centered
      tall
      keepKeyboard
      title={editingSkill ? t("editRemoteSkill") : t("addRemoteSkill")}
      onClose={() => setSkillSheet(null)}
    >
      {skillLoading ? (
        <AiuoLoadingStage size={24} padding={space.xxl} />
      ) : (
        <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.m }}>
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.m, paddingBottom: space.m }}>
            <Field
              label={t("remoteSkillName")}
              value={skillName}
              onChangeText={setSkillName}
              maxLength={80}
            />
            <Field
              label={t("remoteSkillDesc")}
              value={skillDesc}
              onChangeText={setSkillDesc}
              maxLength={200}
            />
            <Field
              label={t("remoteSkillBody")}
              value={skillBody}
              onChangeText={setSkillBody}
              multiline
              numberOfLines={8}
            />
          </ScrollView>
          <View style={{ flexDirection: "row", gap: space.s }}>
            {editingSkill && canSkillRemove ? (
              <Button compact kind="danger" icon="remove" label={t("remove")} onPress={() => setSkillSheet("delete")} />
            ) : null}
            <Button
              compact
              kind="primary"
              label={t("save")}
              busy={skillSaving}
              disabled={!skillName.trim() || skillSaving}
              onPress={() => void saveSkill()}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      )}
    </Sheet>

    <Confirm
      open={skillSheet === "delete" && editingSkill !== null}
      title={t("remove")}
      text={editingSkill?.name || editingSkill?.id || ""}
      action={t("remove")}
      onClose={() => setSkillSheet(null)}
      onConfirm={() => void removeSkill()}
    />

    {/* Remote MCP create / edit sheet */}
    <Sheet
      open={mcpSheet === "edit"}
      docked
      centered
      tall
      keepKeyboard
      title={editingMcp ? t("editRemoteMcp") : t("addRemoteMcp")}
      onClose={() => setMcpSheet(null)}
    >
      <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.m }}>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.m, paddingBottom: space.m }}>
          <Field
            label={t("serviceName")}
            value={mcpLabel}
            onChangeText={setMcpLabel}
            maxLength={80}
          />
          <View style={{ gap: 6 }}>
            <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink2 }]}>{t("protocol")}</Text>
            <Segmented<"http" | "stdio">
              label={t("protocol")}
              value={mcpTransport}
              onChange={setMcpTransport}
              options={[
                { value: "http", label: "HTTP" },
                { value: "stdio", label: "Stdio" },
              ]}
            />
          </View>
          {mcpTransport === "http" ? (
            <Field
              label={t("mcpUrl")}
              value={mcpUrl}
              onChangeText={setMcpUrl}
              placeholder="https://…"
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
          ) : (
            <>
              <Field
                label={t("mcpCommand")}
                value={mcpCommand}
                onChangeText={setMcpCommand}
                placeholder="npx"
                monospaced
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Field
                label={t("mcpArgs")}
                value={mcpArgs}
                onChangeText={setMcpArgs}
                placeholder="-y @modelcontextprotocol/server-..."
                monospaced
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          )}
        </ScrollView>
        <View style={{ flexDirection: "row", gap: space.s }}>
          {editingMcp && canMcpRemove ? (
            <Button compact kind="danger" icon="remove" label={t("remove")} onPress={() => setMcpSheet("delete")} />
          ) : null}
          <Button
            compact
            kind="primary"
            label={t("save")}
            busy={mcpSaving}
            disabled={mcpSaving || (mcpTransport === "http" ? !mcpUrl.trim() : !mcpCommand.trim())}
            onPress={() => void saveMcp()}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    </Sheet>

    <Confirm
      open={mcpSheet === "delete" && editingMcp !== null}
      title={t("remove")}
      text={editingMcp?.label || editingMcp?.id || ""}
      action={t("remove")}
      onClose={() => setMcpSheet(null)}
      onConfirm={() => void removeMcp()}
    />

    {/* Remote Subagent create / edit sheet */}
    <Sheet
      open={subSheet === "edit"}
      docked
      centered
      tall
      keepKeyboard
      title={editingSub ? t("editRemoteSubagent") : t("addRemoteSubagent")}
      onClose={() => setSubSheet(null)}
    >
      {subLoading ? (
        <AiuoLoadingStage size={24} padding={space.xxl} />
      ) : (
        <View style={{ flex: 1, paddingHorizontal: space.xl, gap: space.m }}>
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space.m, paddingBottom: space.m }}>
            <Field
              label={t("remoteSubagentName")}
              value={subName}
              onChangeText={setSubName}
              maxLength={64}
            />
            <Field
              label={t("remoteSubagentDesc")}
              value={subDesc}
              onChangeText={setSubDesc}
              maxLength={240}
            />
            <Field
              label={t("remoteSubagentModel")}
              placeholder={t("remoteSubagentModelHint")}
              value={subModel}
              onChangeText={setSubModel}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={{ gap: 6 }}>
              <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink2 }]}>{t("remoteSubagentThinking")}</Text>
              <Segmented<SubagentThinkingChoice>
                label={t("remoteSubagentThinking")}
                value={subThinking}
                onChange={setSubThinking}
                options={[
                  { value: "", label: t("thinkingDefault") },
                  { value: "low", label: t("thinking_low") },
                  { value: "medium", label: t("thinking_medium") },
                  { value: "high", label: t("thinking_high") },
                ]}
              />
            </View>
            <Field
              label={t("remoteSubagentTools")}
              value={subTools}
              onChangeText={setSubTools}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Field
              label={t("remoteSubagentBody")}
              value={subBody}
              onChangeText={setSubBody}
              multiline
              numberOfLines={7}
            />
          </ScrollView>
          <View style={{ flexDirection: "row", gap: space.s }}>
            {editingSub && canSubRemove ? (
              <Button compact kind="danger" icon="remove" label={t("remove")} onPress={() => setSubSheet("delete")} />
            ) : null}
            <Button
              compact
              kind="primary"
              label={t("save")}
              busy={subSaving}
              disabled={!subName.trim() || subSaving}
              onPress={() => void saveSubagent()}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      )}
    </Sheet>

    <Confirm
      open={subSheet === "delete" && editingSub !== null}
      title={t("remove")}
      text={editingSub?.name || editingSub?.id || ""}
      action={t("remove")}
      onClose={() => setSubSheet(null)}
      onConfirm={() => void removeSubagent()}
    />
    </View>
  );
}
