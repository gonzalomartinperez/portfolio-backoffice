import { handleAuthRequest } from "../../../../server/auth/handler.ts";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = handleAuthRequest;
export const POST = handleAuthRequest;
