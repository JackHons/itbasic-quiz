// ============================================================================
// build.cjs —— 合併 quiz-data.json + content.cjs → 驗證 → 內嵌成單一 itbasic-quiz.html
// 用法：node build.cjs
// ============================================================================
const fs = require("node:fs");
const path = require("node:path");
const raw = require("./quiz-data.json");
const C = require("./content.cjs");

// 源檔位置：打包版用同包的 data/，原地開發時退回原本的下載目錄；也可用 BANK_A／BANK_B 覆寫
function pickBank(rel, orig, envName) {
  if (process.env[envName]) return process.env[envName];
  const p = path.join(__dirname, rel);
  return fs.existsSync(p) ? p : orig;
}
const SRC_FILES = {
  A: pickBank("../data/bankA-question.txt", "C:/Users/hegho/Downloads/export_mc_261214_50/question.txt", "BANK_A"),
  B: pickBank("../data/bankB-question.txt", "C:/Users/hegho/Downloads/export_mc_261214_50 (1)/question.txt", "BANK_B"),
};
const SRC_NAME = { A: "日常辦公與基礎詞彙", B: "電腦硬件與作業系統" };
const err = [];
const warn = [];

// ---------- 1) 直接重讀源檔，核對 ** 正解位置 100% 一致 ----------
function readRaw(src) {
  const text = fs.readFileSync(SRC_FILES[src], "utf8").replace(/\r\n/g, "\n");
  return text.split("###").filter((b) => b.trim()).map((block) => {
    const parts = block.split("[[]]");
    const items = parts.slice(1, -1).map((s) => s.trim()).filter((s) => s !== "");
    const answerIndex = items.findIndex((o) => o.startsWith("**"));
    return { answerIndex, rawOptions: items };
  });
}
const rawBySrc = { A: readRaw("A"), B: readRaw("B") };
raw.forEach((q) => {
  const r = rawBySrc[q.src][q.no - 1];
  if (!r) return err.push(`${q.id} 找不到源檔對應區塊`);
  if (r.answerIndex !== q.answerIndex) err.push(`${q.id} 正解位置與源檔不符（源 ${r.answerIndex}／資料 ${q.answerIndex}）`);
  const clean = r.rawOptions.map((o) => o.replace(/^\*\*/, "").trim());
  if (JSON.stringify(clean) !== JSON.stringify(q.options)) err.push(`${q.id} 選項文字與源檔不符`);
});

// ---------- 2) 合併內容並驗證 ----------
const data = raw.map((q) => {
  const c = C[q.id];
  if (!c) { err.push(`${q.id} 缺少 content 條目`); return null; }
  if (!c.topic) err.push(`${q.id} 缺少 topic`);
  if (!c.explain || [...c.explain].length < 20) err.push(`${q.id} explain 過短`);

  // optionNotes：與 options 同長的陣列，正解位置留空字串
  const optionNotes = q.options.map((o, i) => {
    if (i === q.answerIndex) return "";
    const t = (c.notes || {})[o];
    if (!t) err.push(`${q.id} 選項 ${"ABCD"[i]}「${o}」缺少點評`);
    return t || "";
  });
  if (q.type === "mcq" && Object.keys(c.notes || {}).length !== 3) {
    err.push(`${q.id} 點評數 ${Object.keys(c.notes || {}).length}（應為 3）`);
  }

  let answers = null;
  if (q.type === "blank") {
    answers = c.aliases && c.aliases.length ? c.aliases.slice() : null;
    if (!answers) err.push(`${q.id} 填空題缺少 aliases`);
    else if (answers[0] !== q.answerText) err.push(`${q.id} aliases 第一項應為標準答案 ${q.answerText}`);
    if (q.options.length !== 1) err.push(`${q.id} 填空題源檔答案格不是 1 個`);
    if (!/＿/.test(q.stem)) err.push(`${q.id} 題幹缺少 ＿＿＿`);
  } else {
    if (!/^[A-D]$/.test("ABCD"[q.answerIndex])) err.push(`${q.id} 正解索引超出範圍`);
    if (q.options.length !== 4) err.push(`${q.id} 選擇題選項數 ${q.options.length}`);
    if (q.options[q.answerIndex] !== q.answerText) err.push(`${q.id} answerText 與選項不一致`);
  }
  return {
    id: q.id, no: q.no, src: q.src, category: q.category, type: q.type,
    stem: q.stem, options: q.options, answerIndex: q.answerIndex, answerText: q.answerText,
    topic: c.topic, explain: c.explain, optionNotes, answers, note: c.note || "",
  };
}).filter(Boolean);

// ---------- 3) 高階断言 ----------
if (data.length !== 100) err.push(`題數應為 100，實得 ${data.length}`);
["A", "B"].forEach((s) => {
  const n = data.filter((q) => q.src === s).length;
  if (n !== 50) err.push(`來源 ${s} 應 50 題，實得 ${n}`);
});
if (data.filter((q) => q.type === "mcq").length !== 80) err.push("選擇題應 80 題");
if (data.filter((q) => q.type === "blank").length !== 20) err.push("填空題應 20 題");
const stems = data.map((q) => q.stem.replace(/\s+/g, ""));
if (new Set(stems).size !== stems.length) err.push("題幹有重複");
data.forEach((q) => {
  if (q.type === "mcq" && q.options.some((o) => !o.trim())) err.push(`${q.id} 有空白選項`);
  const seen = new Set(q.options.map((o) => normish(o)));
  if (seen.size !== q.options.length) warn.push(`${q.id} 選項文字重複`);
});
function normish(s) { return String(s).trim().toLowerCase(); }

// 與課件同文者的術語交叉檢查（不得出現舊詞，除非在 note 中說明）
["轉化", "工具列"].forEach((term) => {
  data.forEach((q) => {
    const inStem = q.stem.includes(term);
    if (inStem && !q.note) warn.push(`${q.id} 題幹含課件舊詞「${term}」但未加老師備註`);
  });
});

if (err.length) {
  console.log("❌ 建置中止，發現 " + err.length + " 個問題：");
  err.slice(0, 40).forEach((e) => console.log("  - " + e));
  process.exit(1);
}

// ---------- 4) 產出單一 HTML ----------
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const inline = (s) => s.replace(/<\/script/gi, "<\\/script");   // 避免提前閉合 script 標籤
let html = read("template.html")
  .replace("/*__CSS__*/", read("app.css"))
  .replace("/*__JUDGE__*/", inline(read("judge.cjs")))
  .replace("/*__APP__*/", inline(read("app.js")))
  .replace("/*__DATA__*/", inline(JSON.stringify(data)));

const outDir = process.env.QUIZ_OUT_DIR ? path.resolve(process.env.QUIZ_OUT_DIR) : path.join(__dirname, "..", "public");
const pagesDir = path.join(__dirname, "..", "docs");
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(pagesDir, { recursive: true });
// 同一份內容四個檔名（Pages 只服務 /docs，故兩個檔名都要放）：docs/index.html 給 GitHub Pages（分支來源只接受 / 或 /docs），
// public/ 兩個檔名保留自架與 ZIP 交付時的既有連結，test.cjs 會驗證三者完全相同避免漂移
const outputs = [path.join(outDir, "index.html"), path.join(outDir, "itbasic-quiz.html"), path.join(pagesDir, "index.html"), path.join(pagesDir, "itbasic-quiz.html")];
const out = outputs[0];
outputs.forEach((f) => fs.writeFileSync(f, html));
fs.writeFileSync(path.join(pagesDir, ".nojekyll"), "");

// ---------- 5) 統計 ----------
const kb = (fs.statSync(out).size / 1024).toFixed(1);
const dist = {};
data.filter((q) => q.type === "mcq").forEach((q) => {
  dist["ABCD"[q.answerIndex]] = (dist["ABCD"[q.answerIndex]] || 0) + 1;
});
console.log("✅ itbasic-quiz.html 已產出：" + kb + " KB（" + data.length + " 題）");
console.log("   源檔正解位置分佈（洗牌前）:", JSON.stringify(dist));
console.log("   考點:", Object.keys(data.reduce((a, q) => ((a[q.topic] = 1), a), {})).join("、"));
console.log("   教師備註題:", data.filter((q) => q.note).map((q) => q.id).join(","));
if (warn.length) console.log("⚠️  " + warn.join("\n⚠️  "));
