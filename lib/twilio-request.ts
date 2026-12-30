import { validateRequest } from "twilio";
import { publicAppUrl } from "@/lib/app-urls";

export async function verifiedSms(request: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const signature = request.headers.get("x-twilio-signature");
  const url = process.env.TWILIO_SMS_WEBHOOK_URL || publicAppUrl("/api/sms/twilio");
  if (!token || !signature || !url.startsWith("https://") ||
      request.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded")
    return null;
  const form = await request.formData().catch(() => null);
  if (!form) return null;
  const params: Record<string, string> = Object.create(null);
  for (const [key, value] of form) {
    if (typeof value !== "string" || key in params) return null;
    params[key] = value;
  }
  if (!validateRequest(token, signature, url, params)) return null;
  return form;
}
