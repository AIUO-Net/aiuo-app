import { feel } from "./feel";
import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance, type ViewInstance } from "react-native";

import { errorText, has, t } from "@/i18n";
import { diffLines } from "@/lib/tools";
import { errorCode, type RemoteConversation } from "@/machines/remote-conversation";
import type { LanConversation, LanExpertConfirmation, LanInputRequest, LanProposal, LanToolApproval } from "@/racp";
import { mono, radius, space, type, useTheme } from "@/theme";

import { Button, HAIR, Segmented, Tag, useFieldLook } from "./controls";
import { Icon } from "./Icon";
import { CopyButton, Markdown } from "./Markdown";
import { useLow } from "./Screen";
import { Needed } from "./Signs";
import { toast } from "./toast";
import { toolRequest } from "./tool-copy";

/** A panel can appear under a finger; its buttons wait, so no tap settles an unread request. */
const ARM_MS = 450;
const REMOVED = ["oldText", "old_string"];
const ADDED = ["newText", "new_string"];

/** Reasons the Host words itself, in English. Two only repeat the request; leaving the project does not. */
const REASONS: Readonly<Record<string, "outsideProject" | null>> = {
  "Accesses a path outside the session workspace": "outsideProject", "Runs a shell command in your workspace": null, "Modifies files in your workspace": null,
};

/** A field in a panel names itself here, to stay in view while the keyboard takes room. */
const Writing = createContext<(field: ViewInstance | null) => void>(() => undefined);

type Action = { label: string; primary?: boolean; ready?: boolean; run(): Promise<void> };

function Panel({ title, lead, note, badge, alarm, actions, children, online }: { title: string; /** Why, in the agent's own words. */ lead?: string; note?: string; badge?: string | null; /** What makes this one different from others of its kind. */ alarm?: string | null; actions: Action[]; children: ReactNode; online: boolean }) {
  const { c, dark } = useTheme();
  const { height } = useWindowDimensions();
  const softBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // A line above the buttons as long as there is more to read before deciding.
  const seen = useRef({ room: 0, length: 0, at: 0 });
  const [more, setMore] = useState(false);
  const measure = (change: Partial<typeof seen.current>) => {
    Object.assign(seen.current, change);
    const { room, length, at } = seen.current;
    setMore(room > 0 && length - at - room > space.s);
  };
  const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => measure({ at: nativeEvent.contentOffset.y });
  const list = useRef<ScrollViewInstance>(null);
  const page = useRef<ViewInstance>(null);
  const field = useRef<ViewInstance | null>(null);
  const low = useLow();
  const [writing, setWriting] = useState(false);
  /** On a phone on its side the field is all that fits above the keyboard. */
  const alone = low && writing;
  const reveal = () => {
    if (field.current && page.current) field.current.measureLayout(page.current, (_x, y, _width, height) => list.current?.scrollTo({ y: Math.max(0, y + height - seen.current.room + space.xs), animated: true }));
  };
  useEffect(() => { const timer = setTimeout(() => setArmed(true), ARM_MS); return () => clearTimeout(timer); }, []);
  const run = async (action: Action) => {
    setBusy(action.label);
    feel.tap();
    try {
      await action.run();
      if (action.primary) feel.success();
    } catch (error) {
      feel.warn();
      const code = errorCode(error) === "FAILED" ? String((error as { code?: unknown }).code ?? "FAILED") : errorCode(error);
      toast(["GONE", "APPROVAL_EXPIRED", "APPROVAL_STALE", "CONFLICT"].includes(code) ? t("decidedElsewhere") : errorText(code));
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={{ flexShrink: 1, paddingVertical: alone ? 0 : space.l, gap: space.m }}>
      <View style={{ paddingHorizontal: space.l, gap: space.xs, display: alone ? "none" : "flex" }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.s + 2 }}>
          <View style={{ paddingTop: 2 }}><Needed size={19} /></View>
          <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.lead, { color: c.ink, flex: 1 }]}>{title}</Text>
          {badge ? <View style={{ paddingTop: 3 }}><Tag tone="danger" label={badge} /></View> : null}
        </View>
        <View style={{ paddingLeft: 19 + space.s + 2, gap: space.xs }}>
          {lead ? <Text style={[type.body, { color: c.ink }]}>{lead}</Text> : null}
          {alarm ? (
            <View accessibilityRole="alert" style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.s, borderCurve: "continuous", backgroundColor: c.dangerWash }}>
              <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: c.danger }} />
              <Text style={[type.label, { color: c.danger }]}>{alarm}</Text>
            </View>
          ) : null}
          {note ? <Text style={[type.caption, { color: c.ink2 }]}>{note}</Text> : null}
        </View>
      </View>
      <ScrollView ref={list} style={{ maxHeight: height * 0.4, flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={64}
        onLayout={({ nativeEvent }) => { measure({ room: nativeEvent.layout.height }); reveal(); }} onContentSizeChange={(_, length) => measure({ length })} onScroll={scrolled} onScrollEndDrag={scrolled} onMomentumScrollEnd={scrolled}>
        <View ref={page} collapsable={false} style={{ paddingHorizontal: space.l, paddingBottom: space.xs, gap: space.m }}><Writing value={(next) => { field.current = next; setWriting(next !== null); reveal(); }}>{children}</Writing></View>
      </ScrollView>
      <View style={{ display: alone ? "none" : "flex", flexDirection: "row", gap: space.s, paddingHorizontal: space.l, marginTop: more ? -space.m : 0, paddingTop: more ? space.m : 0, borderTopWidth: more ? HAIR : 0, borderTopColor: softBorder }}>
        {actions.map((action) => (
          <Button key={action.label} compact label={action.label} kind={action.primary ? "primary" : "secondary"} busy={busy === action.label} disabled={!armed || !online || busy !== null || action.ready === false} onPress={() => void run(action)} style={{ flex: action.primary ? 1.5 : 1 }} />
        ))}
      </View>
    </View>
  );
}

function Option({ label, description, picked, many, onPress }: { label: string; description?: string | undefined; picked: boolean; many: boolean; onPress(): void }) {
  const { c } = useTheme();
  return (
    <Pressable accessibilityRole={many ? "checkbox" : "radio"} accessibilityState={{ checked: picked }} onPress={() => { feel.select(); Keyboard.dismiss(); onPress(); }}
      style={({ pressed }) => ({ flexDirection: "row", gap: space.m, alignItems: "center", minHeight: 52, paddingHorizontal: space.m, paddingVertical: space.s + 2, borderRadius: radius.m, borderCurve: "continuous", borderWidth: 1.5, borderColor: picked ? c.ink : "transparent", backgroundColor: pressed ? c.pressed : c.fill })}>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[type.row, { color: c.ink }]}>{label}</Text>
        {description ? <Text style={[type.note, { color: c.ink2 }]}>{description}</Text> : null}
      </View>
      <View style={{ width: 22, height: 22, borderRadius: many ? 6 : 11, borderWidth: picked ? 0 : 1.5, borderColor: c.ink3, backgroundColor: picked ? c.ink : undefined, alignItems: "center", justifyContent: "center" }}>
        {picked ? <Icon name="check" size={14} color={c.onInk} weight={3} /> : null}
      </View>
    </Pressable>
  );
}

function OwnText({ value, onChange, label }: { value: string; onChange(text: string): void; label: string }) {
  const { c } = useTheme();
  const look = useFieldLook();
  const writing = use(Writing);
  const box = useRef<ViewInstance>(null);
  const [focused, setFocused] = useState(false);
  return (
    <View ref={box} collapsable={false}>
      <TextInput accessibilityLabel={label} placeholder={label} {...look} value={value} onChangeText={onChange} multiline onFocus={() => { setFocused(true); writing(box.current); }} onBlur={() => { setFocused(false); writing(null); }}
        style={{ minHeight: 52, maxHeight: 110, borderRadius: radius.m, borderCurve: "continuous", borderWidth: 1.5, borderColor: focused || value.trim() ? c.ink : "transparent", backgroundColor: c.fill, paddingHorizontal: space.m, paddingTop: 14, paddingBottom: 14, color: c.ink, fontSize: 16, lineHeight: 22 }} />
    </View>
  );
}

type Common = { talk: RemoteConversation; online: boolean };

/** The change an edit makes, line by line. */
function Diff({ before, after }: { before: string; after: string }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const lines = diffLines(before, after);
  const added = lines.filter(({ kind }) => kind === "added").length;
  const removed = lines.filter(({ kind }) => kind === "removed").length;
  return (
    <View style={{ borderRadius: 14, borderCurve: "continuous", overflow: "hidden", backgroundColor: c.fill, borderWidth: HAIR, borderColor: cardBorder }}>
      <View accessible accessibilityLabel={`${t("added")} ${added}, ${t("removed")} ${removed}`} style={{ flexDirection: "row", alignItems: "center", gap: space.s, paddingHorizontal: 14, height: 34, borderBottomWidth: HAIR, borderBottomColor: cardBorder }}>
        <Text style={[type.count, { color: "#1B7F3A", fontFamily: mono, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>{`+${added}`}</Text>
        <Text style={[type.count, { color: c.danger, fontFamily: mono, fontWeight: "600", fontVariant: ["tabular-nums"] }]}>{`−${removed}`}</Text>
        <View style={{ flexDirection: "row", gap: 3, marginLeft: "auto" }}>
          {Array.from({ length: 5 }, (_, slot) => {
            const total = added + removed || 1;
            const greens = Math.round((added / total) * 5);
            return <View key={slot} style={{ width: 6, height: 6, borderRadius: 2, backgroundColor: slot < greens ? "#1B7F3A" : c.danger, opacity: 0.72 }} />;
          })}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} nestedScrollEnabled>
        <View style={{ paddingVertical: space.xs + 2, minWidth: "100%" }}>
          {lines.map(({ kind, text }, index) => (
            <View key={index} style={{ flexDirection: "row", paddingRight: 14, paddingVertical: 1, backgroundColor: kind === "removed" ? c.dangerWash : kind === "added" ? c.added : undefined }}>
              <View style={{ width: 3, backgroundColor: kind === "removed" ? c.danger : kind === "added" ? "#1B7F3A" : "transparent", opacity: kind === "same" ? 0 : 0.75 }} />
              <Text accessibilityLabel={kind === "same" ? "" : t(kind)} style={[type.codeSmall, { width: 22, textAlign: "center", color: kind === "removed" ? c.danger : kind === "added" ? "#1B7F3A" : c.ink3 }]}>{kind === "removed" ? "−" : kind === "added" ? "+" : " "}</Text>
              <Text selectable style={[type.codeSmall, { fontFamily: mono, lineHeight: 19, color: kind === "same" ? c.ink2 : c.ink }]}>{text || " "}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

function ToolPanel({ talk, online, request }: Common & { request: LanToolApproval }) {
  const { c, dark } = useTheme();
  const cardBorder = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
  const { requestId, toolName, reason, risk, agentName, details, more } = request;
  const known = Object.hasOwn(REASONS, reason) ? REASONS[reason] : undefined;
  // Why it wants to, in its own words, is for reading; the rest is what will happen.
  const purpose = details.find(({ name }) => name === "description")?.text ?? "";
  const facts = details.filter(({ name }) => name !== "description");
  const [before, after] = [REMOVED, ADDED].map((names) => facts.find(({ name }) => names.includes(name)));
  const plain = before && after ? facts.filter((fact) => fact !== before && fact !== after) : facts;
  return (
    <Panel
      online={online} title={toolRequest(toolName)} lead={purpose} badge={risk === "high" ? t("riskHigh") : null} alarm={known ? t(known) : null}
      note={[agentName ? t("byAgent", { name: agentName }) : "", known === undefined ? reason : "", more ? t("moreWaiting", { count: more }) : ""].filter(Boolean).join(" · ")}
      actions={[
        { label: t("deny"), run: () => talk.decide(requestId, "deny") },
        { label: t("allowOnce"), primary: true, run: () => talk.decide(requestId, "allow-once") },
      ]}
    >
      {plain.map(({ name, text }) => {
        const key = `arg_${name}`;
        return (
          <View key={name} style={{ borderRadius: 14, borderCurve: "continuous", backgroundColor: c.fill, borderWidth: HAIR, borderColor: risk === "high" ? c.danger : cardBorder, overflow: "hidden" }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 14, paddingRight: 6, height: 32, borderBottomWidth: HAIR, borderBottomColor: cardBorder }}>
              <Text style={[type.micro, { color: c.ink3, fontWeight: "500" }]}>{has(key) ? t(key) : name}</Text>
              <CopyButton text={text} size={13} box={28} />
            </View>
            <View style={{ paddingHorizontal: 14, paddingVertical: 12 }}>
              <Text selectable style={[type.codeSmall, { fontFamily: mono, lineHeight: 19, color: c.ink }]}>{text}</Text>
            </View>
          </View>
        );
      })}
      {before && after ? <Diff before={before.text} after={after.text} /> : null}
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
            {single ? null : <Text style={[type.row, { color: c.ink, paddingTop: index ? space.s : 0 }]}>{question}</Text>}
            {options.map(({ label, description }) => (
              <Option key={label} label={label} description={description} picked={picked.includes(label)} many={multiSelect} onPress={() => change(index, multiSelect
                ? { picked: picked.includes(label) ? picked.filter((entry) => entry !== label) : [...picked, label], own }
                // One answer only: choosing replaces what was written.
                : { picked: picked.includes(label) ? [] : [label], own: "" })} />
            ))}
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
      {mode && request.permissionModes.length > 1 ? (
        <View style={{ gap: space.s }}>
          <Text style={[type.label, { color: c.ink2 }]}>{t("afterApproval")}</Text>
          <Segmented label={t("afterApproval")} value={mode} onChange={(value) => setMode(value)} options={request.permissionModes.map((value) => ({ value, label: t(`mode_${value}`) }))} />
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
