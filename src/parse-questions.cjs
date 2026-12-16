// 解析兩份 export_mc question.txt → quiz-data.json（唯一題目來源，原檔唯讀不動）
const fs = require("node:fs");
const path = require("node:path");

// 源檔位置：打包版用同包的 data/，原地開發時退回原本的下載目錄；也可用 BANK_A／BANK_B 覆寫
function pickBank(rel, orig, envName) {
  if (process.env[envName]) return process.env[envName];
  const p = path.join(__dirname, rel);
  return fs.existsSync(p) ? p : orig;
}
const SOURCES = [
  { src: "A", file: pickBank("../data/bankA-question.txt", "C:/Users/hegho/Downloads/export_mc_261214_50/question.txt", "BANK_A") },
  { src: "B", file: pickBank("../data/bankB-question.txt", "C:/Users/hegho/Downloads/export_mc_261214_50 (1)/question.txt", "BANK_B") },
];

function parseFile(src, file) {
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const blocks = text.split("###").filter((b) => b.trim());
  return blocks.map((block, i) => {
    const category = (block.match(/^\[CATEGORY\]=(.*)$/m) || [])[1].trim();
    const difficulty = Number((block.match(/^\[DIFFICULTY\]=(.*)$/m) || [])[1]);
    const parts = block.split("[[]]");
    const stem = parts[0]
      .split("\n")
      .filter((l) => l.trim() && !l.trim().startsWith("["))
      .join(" ")
      .trim();
    const rawOptions = parts.slice(1, -1).map((s) => s.trim()).filter((s) => s !== "");
    const isBlank = /＿/.test(stem);
    const options = rawOptions.map((o) => o.replace(/^\*\*/, "").trim());
    const answerIndex = rawOptions.findIndex((o) => o.startsWith("**"));
    return {
      src,
      id: `${src}${i + 1}`,
      no: i + 1,
      category,
      difficulty,
      type: isBlank ? "blank" : "mcq",
      stem,
      options,
      answerIndex,
      answerText: answerIndex >= 0 ? options[answerIndex] : null,
    };
  });
}

const questions = SOURCES.flatMap((s) => parseFile(s.src, s.file));

// ---- 結構檢查 ----
const errors = [];
if (questions.length !== 100) errors.push(`題數应为 100，實得 ${questions.length}`);
const bySrc = questions.reduce((a, q) => ((a[q.src] = (a[q.src] || 0) + 1), a), {});
if (bySrc.A !== 50 || bySrc.B !== 50) errors.push(`來源分組異常 ${JSON.stringify(bySrc)}`);
questions.forEach((q) => {
  if (q.answerIndex < 0) errors.push(`${q.id} 缺少 ** 正解`);
  if (q.type === "mcq" && q.options.length !== 4)
    errors.push(`${q.id} 選項數 ${q.options.length}（應為 4）`);
  if (q.type === "blank" && q.options.length !== 1)
    errors.push(`${q.id} 填空題應只有 1 個答案格，實得 ${q.options.length}`);
  if (!q.stem) errors.push(`${q.id} 題幹為空`);
});
const dupes = questions
  .map((q) => q.stem.replace(/\s+/g, ""))
  .filter((s, i, arr) => arr.indexOf(s) !== i);
if (dupes.length) errors.push(`重複題幹：${dupes.join(" / ")}`);

fs.writeFileSync(path.join(__dirname, "quiz-data.json"), JSON.stringify(questions, null, 1));

const summary = {
  total: questions.length,
  bySource: bySrc,
  byType: questions.reduce((a, q) => ((a[q.type] = (a[q.type] || 0) + 1), a), {}),
  byCategory: questions.reduce((a, q) => ((a[q.category] = (a[q.category] || 0) + 1), a), {}),
  answerLetterDistribution: questions
    .filter((q) => q.type === "mcq")
    .reduce((a, q) => ((a["ABCD"[q.answerIndex]] = (a["ABCD"[q.answerIndex]] || 0) + 1), a), {}),
};
console.log(JSON.stringify(summary, null, 1));
console.log(errors.length ? "❌ " + errors.join("\n❌ ") : "✅ 結構檢查通過");
if (errors.length) process.exitCode = 1;
