import * as Haptics from "expo-haptics";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";

import { errorText, has, t } from "@/i18n";
import { errorCode, type RemoteConversation } from "@/machines/remote-conversation";
import type { LanConversation, LanExpertConfirmation, LanInputRequest, LanProposal, LanToolApproval } from "@/racp";
import { radius, space, type, useTheme } from "@/theme";

import { Button } from "./controls";
import { Dock } from "./Composer";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import { Needed } from "./Signs";
import { toast } from "./toast";

/** A panel can appear under a finger; its buttons wait, so no tap settles an unread request. */
const ARM_MS = 450;
const REMOVED = ["oldText", "old_string"];
const ADDED = ["newText", "new_string"];

type Action = { label: string; primary?: boolean; ready?: boolean; run(): Promise<void> };

function Panel({ title, note, badge, actions, children, online }: { title: string; note?: string; badge?: string | null; actions: Action[]; children: ReactNode; online: boolean }) {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { const timer = setTimeout(() => setArmed(true), ARM_MS); return () => clearTimeout(timer); }, []);
  const run = async (action: Action) => {
    setBusy(action.label);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      await action.run();
    } catch (error) {
      const code = errorCode(error) === "FAILED" ? String((error as { code?: unknown }).code ?? "FAILED") : errorCode(error);
      toast(["NOT_FOUND", "APPROVAL_EXPIRED", "APPROVAL_STALE", "CONFLICT"].includes(code) ? t("decidedElsewhere") : errorText(code));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dock>
      <View style={{ paddingTop: space.l, gap: space.m }}>
        <View style={{ flexDirection: "row", gap: space.m, paddingHorizontal: space.l }}>
          <View style={{ paddingTop: 2 }}><Needed size={20} /></View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: c.ink }]}>{title}</Text>
            {note ? <Text style={[type.note, { color: c.ink2 }]}>{note}</Text> : null}
          </View>
          {badge ? <Text style={[type.label, { color: c.danger, paddingTop: 2 }]}>{badge}</Text> : null}
        </View>
        <ScrollView style={{ maxHeight: height * 0.4 }} contentContainerStyle={{ paddingHorizontal: space.l, gap: space.m }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        <View style={{ flexDirection: "row", gap: space.s, paddingHorizontal: space.l, paddingBottom: space.xs }}>
          {actions.map((action) => (
            <Button key={action.label} label={action.label} kind={action.primary ? "primary" : "secondary"} busy={busy === action.label} disabled={!armed || !online || busy !== null || action.ready === false} onPress={() => void run(action)} style={{ flex: action.primary ? 1.5 : 1 }} />
          ))}
        </View>
      </View>
    </Dock>
  );
}

function Option({ label, description, picked, many, onPress }: { label: string; description?: string | undefined; picked: boolean; many: boolean; onPress(): void }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole={many ? "checkbox" : "radio"} accessibilityState={{ checked: picked }} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", gap: space.m, alignItems: "center", minHeight: 48, paddingHorizontal: space.m, paddingVertical: space.s + 2, borderRadius: radius.m, backgroundColor: picked || pressed ? c.fill : undefined })}>
      <View style={{ width: 20, height: 20, borderRadius: many ? 5 : 10, borderWidth: picked ? 0 : 1.5, borderColor: c.ink3, backgroundColor: picked ? c.ink : undefined, alignItems: "center", justifyContent: "center" }}>
        {picked ? <Icon name="check" size={14} color={c.onInk} weight={3} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[type.row, { color: c.ink }]}>{label}</Text>
        {description ? <Text style={[type.note, { color: c.ink2 }]}>{description}</Text> : null}
      </View>
    </Pressable>
  );
}

function OwnText({ value, onChange, label }: { value: string; onChange(text: string): void; label: string }) {
  const { c, dark } = useTheme();
  return (
    <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={c.ink3} value={value} onChangeText={onChange} multiline keyboardAppearance={dark ? "dark" : "light"} selectionColor={c.ink} cursorColor={c.ink}
      style={{ minHeight: 46, maxHeight: 110, borderRadius: radius.m, backgroundColor: c.fill, paddingHorizontal: space.m, paddingVertical: space.m, color: c.ink, fontSize: 16 }} />
  );
}

type Common = { talk: RemoteConversation; online: boolean };

function ToolPanel({ talk, online, request }: Common & { request: LanToolApproval }) {
  const { c } = useTheme();
  const { requestId, toolName, reason, risk, agentName, details, more } = request;
  // Why it wants to, in its own words, is for reading; the rest is what will happen.
  const purpose = details.find(({ name }) => name === "description")?.text ?? "";
  const facts = details.filter(({ name }) => name !== "description");
  return (
    <Panel
      online={online} title={t("wantsTo", { name: toolName })} badge={risk === "high" ? t("riskHigh") : null}
      note={[purpose, [agentName ? t("byAgent", { name: agentName }) : "", reason, more ? t("moreWaiting", { count: more }) : ""].filter(Boolean).join(" · ")].filter(Boolean).join("\n")}
      actions={[
        { label: t("deny"), run: () => talk.decide(requestId, "deny") },
        { label: t("allowOnce"), primary: true, run: () => talk.decide(requestId, "allow-once") },
      ]}
    >
      {facts.map(({ name, text }) => {
        const key = `arg_${name}`;
        return (
          <View key={name} style={{ gap: space.xs }}>
            {facts.length > 1 ? <Text style={[type.note, { color: c.ink3 }]}>{has(key) ? t(key) : name}</Text> : null}
            <Text selectable style={[type.code, { color: c.ink, backgroundColor: REMOVED.includes(name) ? c.dangerWash : ADDED.includes(name) ? c.added : c.fill, borderRadius: radius.m, padding: space.m, overflow: "hidden" }]}>{text}</Text>
          </View>
        );
      })}
    </Panel>
  );
}

function QuestionPanel({ talk, online, request }: Common & { request: LanInputRequest }) {
  const { c } = useTheme();
  const [answers, setAnswers] = useState(request.questions.map(() => ({ picked: [] as string[], own: "" })));
  const change = (index: number, next: { picked: string[]; own: string }) => setAnswers((all) => all.map((answer, place) => (place === index ? next : answer)));
  const values = answers.map(({ picked, own }) => { const all = [...picked, ...(own.trim() ? [own.trim()] : [])]; return all.length ? all : null; });
  const single = request.questions.length === 1;
  return (
    <Panel
      online={online} title={single ? request.questions[0]!.question : t("questionTitle")}
      actions={[
        { label: t("skip"), run: () => talk.answer(request.inputId, request.questions.map(() => null)) },
        { label: t("submit"), primary: true, ready: values.some(Boolean), run: () => talk.answer(request.inputId, values) },
      ]}
    >
      {request.questions.map(({ question, options, multiSelect }, index) => {
        const { picked, own } = answers[index]!;
        return (
          <View key={index} style={{ gap: space.s }}>
            {single ? null : <Text style={[type.row, { color: c.ink }]}>{question}</Text>}
            <View style={{ gap: 2 }}>
              {options.map(({ label, description }) => (
                <Option key={label} label={label} description={description} picked={picked.includes(label)} many={multiSelect} onPress={() => change(index, multiSelect
                  ? { picked: picked.includes(label) ? picked.filter((entry) => entry !== label) : [...picked, label], own }
                  // One answer only: choosing replaces what was written.
                  : { picked: picked.includes(label) ? [] : [label], own: "" })} />
              ))}
            </View>
            <OwnText label={t("ownAnswer")} value={own} onChange={(text) => change(index, { picked: !multiSelect && text.trim() ? [] : picked, own: text })} />
          </View>
        );
      })}
    </Panel>
  );
}

function PlanPanel({ talk, online, request }: Common & { request: LanProposal }) {
  const { c } = useTheme();
  const [mode, setMode] = useState(request.permissionModes[0]);
  return (
    <Panel online={online} title={request.title} note={request.question} actions={[
      { label: t("reject"), run: () => talk.decide(request.approvalId, "reject") },
      { label: t("approve"), primary: true, run: () => talk.decide(request.approvalId, "approve", mode) },
    ]}>
      <Markdown text={request.markdown} />
      {request.permissionModes.length > 1 ? (
        <View>
          <Text style={[type.label, { color: c.ink2, paddingBottom: space.xs }]}>{t("afterApproval")}</Text>
          {request.permissionModes.map((value) => <Option key={value} label={t(`mode_${value}`)} picked={value === mode} many={false} onPress={() => setMode(value)} />)}
        </View>
      ) : null}
    </Panel>
  );
}

function ConfirmPanel({ talk, online, request }: Common & { request: LanExpertConfirmation }) {
  const [note, setNote] = useState("");
  return (
    <Panel online={online} title={request.title} note={request.expertLabel} actions={request.actions.map(({ id, label, variant, allowNote }) => ({
      label, primary: variant === "primary", run: () => talk.confirm(request.confirmationId, id, allowNote && note.trim() ? note.trim() : undefined),
    }))}>
      <Markdown text={request.summary} />
      {request.actions.some(({ allowNote }) => allowNote) ? <OwnText label={t("note")} value={note} onChange={setNote} /> : null}
    </Panel>
  );
}

/** What the conversation waits for, if this phone may settle it. Each request gets a panel of its own. */
export function Decision({ view, talk, online }: Common & { view: LanConversation }) {
  const common = { talk, online };
  if (view.toolApproval) return <ToolPanel key={view.toolApproval.requestId} {...common} request={view.toolApproval} />;
  if (view.proposal) return <PlanPanel key={view.proposal.approvalId} {...common} request={view.proposal} />;
  if (view.input) return <QuestionPanel key={view.input.inputId} {...common} request={view.input} />;
  if (view.confirmation) return <ConfirmPanel key={view.confirmation.confirmationId} {...common} request={view.confirmation} />;
  return null;
}
export const canDecide = (view: LanConversation): boolean => Boolean(view.toolApproval ?? view.proposal ?? view.input ?? view.confirmation);
