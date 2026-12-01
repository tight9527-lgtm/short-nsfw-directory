import { NextRequest, NextResponse } from "next/server";
import {
  cancelOneClickProduction,
  getOneClickProduction,
} from "@/lib/engine/productionManager";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ productionId: string }> }
) {
  const { productionId } = await context.params;
  const production = await getOneClickProduction(productionId);
  if (!production) {
    return NextResponse.json({ error: "一键成片任务不存在" }, { status: 404 });
  }
  return NextResponse.json({ production });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ productionId: string }> }
) {
  const { productionId } = await context.params;
  let action = "cancel";
  try {
    const body = (await req.json()) as { action?: string };
    if (body.action) action = body.action;
  } catch {
    // default cancel
  }
  if (action !== "cancel") {
    return NextResponse.json(
      { error: `不支持的操作: ${action}` },
      { status: 400 }
    );
  }
  const res = await cancelOneClickProduction(productionId);
  return NextResponse.json(res);
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ productionId: string }> }
) {
  const { productionId } = await context.params;
  const res = await cancelOneClickProduction(productionId);
  return NextResponse.json(res);
}
