import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const projectRoot = resolve(fileURLToPath(new URL("./", import.meta.url)));
const root = resolve(projectRoot, "site");
const port = Number(process.env.PORT || 8080);
const bundledMeasurementCache = resolve(root, "data", "lake_measurement_cache.json");
const upstreams = new Map([
  ["/api/faostat", {
    url: "https://data.humdata.org/dataset/831f37f8-625e-4cd4-be96-55f79050c295/resource/8e5dbf7c-c699-40e7-a4af-803bb16f6c63/download/syr_faostat_crops_livestock_products.csv",
    type: "text/csv; charset=utf-8",
    ttl: 60 * 60 * 1000,
    accept: "text/csv"
  }]
]);
const cache = new Map();
const measureCache = new Map();
const runningMeasures = new Map();
const mime = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".webp", "image/webp"]
]);

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", ...headers });
  res.end(body);
}

async function proxy(req, res, pathname, endpoint) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed", { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
  }
  const now = Date.now();
  const cached = cache.get(pathname);
  let record = cached && cached.expires > now ? cached : null;
  if (!record) {
    try {
      const response = await fetch(endpoint.url, {
        headers: { Accept: endpoint.accept },
        signal: AbortSignal.timeout(20000)
      });
      if (!response.ok) throw new Error(`Upstream returned ${response.status}`);
      record = { body: Buffer.from(await response.arrayBuffer()), expires: now + endpoint.ttl };
      cache.set(pathname, record);
    } catch (error) {
      console.error(`Upstream error for ${pathname}:`, error.message);
      return send(res, 502, "Upstream source unavailable", {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8"
      });
    }
  }
  return send(res, 200, req.method === "HEAD" ? undefined : record.body, {
    "Content-Type": endpoint.type,
    "Cache-Control": `public, max-age=${Math.floor(endpoint.ttl / 1000)}, stale-while-revalidate=300`,
    "Access-Control-Allow-Origin": "*"
  });
}

async function bundledMeasurement(date) {
  try {
    const cacheFile = JSON.parse(await readFile(bundledMeasurementCache, "utf8"));
    if (date === "latest") {
      const age = Date.now() - Date.parse(cacheFile.generatedAt || "");
      const latestImage = cacheFile.latest?.latestImage;
      const hasLatestPreview = latestImage?.preview || (latestImage?.sceneDate === cacheFile.latest?.sceneDate && cacheFile.latest?.preview);
      if (hasLatestPreview && Number.isFinite(age) && age >= 0 && age <= 60 * 60 * 1000) {
        return { measurement: cacheFile.latest, expires: Date.parse(cacheFile.generatedAt) + 60 * 60 * 1000 };
      }
    }
    const match = cacheFile.byRequestedDate?.[date];
    if (match) return { measurement: match, expires: Date.now() + 24 * 60 * 60 * 1000 };
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not read bundled lake measurement cache:", error.message);
  }
  return null;
}

async function runMeasurement(date, force = false) {
  if (!force) {
    const cached = measureCache.get(date);
    if (cached && cached.expires > Date.now()) return cached.body;
    const bundled = await bundledMeasurement(date);
    if (bundled) {
      const body = JSON.stringify(bundled.measurement);
      measureCache.set(date, { body, expires: bundled.expires });
      return body;
    }
  }

  let python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
  if (!process.env.PYTHON) {
    const venvPython = process.platform === "win32"
      ? resolve(projectRoot, ".venv", "Scripts", "python.exe")
      : resolve(projectRoot, ".venv", "bin", "python");
    try { await stat(venvPython); python = venvPython; } catch { /* use python3 on PATH */ }
  }
  const script = resolve(projectRoot, "lake_measure.py");
  const { stdout } = await execFileAsync(python, [script, date], {
    cwd: projectRoot,
    timeout: 360000,
    maxBuffer: 8 * 1024 * 1024,
    env: process.env
  });
  const result = JSON.parse(stdout.trim());
  if (result.error) {
    if (["no_scene", "bad_date", "date_out_of_range"].includes(result.error)) return JSON.stringify(result);
    throw new Error(result.message || result.error);
  }
  const body = JSON.stringify(result);
  measureCache.set(date, { body, expires: Date.now() + (date === "latest" ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000) });
  return body;
}

function classifyMeasurementFailure(error) {
  const details = `${error?.message || ""}\n${error?.stderr || ""}`;
  const missingModule = details.match(/No module named ["']([^"']+)["']/);
  if (missingModule) return { error: "analysis_dependencies_missing", module: missingModule[1] };
  if (error?.code === "ENOENT" || /spawn (?:python|python3) ENOENT/i.test(details)) {
    return { error: "python_unavailable" };
  }
  return { error: "analysis_error" };
}

async function lakeMeasure(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed", { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
  }
  const date = url.searchParams.get("date") || "latest";
  if (date !== "latest" && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return send(res, 400, JSON.stringify({ error: "bad_date", message: "أدخل التاريخ بصيغة YYYY-MM-DD." }), { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  }
  const refresh = date === "latest" && url.searchParams.get("refresh") === "1";
  const taskKey = refresh ? "latest:refresh" : date;
  try {
    let task = runningMeasures.get(taskKey);
    if (!task) {
      task = runMeasurement(date, refresh).finally(() => runningMeasures.delete(taskKey));
      runningMeasures.set(taskKey, task);
    }
    const body = await task;
    return send(res, 200, req.method === "HEAD" ? undefined : body, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": refresh ? "no-store" : date === "latest" ? "public, max-age=300" : "public, max-age=3600",
      "Access-Control-Allow-Origin": "*"
    });
  } catch (error) {
    console.error(`Sentinel-2 measurement failed for ${date}:`, error.message);
    const body = JSON.stringify(classifyMeasurementFailure(error));
    return send(res, 502, body, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
  }
}

const server = createServer(async (req, res) => {
  let url, pathname;
  try {
    url = new URL(req.url, "http://localhost");
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, "Bad request", { "Content-Type": "text/plain; charset=utf-8" });
  }

  if (pathname === "/api/lake-measure") return lakeMeasure(req, res, url);
  const endpoint = upstreams.get(pathname);
  if (endpoint) return proxy(req, res, pathname, endpoint);
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(res, 405, "Method not allowed", { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
  }

  let relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  let file = resolve(root, relative);
  if (file !== root && !file.startsWith(root + sep)) {
    return send(res, 403, "Forbidden", { "Content-Type": "text/plain; charset=utf-8" });
  }
  try {
    const info = await stat(file);
    if (info.isDirectory()) file = resolve(file, "index.html");
    const body = req.method === "HEAD" ? undefined : await readFile(file);
    return send(res, 200, body, {
      "Content-Type": mime.get(extname(file).toLowerCase()) || "application/octet-stream",
      "Cache-Control": file.endsWith(".html") ? "no-cache" : "public, max-age=300"
    });
  } catch {
    return send(res, 404, "Not found", { "Content-Type": "text/plain; charset=utf-8" });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Syria grain dashboard listening on 0.0.0.0:${port}`);
});
