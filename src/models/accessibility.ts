export type AccessibilityStatus = {
  connected: boolean;
  apiLevel: number;
  canTakeScreenshot: boolean;
  currentPackage: string;
  currentActivity: string;
};

export type UiNodeBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
  cx: number;
  cy: number;
};

export type UiNode = {
  index: number;
  text: string;
  desc: string;
  id: string;
  className: string;
  clickable: boolean;
  editable: boolean;
  scrollable: boolean;
  checkable: boolean;
  checked: boolean;
  focused: boolean;
  bounds: UiNodeBounds;
};

export type ScreenTreeResult = {
  ok: boolean;
  error?: string;
  packageName?: string;
  activity?: string;
  screenWidth?: number;
  screenHeight?: number;
  nodes: UiNode[];
};

export type ScreenshotResult = {
  ok: boolean;
  error?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  data?: string;
};

export type InstalledAppInfo = {
  packageName: string;
  label: string;
};

export type UiActionRequest = {
  action: "tap" | "long_press" | "swipe" | "input_text" | "global" | "launch_app";
  index?: number;
  text?: string;
  id?: string;
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  durationMs?: number;
  globalAction?: "back" | "home" | "recents" | "notifications" | "quick_settings" | "power_dialog" | "lock_screen";
  packageName?: string;
};

export type UiActionResult = {
  ok: boolean;
  detail?: string;
  error?: string;
};

export interface AccessibilityExecutor {
  readonly supported: boolean;
  getStatus(): Promise<AccessibilityStatus>;
  openSettings(): Promise<boolean>;
  listApps(query?: string): Promise<InstalledAppInfo[]>;
  getScreenTree(maxNodes?: number): Promise<ScreenTreeResult>;
  takeScreenshot(maxWidth?: number, quality?: number): Promise<ScreenshotResult>;
  performAction(request: UiActionRequest): Promise<UiActionResult>;
}

/** Format an Android Accessibility UI tree into a compact, token-efficient text summary for the LLM. */
export function formatScreenTree(tree: ScreenTreeResult): string {
  const header = [
    tree.packageName ? `App: ${tree.packageName}` : "",
    tree.activity ? `Activity: ${tree.activity}` : "",
    tree.screenWidth && tree.screenHeight ? `Screen: ${tree.screenWidth}x${tree.screenHeight}` : "",
  ].filter(Boolean).join(" | ");

  const lines: string[] = [];
  if (header) lines.push(header);
  if (!tree.nodes.length) {
    lines.push("(no visible interactive UI nodes)");
    return lines.join("\n");
  }

  for (const node of tree.nodes) {
    const flags: string[] = [];
    if (node.clickable) flags.push("click");
    if (node.editable) flags.push("edit");
    if (node.scrollable) flags.push("scroll");
    if (node.checkable) flags.push(node.checked ? "checked" : "unchecked");
    if (node.focused) flags.push("focused");
    const label = node.text || node.desc;
    const alt = node.text && node.desc && node.desc !== node.text ? ` (${node.desc})` : "";
    const parts = [
      `[${node.index}]`,
      node.className || "View",
      label ? `"${label}"${alt}` : "",
      flags.length ? `{${flags.join(",")}}` : "",
      `@(${node.bounds.cx},${node.bounds.cy})`,
      node.id ? `id=${node.id}` : "",
    ].filter(Boolean);
    lines.push(parts.join(" "));
  }
  return lines.join("\n");
}

/** Human-readable one-line summary for approval cards. */
export function describeUiAction(args: Record<string, unknown>): string {
  const action = String(args.action ?? "");
  switch (action) {
    case "tap":
    case "long_press": {
      const verb = action === "long_press" ? "Long press" : "Tap";
      if (typeof args.text === "string" && args.text) return `${verb} "${args.text}"`;
      if (typeof args.index === "number") return `${verb} node [${args.index}]`;
      if (typeof args.id === "string" && args.id) return `${verb} id=${args.id}`;
      if (typeof args.x === "number" && typeof args.y === "number") return `${verb} (${args.x}, ${args.y})`;
      return verb;
    }
    case "swipe":
      return `Swipe (${args.x1},${args.y1}) → (${args.x2},${args.y2})`;
    case "input_text":
      return `Input text: "${String(args.text ?? "").slice(0, 60)}"`;
    case "global":
      return `System button: ${String(args.globalAction ?? "")}`;
    case "launch_app":
      return `Launch app: ${String(args.packageName ?? "")}`;
    default:
      return action || "Android UI action";
  }
}
