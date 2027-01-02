import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Keyboard, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { t } from "@/i18n";
import { newId } from "@/lib/id";
import { useStore } from "@/lib/use-store";
import { readBaseUrl } from "@/models/protocol";
import { mcpServers, removeMcpServer, saveMcpServer, testMcpServer } from "@/models/registry";
import type { McpServerConfig, McpToolInfo, McpTransport } from "@/models/types";
import { space, type, useTheme } from "@/theme";
import { Foot, LINE } from "@/ui/Composer";
import { Button, Field, InsetGroup, Row, Segmented, Toggle } from "@/ui/controls";
import { Bar, OverForm, Screen, column, underBars, useBarInset, useLeave, useLow } from "@/ui/Screen";
import { Confirm } from "@/ui/Sheet";
import { toast } from "@/ui/toast";

const TRANSPORTS: readonly McpTransport[] = ["auto", "streamable-http", "sse"];

function McpForm({ initial, saved }: { initial: McpServerConfig; saved: boolean }) {
  const { c } = useTheme();
  const leave = useLeave();
  const top = useBarInset();
  const low = useLow();
  const [foot, setFoot] = useState(LINE);

  const [name, setName] = useState(initial.name);
  const [urlInput, setUrlInput] = useState(initial.url);
  const [transport, setTransport] = useState<McpTransport>(initial.transport);
  const [headerName, setHeaderName] = useState(initial.headerName ?? "");
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(initial.enabled);
  const [tools, setTools] = useState<McpToolInfo[]>(initial.tools);
  const [syncedAt, setSyncedAt] = useState<number | undefined>(initial.lastSyncedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const checked = readBaseUrl(urlInput);
  const validUrl = "url" in checked ? checked.url : null;
  const urlError = urlInput.trim() && "problem" in checked
    ? t(checked.problem === "insecure" ? "urlInsecure" : "urlFormat")
    : null;
  const displayName = name.trim() || validUrl?.replace(/^https?:\/\//, "").split("/")[0] || "";
  const canSave = Boolean(validUrl && displayName);

  const testAndFetch = async () => {
    if (!validUrl) return;
    Keyboard.dismiss();
    setBusy(true);
    setError(null);
    try {
      const found = await testMcpServer(
        { id: initial.id, url: validUrl, transport, ...(headerName.trim() ? { headerName: headerName.trim() } : {}) },
        secret.trim() || (saved ? null : ""),
      );
      setTools(found);
      setSyncedAt(Date.now());
      toast(t("mcpDiscoveredTools", { count: found.length }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("testFailed"));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!validUrl || !displayName) return;
    await saveMcpServer(
      {
        id: initial.id,
        name: displayName,
        url: validUrl,
        transport,
        enabled,
        ...(headerName.trim() ? { headerName: headerName.trim() } : {}),
        tools,
        ...(syncedAt ? { lastSyncedAt: syncedAt } : {}),
      },
      secret.trim() || (saved ? null : ""),
    );
    leave();
  };

  return (
    <Screen bar={<Bar title={saved ? initial.name : t("addMcpServer")} />}>
      <KeyboardAwareScrollView
        bottomOffset={low ? space.xs : foot + space.l}
        {...underBars(top, foot)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        style={{ flex: 1 }}
        contentContainerStyle={[column, { paddingTop: top + space.m, paddingBottom: foot + space.xxl, gap: space.xl }]}
      >
        <InsetGroup>
          <View style={{ padding: space.l, gap: space.l }}>
            <Field label={t("serviceName")} value={name} onChangeText={setName} placeholder={displayName || t("mcpDefaultName")} maxLength={40} />
            <Field
              label={t("mcpUrl")}
              value={urlInput}
              onChangeText={(next) => { setUrlInput(next); setError(null); }}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="https://example.com/mcp"
              error={urlError}
            />
            <View style={{ gap: 6 }}>
              <Text style={[type.caption, { fontSize: 12.5, fontWeight: "600", color: c.ink2 }]}>{t("mcpTransport")}</Text>
              <Segmented<McpTransport>
                label={t("mcpTransport")}
                value={transport}
                onChange={(next) => setTransport(next)}
                options={TRANSPORTS.map((value) => ({ value, label: t(`mcpTransport_${value}`) }))}
              />
            </View>
            <Button compact icon="retry" label={t("mcpFetchTools")} busy={busy} disabled={!validUrl} onPress={() => void testAndFetch()} />
            {error ? <Text selectable style={[type.note, { color: c.danger, lineHeight: 19 }]}>{error}</Text> : null}
          </View>
        </InsetGroup>

        <InsetGroup note={t("mcpSecretHint")}>
          <View style={{ padding: space.l, gap: space.l }}>
            <Field
              label={t("mcpHeaderName")}
              value={headerName}
              onChangeText={setHeaderName}
              monospaced
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Authorization"
            />
            <Field
              label={t("mcpSecret")}
              value={secret}
              onChangeText={setSecret}
              monospaced
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              textContentType="none"
              placeholder={saved ? t("keySaved") : ""}
            />
          </View>
        </InsetGroup>

        <InsetGroup>
          <Row
            last
            icon="server"
            title={t("mcpEnabled")}
            right={<Toggle label={t("mcpEnabled")} value={enabled} onChange={setEnabled} />}
          />
        </InsetGroup>

        {tools.length ? (
          <InsetGroup title={t("mcpDiscoveredTools", { count: tools.length })}>
            {tools.map((tool, index) => (
              <Row key={tool.name} icon="tool" title={tool.name} note={tool.description || undefined} last={index === tools.length - 1} />
            ))}
          </InsetGroup>
        ) : null}

        {saved ? (
          <InsetGroup>
            <Row icon="remove" danger last title={t("removeMcpServer")} onPress={() => setRemoving(true)} />
          </InsetGroup>
        ) : null}
      </KeyboardAwareScrollView>
      <OverForm>
        <Foot onSize={setFoot}>
          <Button kind="primary" label={t("save")} disabled={!canSave} onPress={() => void save()} />
        </Foot>
      </OverForm>
      <Confirm
        open={removing}
        title={t("removeMcpServer")}
        text={t("removeMcpServerBody")}
        action={t("remove")}
        onClose={() => setRemoving(false)}
        onConfirm={() => { leave(); void removeMcpServer(initial.id); }}
      />
    </Screen>
  );
}

export default function McpServerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const existing = useStore(mcpServers).find((server) => server.id === id);
  const [first] = useState(existing);
  const target = existing ?? first;
  if (target) return <McpForm initial={target} saved />;
  const draft: McpServerConfig = { id: newId(), name: "", url: "", transport: "auto", enabled: true, tools: [] };
  return <McpForm initial={draft} saved={false} />;
}
