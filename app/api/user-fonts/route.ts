import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { fontAction,type FontOptions } from "@/lib/userFonts/actions";
export const runtime="nodejs";
export function createFontsGet(options:FontOptions={}){return withVerifiedUser(fontAction("GET",options),options.verify);}
export function createFontsPost(options:FontOptions={}){return withVerifiedUser(fontAction("POST",options),options.verify);}
export const GET = createFontsGet();
export const POST = createFontsPost();
