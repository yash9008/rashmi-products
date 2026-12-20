export const ANDROID_RELEASES_BUCKET = "android-releases";
export const ANDROID_LATEST_MANIFEST_PATH = "latest.json";

export interface AndroidReleaseManifest {
  versionCode: number;
  versionName: string;
  fileName: string;
  sha256?: string;
  notes?: string;
  releasedAt?: string;
}

const SAFE_APK_FILE_NAME = /^[A-Za-z0-9._-]+\.apk$/;
const SHA256_HEX = /^[a-fA-F0-9]{64}$/;

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseAndroidReleaseManifest(
  raw: unknown
): AndroidReleaseManifest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;

  const versionCode = record.versionCode;
  if (
    typeof versionCode !== "number" ||
    !Number.isSafeInteger(versionCode) ||
    versionCode <= 0
  ) {
    return null;
  }

  if (typeof record.versionName !== "string") return null;
  const versionName = record.versionName.trim();
  if (versionName.length === 0 || versionName.length > 40) return null;

  if (typeof record.fileName !== "string") return null;
  const fileName = record.fileName;
  if (
    fileName.length === 0 ||
    fileName.includes("..") ||
    fileName.includes("/") ||
    fileName.includes("\\") ||
    !SAFE_APK_FILE_NAME.test(fileName)
  ) {
    return null;
  }

  let sha256: string | undefined;
  if (record.sha256 !== undefined && record.sha256 !== null) {
    if (typeof record.sha256 !== "string") return null;
    const trimmedSha = record.sha256.trim();
    if (trimmedSha.length > 0) {
      if (!SHA256_HEX.test(trimmedSha)) return null;
      sha256 = trimmedSha.toLowerCase();
    }
  }

  const notes = optionalTrimmedString(record.notes);
  const releasedAt = optionalTrimmedString(record.releasedAt);

  return {
    versionCode,
    versionName,
    fileName,
    ...(sha256 ? { sha256 } : {}),
    ...(notes ? { notes } : {}),
    ...(releasedAt ? { releasedAt } : {}),
  };
}
