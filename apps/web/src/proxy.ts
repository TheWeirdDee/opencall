import { NextResponse, type NextRequest } from "next/server";

// /api/v1 is rewritten to the API, which would otherwise see every visitor as the web host's own
// address and apply one rate limit and one starter-kit allowance to all of them. On Vercel,
// x-real-ip is set by the platform and cannot be supplied by the visitor.
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete("x-opencall-proxy-secret");
  headers.delete("x-opencall-client-ip");
  const secret = process.env.WEB_PROXY_SECRET;
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (secret && ip) {
    headers.set("x-opencall-proxy-secret", secret);
    headers.set("x-opencall-client-ip", ip);
  }
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: "/api/v1/:path*" };
