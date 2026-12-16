/* ============================================================================
   itbasic-quiz 專用靜態伺服器（零相依，Node 18+）
   用法：  node server.cjs                 → 0.0.0.0:80
           node server.cjs 8080            → 0.0.0.0:8080
           HOST=127.0.0.1 PORT=8080 node server.cjs
           node server.cjs --host 0.0.0.0 --port 80 --root ./public
   route：  /  與 /itbasic-quiz.html → 答題頁；其餘為 public/ 下的靜態檔
   ============================================================================ */
const fs = require("node:fs");
const path = require("node:path");
const { createServer } = require("node:http");

function arg(name, dflt) {
  const i = process.argv.indexOf("--" + name);
  if (i > 0 && process.argv[i + 1]) return process.argv[i + 1];
  return dflt;
}
const positional = process.argv.slice(2).filter(a => !a.startsWith("--") && !/^\d+$/.test(a));
const PORT = Number(arg("port", process.env.PORT || (process.argv[2] && /^\d+$/.test(process.argv[2]) ? process.argv[2] : 80)));
const HOST = arg("host", process.env.HOST || "0.0.0.0");
const ROOT = path.resolve(arg("root", process.env.QUIZ_ROOT || path.join(__dirname, "public")));
const QUIZ = path.join(ROOT, "itbasic-quiz.html");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

function send(res, status, body, type, req) {
  res.writeHead(status, {
    "Content-Type": type || "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

const server = createServer({ requestTimeout: 30_000 }, (req, res) => {
  const pathname = decodeURIComponent((req.url || "/").split("?")[0]);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return send(res, 405, "Method not allowed\n", "text/plain; charset=utf-8", req);
  }
  if (pathname === "/healthz") return send(res, 200, "ok\n", "text/plain; charset=utf-8", req);

  let file;
  if (pathname === "/" || pathname === "/index.html" || pathname === "/itbasic-quiz.html") {
    file = QUIZ;
  } else {
    file = path.resolve(path.join(ROOT, pathname));
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return send(res, 403, "Forbidden\n", "text/plain; charset=utf-8", req);
  }
  let body;
  try { body = fs.readFileSync(file); }
  catch (e) { return send(res, 404, "Not found\n", "text/plain; charset=utf-8", req); }
  send(res, 200, body, TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", req);
});

server.on("error", (e) => {
  console.error("啟動失敗：" + e.message);
  if (e.code === "EACCES") console.error("（unix 系統上 1024 以下埠需要 root，或改用 PORT=8080 並用反向代理轉發）");
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`ITBasic 答題測試 → http://${HOST}:${PORT}/   （檔案來源 ${QUIZ}，${fs.existsSync(QUIZ) ? fs.statSync(QUIZ).size + " bytes" : "找不到，請先確認 public/"}）`);
});
