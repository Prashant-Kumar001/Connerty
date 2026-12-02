// Small shared helpers for the end-to-end scripts: a cookie-jar HTTP client + assertion counter.
export const BASE = process.env.BASE ?? "http://localhost:5000";

let pass = 0,
  fail = 0;
const failures = [];
export function check(name, ok, extra = "") {
  ok ? pass++ : (fail++, failures.push(name));
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra ? "  -> " + extra : ""}`,
  );
}
export function finish() {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log("Failures:\n - " + failures.join("\n - "));
  process.exit(fail ? 1 : 0);
}

export class Client {
  constructor() {
    this.jar = new Map();
  }
  cookieHeader(path = "/") {
    return [...this.jar.values()]
      .filter((c) => path.startsWith(c.path))
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  }
  absorb(res) {
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = raw.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq),
        value = pair.slice(eq + 1);
      const a = Object.fromEntries(
        attrs.map((x) => {
          const i = x.indexOf("=");
          return i < 0
            ? [x.toLowerCase(), true]
            : [x.slice(0, i).toLowerCase(), x.slice(i + 1)];
        }),
      );
      const expired =
        a["max-age"] === "0" || (a.expires && new Date(a.expires) < new Date());
      if (expired || value === "") this.jar.delete(name);
      else this.jar.set(name, { name, value, path: a.path ?? "/" });
    }
  }
  get accessToken() {
    return this.jar.get("access_token")?.value;
  }
  async req(method, path, body, { csrf = true, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    const ck = this.cookieHeader("/api" + path);
    if (ck) h.Cookie = ck;
    if (csrf && method !== "GET" && this.jar.get("csrf_token"))
      h["X-CSRF-Token"] = this.jar.get("csrf_token").value;
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.absorb(res);
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, headers: res.headers };
  }
  get(p, o) {
    return this.req("GET", p, undefined, o);
  }
  post(p, b, o) {
    return this.req("POST", p, b ?? {}, o);
  }
  patch(p, b, o) {
    return this.req("PATCH", p, b, o);
  }
  del(p, o) {
    return this.req("DELETE", p, undefined, o);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
