import { connection } from "next/server";
import {
  ANDROID_LATEST_MANIFEST_PATH,
  ANDROID_RELEASES_BUCKET,
  parseAndroidReleaseManifest,
} from "@/lib/android-release";
import { NO_STORE_HEADERS, requireSyncAuth } from "@/lib/server/auth";
import { getSupabaseAdmin } from "@/lib/server/supabase";

function unavailableResponse(): Response {
  return Response.json(
    { available: false },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function GET(request: Request) {
  await connection();

  const auth = await requireSyncAuth(request);
  if (!auth.ok) {
    return auth.response;
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return unavailableResponse();
  }

  try {
    const { data: manifestBlob, error: manifestError } = await supabase.storage
      .from(ANDROID_RELEASES_BUCKET)
      .download(ANDROID_LATEST_MANIFEST_PATH);
    if (manifestError || !manifestBlob) {
      return unavailableResponse();
    }

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(await manifestBlob.text());
    } catch {
      return unavailableResponse();
    }

    const manifest = parseAndroidReleaseManifest(rawManifest);
    if (!manifest) {
      return unavailableResponse();
    }

    const { data: signed, error: signError } = await supabase.storage
      .from(ANDROID_RELEASES_BUCKET)
      .createSignedUrl(manifest.fileName, 600);
    if (signError || !signed?.signedUrl) {
      return Response.json(
        { error: "Failed to sign release download URL" },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    return Response.json(
      {
        available: true,
        versionCode: manifest.versionCode,
        versionName: manifest.versionName,
        fileName: manifest.fileName,
        downloadUrl: signed.signedUrl,
        ...(manifest.sha256 ? { sha256: manifest.sha256 } : {}),
        ...(manifest.notes ? { notes: manifest.notes } : {}),
        ...(manifest.releasedAt ? { releasedAt: manifest.releasedAt } : {}),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[api/android/latest] Failed to load latest release:", err);
    return Response.json(
      { error: "Failed to load latest release" },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
