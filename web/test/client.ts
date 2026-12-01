/**
 * Calls the Next.js route handlers directly, with a small supertest-like API:
 *   await request().post("/login").send({ ... })
 *   await request().post("/scan").set({ Authorization: "Bearer …" }).attach("image", buffer, "card.png")
 */
import * as adminUser from "@/app/admin/api/users/[username]/route";
import * as adminReset from "@/app/admin/api/users/[username]/reset-password/route";
import * as adminUsers from "@/app/admin/api/users/route";
import * as adminStats from "@/app/admin/api/stats/route";
import * as apk from "@/app/app.apk/route";
import * as card from "@/app/card/route";
import * as vcf from "@/app/card.vcf/route";
import * as draft from "@/app/draft/route";
import * as health from "@/app/health/route";
import * as login from "@/app/login/route";
import * as me from "@/app/me/route";
import * as scan from "@/app/scan/route";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Response | Promise<Response>;
type Module = Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", unknown>>;

/** Same paths as the app/ folder; ":name" segments become params. */
const routes: [string, Module][] = [
  ["/health", health],
  ["/login", login],
  ["/me", me],
  ["/scan", scan],
  ["/draft", draft],
  ["/card", card],
  ["/card.vcf", vcf],
  ["/app.apk", apk],
  ["/admin/api/users", adminUsers],
  ["/admin/api/stats", adminStats],
  ["/admin/api/users/:username", adminUser],
  ["/admin/api/users/:username/reset-password", adminReset],
];

function match(pathname: string): [Module, Record<string, string>] | null {
  const parts = pathname.split("/").filter(Boolean);
  for (const [pattern, mod] of routes) {
    const p = pattern.split("/").filter(Boolean);
    if (p.length !== parts.length) continue;
    const params: Record<string, string> = {};
    if (p.every((seg, i) => (seg.startsWith(":") ? ((params[seg.slice(1)] = parts[i]), true) : seg === parts[i]))) return [mod, params];
  }
  return null;
}

export type TestResponse = { status: number; body: any; text: string; headers: Record<string, string> };

class TestRequest implements PromiseLike<TestResponse> {
  private headers: Record<string, string> = {};
  private body?: unknown;
  private form?: FormData;

  constructor(
    private method: "GET" | "POST" | "PATCH" | "DELETE",
    private path: string,
  ) {}

  set(h: Record<string, string>) {
    Object.assign(this.headers, h);
    return this;
  }

  send(body: unknown) {
    this.body = body;
    return this;
  }

  attach(field: string, data: Buffer, filename: string) {
    this.form ??= new FormData();
    this.form.append(field, new Blob([new Uint8Array(data)]), filename);
    return this;
  }

  then<A = TestResponse, B = never>(ok?: ((r: TestResponse) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, fail);
  }

  private async run(): Promise<TestResponse> {
    const url = new URL(this.path, "http://test");
    const found = match(url.pathname);
    let res: Response;
    if (!found) res = new Response("Not found", { status: 404 });
    else {
      const [mod, params] = found;
      const handler = mod[this.method] as Handler | undefined;
      if (!handler) res = new Response("Method not allowed", { status: 405 });
      else {
        const init: RequestInit = { method: this.method, headers: { ...this.headers } };
        if (this.form) init.body = this.form;
        else if (this.body !== undefined) {
          init.body = JSON.stringify(this.body);
          (init.headers as Record<string, string>)["Content-Type"] = "application/json";
        }
        res = await handler(new Request(url, init), { params: Promise.resolve(params) });
      }
    }
    const text = Buffer.from(await res.arrayBuffer()).toString("utf8");
    let body: unknown = {};
    try {
      body = JSON.parse(text);
    } catch {}
    return { status: res.status, body, text, headers: Object.fromEntries([...res.headers].map(([k, v]) => [k.toLowerCase(), v])) };
  }
}

export const request = () => ({
  get: (p: string) => new TestRequest("GET", p),
  post: (p: string) => new TestRequest("POST", p),
  patch: (p: string) => new TestRequest("PATCH", p),
  delete: (p: string) => new TestRequest("DELETE", p),
});
