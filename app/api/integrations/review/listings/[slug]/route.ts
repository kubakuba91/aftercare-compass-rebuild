import { reviewHandlers } from "@/lib/carey/repository";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug } = await context.params;
  return reviewHandlers.detail(request, slug);
}
