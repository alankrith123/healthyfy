import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/token";
import type { UserRole } from "@/types";

// Each role's area of the app. Checked on the server before any page in it loads.
const ROLE_AREAS: Record<string, UserRole> = {
  "/patient": "patient",
  "/doctor": "doctor",
  "/admin": "admin",
};

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const area = Object.keys(ROLE_AREAS).find((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!area) return NextResponse.next();

  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }
  if (session.role !== ROLE_AREAS[area]) {
    return NextResponse.redirect(new URL(`/${session.role}/dashboard`, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/patient/:path*", "/doctor/:path*", "/admin/:path*"],
};
