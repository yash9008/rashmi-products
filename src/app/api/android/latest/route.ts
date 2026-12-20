import { connection } from "next/server";
import { handleAndroidLatestRequest } from "@/lib/server/android-latest";

export async function GET(request: Request) {
  await connection();
  return handleAndroidLatestRequest(request);
}
