import { feel } from "../feel";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, View } from "react-native";

import { errorText, t } from "@/i18n";
import { useStore } from "@/lib/use-store";
import type { MachineLink } from "@/machines/link";
import { notifyRemoteModelsChanged, remoteModelsVersion } from "@/machines/remote-models";
import { errorCode } from "@/machines/remote-conversation";
import { serviceAt } from "@/models/makers";
import { space, type, useTheme } from "@/theme";
import { Empty, HAIR, IconButton, InsetGroup, Row, Skeleton, Tag, Toggle } from "@/ui/controls";
import { ScalePressable, SoftEnter } from "@/ui/motion";
import { column, underBars } from "@/ui/Screen";
import { ServiceMark } from "@/ui/ServiceMark";
import { toast } from "@/ui/toast";

type SubTab = "providers" | "mcp" | "skills" | "plugins" | "subagents";

type DesktopProvider = {
  id: string;
  name: string;
  baseUrl?: string;
  enabled: boolean;
  models?: Array<{ id: string }>;
};
type McpRecord = { id: string; label?: string; level?: "global" | "project"; projectPath?: string; enabled: boolean; transport: string };
type McpStatus = { serverId: string; state: string; toolCount: number; message?: string };
type SkillItem = { id: string; name: string; description?: string; enabled: boolean; builtin?: boolean; level?: "global" | "project"; projectPath?: string };
type PluginItem = { id: string; name: string; version: string; enabled: boolean; status: string; description?: string };
type SubagentItem = { id: string; name?: string; description?: string; enabled: boolean };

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
  const [subagents, setSubagents] = useState<SubagentItem[] | null>(null);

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
      } else if (target === "subagents" && link.supports("subagent/list")) {
        const res = await link.call("subagent/list", {});
        setSubagents((res.subagents ?? []) as SubagentItem[]);
      }
    } catch (err) {
      toast(errorText(errorCode(err)));
    } finally {
      setLoading(false);
    }
  }, [link]);

  useEffect(() => { void load(tab, true); }, [load, modelVersion, tab]);

  const tabLabel = (id: SubTab) => {
    switch (id) {
      case "providers": return t("capProviders");
      case "mcp": return t("capMcp");
      case "skills": return t("capSkills");
      case "plugins": return t("capPlugins");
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

  return (
    <ScrollView
      {...underBars(top, bottom)}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(tab)} progressViewOffset={top} tintColor={c.ink3} colors={[c.ink]} progressBackgroundColor={c.surface} />}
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
                              ? <ActivityIndicator size="small" color={c.ink3} style={{ width: 36 }} />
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
        mcps === null ? <Skeleton rows={3} /> : !mcps.servers.length ? <Empty icon="tool" text={t("noItems")} /> : (
          <InsetGroup>
            {mcps.servers.map((m, index) => {
              const st = mcps.statuses.get(m.id);
              const note = [
                m.transport,
                st?.state === "ready" ? t("mcpTools", { count: st.toolCount }) : st?.state === "failed" ? (st.message || t("testFailed")) : null,
              ].filter(Boolean).join(" · ");
              return (
                <Row
                  key={`${m.level ?? "g"}:${m.id}`}
                  icon="tool"
                  title={m.label || m.id}
                  note={note}
                  last={index === mcps.servers.length - 1}
                  right={
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      {st?.state === "failed" ? <Tag tone="danger" label={t("stepFailed")} /> : null}
                      {link.supports("mcp/test") ? (
                        busyId === `mcp:${m.id}`
                          ? <ActivityIndicator size="small" color={c.ink3} style={{ width: 36 }} />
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
          </InsetGroup>
        )
      ) : null}

      {tab === "skills" ? (
        skills === null ? <Skeleton rows={3} /> : !skills.length ? <Empty icon="sparkles" text={t("noItems")} /> : (
          <InsetGroup>
            {skills.map((s, index) => (
              <Row
                key={`${s.builtin ? "b" : "u"}:${s.id}`}
                icon="sparkles"
                title={s.name || s.id}
                note={s.description || null}
                last={index === skills.length - 1}
                right={
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {s.builtin ? <Tag label={t("builtinLabel")} /> : null}
                    {(s.builtin ? link.supports("skill/builtinSetEnabled") : link.supports("skill/setEnabled")) ? (
                      <Toggle label={s.name || s.id} value={s.enabled} onChange={(next) => void toggleSkill(s, next)} />
                    ) : null}
                  </View>
                }
              />
            ))}
          </InsetGroup>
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
                        ? <ActivityIndicator size="small" color={c.ink3} style={{ width: 36 }} />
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

      {tab === "subagents" ? (
        subagents === null ? <Skeleton rows={3} /> : !subagents.length ? <Empty icon="agent" text={t("noItems")} /> : (
          <InsetGroup>
            {subagents.map((s, index) => (
              <Row
                key={s.id}
                icon="agent"
                title={s.name || s.id}
                note={s.description ?? null}
                last={index === subagents.length - 1}
                right={link.supports("subagent/setEnabled") ? (
                  <Toggle label={s.name || s.id} value={s.enabled} onChange={(next) => void toggleSubagent(s, next)} />
                ) : null}
              />
            ))}
          </InsetGroup>
        )
      ) : null}
      </SoftEnter>
    </ScrollView>
  );
}
