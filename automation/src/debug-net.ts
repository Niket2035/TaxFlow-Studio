import type { BrowserContext, Request, Response } from "playwright";

const SECRET = /pass|pwd|token|authorization|cookie|pan|otp|captcha|secret|session|csrf|user|mobile|email|phone|dob|client/i;

/** Trace login API field names, safe non-string values, header names, and response codes. */
export function traceLogin(ctx: BrowserContext, out: (m: string) => void) {
  const isLogin = (url: string) => /loginapi\/login/i.test(url);

  const onReq = async (req: Request) => {
    if (req.method() !== "POST" || !isLogin(req.url())) return;

    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(req.postData() ?? "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      // Do not log an unparseable body; it may contain credentials.
    }

    const safe = Object.fromEntries(
      Object.entries(body).map(([key, value]) => {
        if (SECRET.test(key)) return [key, "<redacted>"];
        if (typeof value === "string") return [key, "<redacted>"];
        if (value === null || typeof value === "number" || typeof value === "boolean") {
          return [key, value];
        }
        return [key, `<${Array.isArray(value) ? "array" : "object"}>`];
      }),
    );
    const headers = Object.keys(await req.allHeaders()).sort().join(",");
    out(`[req] fields=${JSON.stringify(safe)}`);
    out(`[req] headers=${headers}`);
  };

  const onRes = async (res: Response) => {
    if (res.request().method() !== "POST" || !isLogin(res.url())) return;
    try {
      const payload: unknown = await res.json();
      const messages =
        payload && typeof payload === "object" && "messages" in payload
          ? (payload as { messages?: unknown }).messages
          : undefined;
      const codes = Array.isArray(messages)
        ? messages
            .map((message) =>
              message && typeof message === "object" && "code" in message
                ? String((message as { code: unknown }).code)
                : "",
            )
            .filter(Boolean)
        : [];
      out(`[res] ${res.status()} codes=${codes.join(",") || "none"}`);
    } catch {
      out(`[res] ${res.status()} (unreadable body)`);
    }
  };

  ctx.on("request", onReq);
  ctx.on("response", onRes);
}
