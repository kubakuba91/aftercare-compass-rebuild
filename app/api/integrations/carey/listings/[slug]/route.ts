import { careyHandlers } from "@/lib/carey/repository";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return careyHandlers.detail(request, (await params).slug);
}
