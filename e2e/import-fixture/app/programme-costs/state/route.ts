// Fixture harness for programme costs on the Estimating screen. TEST ONLY. See ../actions.ts.
import { NextResponse } from "next/server";
import { fixtureProgrammeCostsControl } from "../actions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    if (process.env.CONSTRUCTA_IMPORT_FIXTURE !== "1") return new NextResponse(null, { status: 404 });
    const run = new URL(request.url).searchParams.get("run") ?? "default";
    return NextResponse.json(await fixtureProgrammeCostsControl(run, await request.json().catch(() => ({}))));
}
