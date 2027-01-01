export type AuthorizedFolder = {
  id: string;
  name: string;
  path: string;
};

export type DeviceFilesStatus = {
  platform: "ios" | "android" | "unsupported";
  documentsPath: string;
  externalStoragePath: string;
  allFilesGranted: boolean;
  authorizedFolders: AuthorizedFolder[];
};

export type DeviceDirEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
};

export type DeviceListResult = {
  ok: boolean;
  path?: string;
  truncated?: boolean;
  error?: string;
  entries: DeviceDirEntry[];
};

export type DeviceReadResult = {
  ok: boolean;
  path?: string;
  content?: string;
  size?: number;
  truncated?: boolean;
  error?: string;
};

export type DeviceWriteResult = {
  ok: boolean;
  path?: string;
  size?: number;
  error?: string;
};

export type DevicePickFolderResult = {
  ok: boolean;
  cancelled?: boolean;
  folder?: AuthorizedFolder;
  error?: string;
};

export interface DeviceFilesExecutor {
  readonly supported: boolean;
  getStatus(): Promise<DeviceFilesStatus>;
  requestAllFilesPermission(): Promise<boolean>;
  pickFolder(): Promise<DevicePickFolderResult>;
  removeFolder(id: string): Promise<boolean>;
  listDir(path: string, maxEntries?: number): Promise<DeviceListResult>;
  readFile(path: string, maxBytes?: number): Promise<DeviceReadResult>;
  writeFile(path: string, content: string): Promise<DeviceWriteResult>;
  deleteFile(path: string): Promise<{ ok: boolean; path?: string; error?: string }>;
  mkdir(path: string): Promise<{ ok: boolean; path?: string; error?: string }>;
}

/**
 * Whether a path targets the real device filesystem rather than the SQLite sandbox workspace.
 * Real device paths start with `/` (e.g. `/sdcard/Download/a.md` or an authorized iOS folder path)
 * or with the explicit `device://` scheme (`device://Documents/...`, `device://sdcard/...`, `device://folder/<id>/...`).
 */
export function isDeviceFilePath(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  return trimmed.startsWith("/") || /^device:\/\//i.test(trimmed);
}
