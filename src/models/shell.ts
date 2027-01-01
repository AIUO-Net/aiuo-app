export type RootStatus = {
  available: boolean;
  granted: boolean;
  suPath: string;
  detail: string;
};

export type ShellExecOptions = {
  useRoot?: boolean;
  cwd?: string;
  timeoutMs?: number;
};

export type ShellExecResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
};

export interface ShellExecutor {
  readonly supported: boolean;
  checkRoot(): Promise<RootStatus>;
  exec(command: string, options?: ShellExecOptions): Promise<ShellExecResult>;
}

const DESTRUCTIVE_PATTERNS: readonly RegExp[] = [
  /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/(\s|$|\*)/i,
  /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+\/(\s|$|\*)/i,
  /\bmkfs(\.[a-z0-9]+)?\b/i,
  /\bdd\s+[^\n]*\bof=\/dev\/block\//i,
  /\b(wipefs|fastboot|flash_image)\b/i,
  /\breboot\s+(bootloader|recovery|edl)\b/i,
  />\s*\/dev\/block\//i,
];

/** Detect obviously catastrophic root shell commands so approval cards can surface an explicit warning. */
export function isDestructiveShellCommand(command: string): boolean {
  const trimmed = command.trim();
  return DESTRUCTIVE_PATTERNS.some((pattern) => pattern.test(trimmed));
}
