/**
 * Clean ANSI escape sequences (CSI, OSC, charset shifts) and apply simple
 * carriage-return / backspace normalization so raw PTY output renders legibly
 * in a mobile monospace console.
 */
const OSC_RE = /\x1B\][^\x07\x1B]*(?:\x07|\x1B\\)/g;
const CSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const ESC_SINGLE_RE = /\x1B[@-Z\\-_]/g;

export function stripAnsi(raw: string): string {
  if (!raw) return "";
  const noEsc = raw
    .replace(OSC_RE, "")
    .replace(CSI_RE, "")
    .replace(ESC_SINGLE_RE, "")
    .replace(/\x07/g, "");

  // Normalize CRLF -> LF, then handle bare \r line overwrites (e.g. progress bars)
  const normalized = noEsc.replace(/\r\n/g, "\n");
  const outLines: string[] = [];
  for (const segment of normalized.split("\n")) {
    const parts = segment.split("\r");
    let line = parts[parts.length - 1] ?? "";
    // Apply backspace (\b) cleanly
    if (line.includes("\b")) {
      const chars: string[] = [];
      for (const ch of line) {
        if (ch === "\b") chars.pop();
        else chars.push(ch);
      }
      line = chars.join("");
    }
    outLines.push(line);
  }
  return outLines.join("\n");
}

const MAX_TERMINAL_CHARS = 60_000;

/** Append cleaned terminal output while keeping the in-memory ring bounded. */
export function appendTerminalOutput(existing: string, incoming: string, maxChars = MAX_TERMINAL_CHARS): string {
  const cleaned = stripAnsi(incoming);
  if (!cleaned) return existing;
  const combined = existing + cleaned;
  if (combined.length <= maxChars) return combined;
  return combined.slice(combined.length - maxChars);
}
