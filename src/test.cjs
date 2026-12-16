// ============================================================================
// test.cjs —— 判題單測（直接讀產物 itbasic-quiz.html 裡的 QUIZ_DATA，順帶驗證內嵌成功）
// 用法：node test.cjs
// ============================================================================
const fs = require("node:fs");
const path = require("node:path");
const J = require("./judge.cjs");

const PUB = process.env.QUIZ_OUT_DIR ? path.resolve(process.env.QUIZ_OUT_DIR) : path.join(__dirname, "..", "public");
const ARTIFACTS = ["index.html", "itbasic-quiz.html"].map((f) => path.join(PUB, f));
if (PUB === path.join(__dirname, "..", "public")) ["index.html", "itbasic-quiz.html"].forEach((f) => ARTIFACTS.push(path.join(__dirname, "..", "docs", f)));
// Pages(docs) 與自架(public) 必須是同一份位元組，否則兩邊行為會悄悄分岔
const base = fs.readFileSync(ARTIFACTS[0], "utf8");
ARTIFACTS.slice(1).forEach((f) => {
  if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== base) {
    console.log("❌ " + path.basename(path.dirname(f)) + "/" + path.basename(f) + " 與 index.html 不一致，請重跑 build"); process.exit(1);
  }
});
const html = base;
const head = "window.QUIZ_DATA = ";
const p0 = html.indexOf(head);
if (p0 < 0) { console.log("❌ 產物找不到 QUIZ_DATA"); process.exit(1); }
const p1 = html.indexOf(";</script>", p0);
const data = JSON.parse(html.slice(p0 + head.length, p1).replace(/<\\\/script/g, "</script"));

const fails = [];
function ok(cond, msg) { if (!cond) fails.push(msg); return cond; }
function letter(i) { return "ABCD"[i]; }

// ---------- A. 資料完整性 ----------
ok(data.length === 100, "題數 " + data.length);
ok(data.filter((q) => q.type === "mcq").length === 80, "選擇題數不符");
ok(data.filter((q) => q.type === "blank").length === 20, "填空題數不符");

// ---------- B. 選擇題：洗牌後的答案索引必須對應回同一個選項文字 ----------
let mcqChecked = 0;
data.filter((q) => q.type === "mcq").forEach((q) => {
  for (let round = 0; round < 40; round++) {
    const map = q.options.map((_, i) => i);
    for (let i = map.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [map[i], map[j]] = [map[j], map[i]];
    }
    const disp = J.correctDisplayIndex(map, q.answerIndex);
    if (!ok(disp >= 0 && map[disp] === q.answerIndex, `${q.id} 洗牌後正解索引錯誤`)) break;
    if (!ok(q.options[map[disp]] === q.answerText, `${q.id} 洗牌後正解文字不对應`)) break;
    if (!ok(J.mcqCorrect(map, q.answerIndex, disp) === true, `${q.id} 選到正解却判定錯誤`)) break;
    for (let d = 0; d < map.length; d++) {
      if (d === disp) continue;
      if (!ok(J.mcqCorrect(map, q.answerIndex, d) === false, `${q.id} 選到 ${letter(d)} 卻判定正確`)) break;
    }
    // 選項文字對應：錯項的點評必須存在
    map.forEach((origIdx, di) => {
      if (origIdx === q.answerIndex) {
        ok(q.optionNotes[origIdx] === "", `${q.id} 正解位置不該有點評`);
      } else {
        ok(!!q.optionNotes[origIdx], `${q.id} 選項 ${letter(di)}(${q.options[origIdx]}) 缺少點評`);
      }
    });
    mcqChecked++;
  }
});

// ---------- C. 填空題：四種輸入（完全正確／大小寫空白差異／別名／明確錯誤） ----------
const WRONG_INPUTS = ["印表機", "隨機存取記憶體不在", "1024", "甲乙丙丁"];
let blankChecked = 0;
data.filter((q) => q.type === "blank").forEach((q) => {
  const std = q.answers[0];
  ok(std === q.answerText, `${q.id} answers[0] 应為源檔正解`);

  // 1) 完全正確
  ok(J.gradeBlank(q, std).ok, `${q.id} 标准答案被判錯：${std}`);
  // 2) 大小寫／前後空白差異
  const variant = "  " + String(std).toUpperCase().replace(/([0-9])/g, (d) =>
    String.fromCharCode(0xFF10 + Number(d))) + "  ";
  ok(J.gradeBlank(q, variant).ok, `${q.id} 全形／大小寫變體被判錯：${variant}`);
  const lower = " " + String(std).toLowerCase() + "　";
  ok(J.gradeBlank(q, lower).ok, `${q.id} 小寫變體被判錯：${lower}`);
  // 3) 別名
  for (let i = 1; i < q.answers.length; i++) {
    ok(J.gradeBlank(q, q.answers[i]).ok, `${q.id} 別名被判錯：${q.answers[i]}`);
  }
  // 4) 明確錯誤（含空輸入）
  ok(J.gradeBlank(q, "").empty === true, `${q.id} 空輸入未視為未作答`);
  WRONG_INPUTS.forEach((w) => {
    if (J.norm(w) === J.norm(std)) return;
    const r = J.gradeBlank(q, w);
    ok(!r.ok, `${q.id} 錯誤輸入「${w}」被誤判為正確`);
  });
  // 5) 数字題的嚴格性：多位數不得命中
  if (/^[0-9]+$/.test(J.norm(std))) {
    ok(!J.gradeBlank(q, std + std).ok, `${q.id} 數字串 ${std}${std} 不应被判對`);
    ok(!J.gradeBlank(q, "1" + std).ok, `${q.id} 數字串 1${std} 不应被判對`);
  }
  blankChecked++;
});

// ---------- C2. 近似輸入仍應接受（near 規則回歸保護：常見冗字寫法） ----------
[["B37", "GPU 晶片"], ["B35", "M.2 插槽"], ["B34", "RAM 記憶體"], ["B41", "USB 傳輸"],
["B36", "DC 電"], ["B46", "OS 系統"], ["B41", "usb3"], ["B44", "兩個"], ["B43", "4個"],
["B42", "0、1、1、0"], ["B47", "快取記憶體"], ["B38", "內建顯示晶片"]]
  .forEach(function (pair) {
    var q = data.find(function (x) { return x.id === pair[0]; });
    ok(J.gradeBlank(q, pair[1]).ok, pair[0] + " 常見近似輸入「" + pair[1] + "」未被判對");
  });

// ---------- C3. 收緊後必須拒絕（翻譯詞／上下位概念／連寫英文） ----------
[["B34", "隨機存取記憶體"], ["B34", "DRAM"], ["B34", "記憶體"], ["B34", "RAMdisk"],
["B35", "NGFF"], ["B37", "Graphics Processing Unit"], ["B38", "顯示晶片"], ["B38", "iGPU"],
["B33", "thermal paste"], ["B45", "firmware"], ["B41", "通用序列匯流排"], ["B48", "printer"],
["B40", "keyboard"], ["B39", "mouse"], ["B50", "multitasking"], ["B49", "open source"],
["B47", "cache"], ["B31", "notch"], ["B32", "fins"], ["B46", "BIOS"], ["B46", "iOS"],
["B44", "三個"]]
  .forEach(function (pair) {
    var q = data.find(function (x) { return x.id === pair[0]; });
    ok(!J.gradeBlank(q, pair[1]).ok, pair[0] + " 已收緊的寬鬆輸入「" + pair[1] + "」仍被判對");
  });

// ---------- D. 每题解釋必須就緒 ----------
data.forEach((q) => {
  ok(!!q.explain && q.explain.length >= 20, `${q.id} explain 太短`);
  ok(!!q.topic, `${q.id} 缺少 topic`);
  ok(q.options.length === q.optionNotes.length, `${q.id} 點評長度與選項不一致`);
});

console.log(`選擇題洗牌單測：${data.filter((q) => q.type === "mcq").length} 題 × 40 輪 = ${mcqChecked} 次比對`);
console.log(`填空判題單測：${blankChecked} 題 ×（標準／全形變體／小寫／別名／4 種錯誤輸入／數字嚴格性）＋近似接受 12 例＋收緊拒絕 22 例`);
if (fails.length) {
  console.log("❌ 失敗 " + fails.length + " 項：");
  fails.slice(0, 25).forEach((f) => console.log("  - " + f));
  process.exit(1);
}
console.log("✅ 全部單測通過");
