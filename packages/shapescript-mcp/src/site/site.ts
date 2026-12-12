// The site around the MCP server: signing in, the assistants signed in for
// somebody, the shared models' pages and what a page asks. One function from
// a Request to a Response, or to null for an address that is not the site's
// (the MCP server's own, which `serve` answers).
import { auth } from "./auth";
import { refused, type Env } from "./base";
import { oauth } from "./oauth";
import { api, home, pages } from "./shapes";

/** Answers a request to anything but the MCP server; null where there is
 *  nothing of the site's. */
export async function site(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  const parts = pathname.split("/").filter(Boolean);
  try {
    const signing = await oauth(request, env);
    if (signing) return signing;
    if (parts[0] === "api" && parts[1] === "auth")
      return await auth(request, env, parts.slice(2));
    if (parts[0] === "api" && (parts[1] === "shapes" || parts[1] === "admin"))
      return await api(request, env, parts.slice(1));
    if (parts[0] === "shapes") return await pages(request, env);
    if (parts.length === 0 && request.method === "GET")
      return home(request, env);
    return null;
  } catch (error) {
    console.error(error);
    return refused(500, "something went wrong here");
  }
}
