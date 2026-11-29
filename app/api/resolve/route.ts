import { NextResponse } from "next/server";
import { parseTarget, getPin, getBoardVideos } from "@/lib/pinterest";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { url } = await req.json();
    if (!url || typeof url !== "string") return NextResponse.json({ error: "Missing url" }, { status: 400 });
    const target = await parseTarget(url);
    if (target.kind === "pin") {
      const pin = await getPin(target.id);
      return NextResponse.json({ kind: "pin", results: [pin] });
    }
    const board = await getBoardVideos(target);
    return NextResponse.json({ kind: "board", ...board });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || "Failed" }, { status: 422 });
  }
}
