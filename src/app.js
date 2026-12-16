/* ============================================================================
   ITBasic 答題測試 —— 單頁 App（無外部相依、無 fetch、無 CDN）
   資料由 build.cjs 注入 window.QUIZ_DATA（源自 quiz-data.json + content.cjs）
   ============================================================================ */
(function () {
  "use strict";

  var DATA = window.QUIZ_DATA || [];
  var BY_ID = {};
  DATA.forEach(function (q) { BY_ID[q.id] = q; });
  var SRC_NAME = { A: "日常辦公與基礎詞彙", B: "電腦硬件與作業系統" };
  var TOPICS = [];
  DATA.forEach(function (q) { if (TOPICS.indexOf(q.topic) < 0) TOPICS.push(q.topic); });

  var K = {
    ses: "itbasic.quiz.session.v1",
    his: "itbasic.quiz.history.v1",
    wrong: "itbasic.quiz.wrong.v1",
    who: "itbasic.quiz.who.v1"
  };

  var app = document.getElementById("app");
  var live = document.getElementById("live");
  var screen = "start";      // start | quiz | result | bank | history
  var S = null;              // 目前 session
  var D = draftDefault();    // 開始畫面表單
  var who = load(K.who, { name: "", sid: "" });
  var revFilter = "all";     // all | wrong | marks
  var timerId = null;
  var bankQuery = "";

  // ------------------------------------------------------------ 工具
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }
  function drop(key) { try { localStorage.removeItem(key); } catch (e) { } }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function letter(i) { return String.fromCharCode(65 + i); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ":" : "") + pad(m) + ":" + pad(s);
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function say(msg) { if (live) live.textContent = msg; }

  // ------------------------------------------------------------ 判題（共用 judge.cjs）
  var J = window.QUIZ_JUDGE;
  function norm(s) { return J.norm(s); }
  function gradeBlank(q, raw) { return J.gradeBlank(q, raw); }

  // ------------------------------------------------------------ 計分
  function picked(id) { return S && S.answers[id] ? S.answers[id] : null; }
  function isCorrect(id) {
    var q = BY_ID[id], a = picked(id);
    if (!a) return null;
    if (q.type === "mcq") {
      if (a.picked == null) return null;
      return J.mcqCorrect(S.maps[id], q.answerIndex, a.picked);
    }
    if (!String(a.text || "").trim()) return null;
    return gradeBlank(q, a.text).ok;
  }
  function answeredCount() {
    var n = 0;
    S.order.forEach(function (id) { if (isCorrect(id) !== null) n++; });
    return n;
  }
  function tally() {
    var r = { ok: 0, no: 0, none: 0, mark: 0, byTopic: {} };
    S.order.forEach(function (id) {
      var q = BY_ID[id], c = isCorrect(id);
      if (!r.byTopic[q.topic]) r.byTopic[q.topic] = { total: 0, ok: 0, no: 0, none: 0 };
      r.byTopic[q.topic].total++;
      if (S.marks[id]) r.mark++;
      if (c === true) { r.ok++; r.byTopic[q.topic].ok++; }
      else if (c === false) { r.no++; r.byTopic[q.topic].no++; }
      else { r.none++; r.byTopic[q.topic].none++; }
    });
    r.score = S.order.length ? Math.round((r.ok / S.order.length) * 1000) / 10 : 0;
    return r;
  }

  // ------------------------------------------------------------ 錯題本
  function wrongBook() { return load(K.wrong, {}); }
  function bumpWrong(id, right) {
    var w = wrongBook();
    if (right) { if (w[id]) { w[id].right = (w[id].right || 0) + 1; } }
    else { w[id] = { n: (w[id] ? w[id].n : 0) + 1, right: w[id] ? w[id].right : 0, ts: Date.now() }; }
    save(K.wrong, w);
  }
  function wrongIds() {
    var w = wrongBook();
    return Object.keys(w).filter(function (id) { return BY_ID[id] && !w[id].right; })
      .sort(function (a, b) { return (w[b].n || 1) - (w[a].n || 1); });
  }

  // ------------------------------------------------------------ 建立 session
  function draftDefault() {
    return {
      src: "all", type: "all", topics: [], count: 0,
      mode: "practice", shuffleQ: true, shuffleO: true, timed: false
    };
  }
  function poolOf(d) {
    return DATA.filter(function (q) {
      if (d.src !== "all" && q.src !== d.src) return false;
      if (d.type !== "all" && q.type !== d.type) return false;
      if (d.topics.length && d.topics.indexOf(q.topic) < 0) return false;
      return true;
    }).map(function (q) { return q.id; });
  }
  function cfgLabel(cfg, n) {
    var s = cfg.mode === "practice" ? "練習模式" : "考試模式";
    s += "・" + n + " 題";
    if (cfg.src !== "all") s += "・" + SRC_NAME[cfg.src];
    if (cfg.type !== "all") s += "・" + (cfg.type === "mcq" ? "選擇題" : "填空題");
    if (cfg.topics.length === 1) s += "・" + cfg.topics[0];
    else if (cfg.topics.length > 1) s += "・" + cfg.topics.length + " 個考點";
    return s;
  }
  function newSession(cfg, ids) {
    var pool = ids.slice();
    if (cfg.shuffleQ) pool = shuffle(pool);
    if (cfg.count && cfg.count < pool.length) pool = pool.slice(0, cfg.count);
    var maps = {};
    pool.forEach(function (id) {
      var q = BY_ID[id], idx = [];
      for (var i = 0; i < q.options.length; i++) idx.push(i);
      if (cfg.shuffleO && q.type === "mcq" && idx.length > 2) idx = shuffle(idx);
      maps[id] = idx;
    });
    var limit = (cfg.mode === "exam" && cfg.timed) ? Math.max(300, pool.length * 45) : 0;
    return {
      cfg: cfg, order: pool, maps: maps, answers: {}, marks: {},
      i: 0, startedAt: Date.now(), deadline: limit ? Date.now() + limit * 1000 : 0,
      limitSec: limit, done: false, label: cfgLabel(cfg, pool.length),
      submitted: null
    };
  }
  function saveSession() {
    if (!S) { drop(K.ses); return; }
    var slim = {
      cfg: S.cfg, order: S.order, maps: S.maps, answers: S.answers, marks: S.marks,
      i: S.i, startedAt: S.startedAt, deadline: S.deadline, limitSec: S.limitSec,
      done: S.done, label: S.label, submitted: S.submitted
    };
    save(K.ses, slim);
  }
  function restoreSession() {
    var raw = load(K.ses, null);
    if (!raw || !raw.order || !raw.order.length) return null;
    for (var i = raw.order.length - 1; i >= 0; i--) if (!BY_ID[raw.order[i]]) raw.order.splice(i, 1);
    if (!raw.order.length) return null;
    raw.answers = raw.answers || {}; raw.marks = raw.marks || {}; raw.maps = raw.maps || {};
    if (!raw.i) raw.i = 0;
    return raw;
  }
  function startTimerIfNeeded() {
    if (timerId) { clearInterval(timerId); timerId = null; }
    if (S && !S.done && S.deadline) {
      timerId = setInterval(function () {
        if (!S || S.done || !S.deadline) return;
        if (Date.now() >= S.deadline) {
          S.deadline = 0;
          say("時間到，已自動交卷");
          finishExam(true);
        } else {
          var t = $("timer");
          if (t) {
            var left = Math.round((S.deadline - Date.now()) / 1000);
            t.textContent = "剩 " + fmtClock(left);
            if (left <= 60) t.classList.add("low");
          }
        }
      }, 1000);
    }
  }

  // ------------------------------------------------------------ 開始畫面
  function renderStart() {
    var pool = poolOf(D);
    var n = D.count ? Math.min(D.count, pool.length) : pool.length;
    var resume = load(K.ses, null);
    var canResume = resume && resume.order && resume.order.length && !resume.done;
    var wb = wrongIds();

    var h = "";
    h += topbarHTML("ITBasic 答題測試");
    if (canResume) {
      h += '<div class="card tight" style="border-color:var(--amber2);background:#fff9ec">'
        + '<b>有一組尚未完成的作答：</b>' + esc(resume.label || "")
        + '（第 ' + (Math.min(resume.i + 1, resume.order.length)) + '/' + resume.order.length + ' 題）'
        + '<div class="btnrow" style="margin-top:9px">'
        + '<button class="btn primary" data-act="resume">繼續作答</button>'
        + '<button class="btn ghost" data-act="drop-session">放棄這組</button></div></div>';
    }
    h += '<div class="card hero"><h1>ITBasic 100 題答題測試</h1>'
      + '<p class="sub">兩份題庫共 ' + DATA.length + ' 題（' + SRC_NAME.A + ' '
      + DATA.filter(function (q) { return q.src === "A"; }).length + ' 題、'
      + SRC_NAME.B + ' ' + DATA.filter(function (q) { return q.src === "B"; }).length +
      ' 題，含 ' + DATA.filter(function (q) { return q.type === "blank"; }).length + ' 題填空）。每題都有正解原因與四個選項逐項點評。</p>'
      + '<p class="sub">成績只存在這一台電腦的瀏覽器裡，換機即丟；離開前記得匯出 CSV。</p></div>';

    h += '<div class="card">';
    h += chipGroup("題目來源", [
      { v: "all", t: "全部", n: DATA.length },
      { v: "A", t: SRC_NAME.A, n: DATA.filter(function (q) { return q.src === "A"; }).length },
      { v: "B", t: SRC_NAME.B, n: DATA.filter(function (q) { return q.src === "B"; }).length }
    ], D.src, "f-src");

    h += chipGroup("題型", [
      { v: "all", t: "全部", n: DATA.length },
      { v: "mcq", t: "選擇題", n: DATA.filter(function (q) { return q.type === "mcq"; }).length },
      { v: "blank", t: "填空題", n: DATA.filter(function (q) { return q.type === "blank"; }).length }
    ], D.type, "f-type");

    h += '<div class="group"><div class="label">考點（可多選，不選＝全部）</div><div class="chips">';
    TOPICS.forEach(function (tp) {
      var on = D.topics.indexOf(tp) >= 0;
      h += '<button class="chip amber" data-act="f-topic" data-v="' + esc(tp) + '" aria-pressed="' + on + '">'
        + esc(tp) + '<span class="n">' + DATA.filter(function (q) { return q.topic === tp; }).length + '</span></button>';
    });
    h += '</div></div>';

    var counts = [10, 20, 30, 50, 0];
    h += '<div class="group"><div class="label">題數</div><div class="chips">';
    counts.forEach(function (c) {
      h += '<button class="chip" data-act="f-count" data-v="' + c + '" aria-pressed="' + (D.count === c) + '">'
        + (c ? c + " 題" : "全部（" + pool.length + " 題）") + '</button>';
    });
    h += '</div></div>';

    h += chipGroup("作答模式", [
      { v: "practice", t: "練習模式（選完立即看解釋）" },
      { v: "exam", t: "考試模式（作答中不給對錯，交卷才算分）" }
    ], D.mode, "f-mode");

    h += '<div class="group"><div class="label">選項</div>';
    h += switchRow("shuffleQ", "隨機題目順序", D.shuffleQ);
    h += switchRow("shuffleO", "隨機選項順序（修掉源檔正解過度集中在 B 的問題）", D.shuffleO);
    if (D.mode === "exam") h += switchRow("timed", "倒數計時（約每題 45 秒）", D.timed);
    h += '</div>';

    h += '<div class="btnrow" style="margin-top:6px">'
      + '<button class="btn primary" data-act="start">開始作答（' + n + ' 題）</button>'
      + (wb.length ? '<button class="btn" data-act="redo-wrong">重練錯題（' + wb.length + ' 題）</button>' : "")
      + '<button class="btn ghost" data-act="bank">題庫一覽</button>'
      + '<button class="btn ghost" data-act="history">歷次成績</button>'
      + '<button class="btn ghost" data-act="shortcuts">鍵盤快速鍵</button>'
      + '</div>';
    h += '<p class="hint" style="margin-top:10px">目前篩選結果：' + pool.length + ' 題可選，將抽出 ' + n + ' 題。'
      + (pool.length === 0 ? "（此組合沒有題目，請調整篩選）" : "") + '</p>';
    h += '</div>';

    h += '<div class="card"><h2>本機記錄</h2>';
    var his = load(K.his, []);
    h += '<div class="kv"><span>歷次作答 <b>' + his.length + '</b> 筆</span>'
      + '<span>錯題本 <b>' + wb.length + '</b> 題</span></div>';
    h += '<div class="field" style="margin-top:10px"><label for="who-name">姓名／學號（選填，只存在本機、會寫入 CSV）</label>'
      + '<div class="cols2"><input id="who-name" data-inp="who-name" type="text" placeholder="姓名" value="' + esc(who.name || "") + '">'
      + '<input id="who-sid" data-inp="who-sid" type="text" placeholder="學號" value="' + esc(who.sid || "") + '"></div></div>';
    h += '<div class="btnrow" style="margin-top:12px">'
      + '<button class="btn danger" data-act="clear-data">清除本機記錄（成績／錯題／續答）</button></div>';
    h += '</div>';
    h += '<footer>题目來源：export_mc_261214_50 兩份 question.txt・共 ' + DATA.length + ' 題・離線可作答</footer>';
    return h;
  }
  function chipGroup(label, items, value, act) {
    var h = '<div class="group"><div class="label">' + esc(label) + '</div><div class="chips">';
    items.forEach(function (it) {
      h += '<button class="chip" data-act="' + act + '" data-v="' + esc(it.v) + '" aria-pressed="' + (value === it.v) + '">'
        + esc(it.t) + (it.n != null ? '<span class="n">' + it.n + '</span>' : "") + '</button>';
    });
    return h + '</div></div>';
  }
  function switchRow(key, txt, on) {
    return '<label class="switch"><input type="checkbox" data-act="f-tg" data-v="' + key + '"'
      + (on ? " checked" : "") + '><span>' + esc(txt) + '</span></label>';
  }
  function topbarHTML(title, right) {
    return '<div class="topbar"><div class="brand"><span class="dot"></span>' + esc(title) + '</div>'
      + '<div class="spacer"></div>' + (right || "") + '</div>';
  }

  // ------------------------------------------------------------ 作答畫面
  function renderQuiz() {
    var id = S.order[S.i], q = BY_ID[id], a = picked(id);
    var practice = S.cfg.mode === "practice";
    var revealed = practice && !!a;
    var correct = isCorrect(id);
    var rightIdx = q.answerIndex;

    var h = "";
    var right = '<span class="pill">' + (S.cfg.mode === "practice" ? "練習" : "考試") + '</span>';
    right += '<span class="pill">' + (S.i + 1) + ' / ' + S.order.length + '</span>';
    if (S.deadline) right += '<span class="pill timer" id="timer">剩 ' + fmtClock((S.deadline - Date.now()) / 1000) + '</span>';
    else right += '<span class="pill timer" id="timer" title="沒有開倒數，這裡顯示已用時間">已用 ' + fmtClock((Date.now() - S.startedAt) / 1000) + '</span>';
    h += topbarHTML("ITBasic 答題測試", right);
    h += '<div class="bar"><i style="width:' + Math.round((answeredCount() / S.order.length) * 100) + '%"></i></div>';

    h += '<div class="card">';
    h += '<div class="meta"><span class="tag src">' + esc(SRC_NAME[q.src]) + " #" + q.no + '</span>'
      + '<span class="tag">' + esc(q.topic) + '</span>'
      + '<span class="tag ans">' + (q.type === "mcq" ? "四選一" : "填充題") + '</span>'
      + (S.marks[id] ? '<span class="tag" style="background:#fff7e3;border-color:#eddcb4;color:#8a6100">已標記不確定</span>' : "")
      + '</div>';
    h += '<div class="stem" id="stem">' + esc(q.stem) + '</div>';

    if (q.type === "mcq") {
      h += '<div class="opts" role="group" aria-label="選項">';
      S.maps[id].forEach(function (origIdx, dispIdx) {
        var cls = "opt", badge = "";
        if (!revealed && a && a.picked === dispIdx) cls += " sel";
        if (revealed) {
          if (origIdx === rightIdx) { cls += " correct"; badge = "正解"; }
          else if (a && a.picked === dispIdx) { cls += " wrong"; badge = "你選的"; }
        }
        var noteHtml = "";
        if (revealed && origIdx !== rightIdx && q.optionNotes && q.optionNotes[origIdx]) {
          noteHtml = '<span class="why">' + esc(q.optionNotes[origIdx]) + '</span>';
        }
        h += '<button class="' + cls + '" data-act="pick" data-i="' + dispIdx + '"' + (revealed ? " disabled" : "") + '>'
          + '<span class="letter">' + letter(dispIdx) + '</span>'
          + '<span class="tx">' + esc(q.options[origIdx]) + noteHtml + '</span>'
          + (badge ? '<span class="badge">' + badge + '</span>' : "") + '</button>';
      });
      h += '</div>';
    } else {
      var val = a && a.text != null ? a.text : "";
      var stateCls = revealed ? (correct ? "ok" : "bad") : "";
      h += '<div class="fill"><input type="text" id="blank-inp" data-inp="blank-inp" class="' + stateCls + '"'
        + (revealed ? ' readonly' : "") + ' autocomplete="off" autocapitalize="characters" spellcheck="false"'
        + ' placeholder="請填入答案（亦可使用同義詞）" value="' + esc(val) + '" aria-label="填空答案"></div>';
      if (revealed) {
        h += '<div class="opts" style="margin-top:10px"><div class="opt' + (correct ? " correct" : " wrong") + '">'
          + '<span class="letter">答</span><span class="tx">' + esc(q.answerText)
          + (q.answers && q.answers.length > 1
            ? '<span class="why">可接受答案：' + esc(q.answers.join("、")) + '</span>' : "") + '</span>'
          + '<span class="badge">' + (correct ? "答對" : "正解") + '</span></div></div>';
      } else {
        h += '<div class="btnrow" style="margin-top:10px"><button class="btn blue" data-act="blank-go">'
          + (S.cfg.mode === "practice" ? "確認並看解釋" : "記錄答案") + '</button>'
          + '<span class="hint">也可以在輸入框內按 Enter</span></div>';
      }
    }

    if (revealed) h += feedbackHTML(q, correct, a);
    h += '</div>'; // card

    // 底部導覽
    h += '<div class="nav"><div class="btnrow">'
      + '<button class="btn ghost" data-act="prev"' + (S.i === 0 ? " disabled" : "") + '>上一題</button>'
      + '<button class="btn ghost' + (S.marks[id] ? " primary" : "") + '" data-act="mark">'
      + (S.marks[id] ? "取消標記" : "標記不確定") + '</button>';
    if (S.cfg.mode === "exam") {
      h += '<button class="btn ghost" data-act="map">題號總覽</button>';
      h += '<span class="spacer" style="flex:1"></span>';
      var un = S.order.length - answeredCount();
      if (S.i >= S.order.length - 1) {
        h += '<button class="btn dark" data-act="finish">交卷（尚未作答 ' + un + ' 題）</button>';
      } else {
        h += '<button class="btn primary" data-act="next">下一題</button>';
      }
    } else {
      h += '<span class="spacer" style="flex:1"></span>';
      if (S.i >= S.order.length - 1) h += '<button class="btn dark" data-act="finish">看成績</button>';
      else h += '<button class="btn primary" data-act="next"' + (a ? "" : " disabled") + '>下一題</button>';
    }
    h += '<button class="btn ghost" data-act="home" title="作答進度已自動暫存，回開始畫面後可按「繼續作答」">回開始</button>';
    h += '</div></div>';
    return h;
  }
  function feedbackHTML(q, correct, a) {
    var cls = correct ? "good" : "bad";
    var head = correct ? "答對了" : (a && a.text === "" ? "未作答" : "答錯");
    var h = '<div class="fb ' + cls + '" role="status">';
    h += '<div class="verdict"><span>' + (correct ? "✔" : "✖") + '</span><span>' + head + '</span>'
      + '<span class="spacer" style="flex:1"></span><small>' + esc(q.topic) + '</small></div>';
    h += '<div class="why"><b>' + esc(q.type === "mcq" ? letter(q.answerIndex) + ". " + q.answerText : "正解：" + q.answerText)
      + '</b>　' + esc(q.explain) + '</div>';
    if (q.type === "blank") {
      h += '<div class="why" style="margin-top:6px"><small>你答：' + esc(a ? a.text : "") + '</small></div>';
    }
    h += '</div>';
    if (q.note) h += '<div class="teach"><b>老師備註</b>　' + esc(q.note) + '</div>';
    return h;
  }

  // ------------------------------------------------------------ 成績畫面
  function renderResult() {
    var r = S.submitted || tally();
    var usedSec = Math.round(((S.finishedAt || Date.now()) - S.startedAt) / 1000);
    var h = "";
    h += topbarHTML("ITBasic 答題測試", '<span class="pill">' + esc(S.label) + '</span>');
    h += '<div class="card"><div class="score">'
      + '<div class="ring" style="--p:' + r.score + '"><i>' + r.score + '</i></div>'
      + '<div><h2>' + (r.score >= 60 ? "完成作答" : "完成作答，建議重練錯題") + '</h2>'
      + '<div class="stats">'
      + stat(r.ok, "答對") + stat(r.no, "答錯") + stat(r.none, "未答")
      + stat(S.order.length, "總題數") + stat(fmtClock(usedSec), "用時")
      + '</div></div></div>';
    h += '<div class="btnrow" style="margin-top:14px">'
      + '<button class="btn primary" data-act="again">以相同設定再練一輪</button>'
      + '<button class="btn" data-act="home">回開始畫面</button>'
      + (r.no + r.none > 0 ? '<button class="btn" data-act="redo-wrong">重練錯題（' + wrongIds().length + ' 題）</button>' : "")
      + '<button class="btn" data-act="export-score">匯出成績 CSV</button>'
      + '<button class="btn" data-act="export-detail">匯出逐題 CSV</button>'
      + '</div></div>';

    // 考點統計
    h += '<div class="card"><h2>考點表現</h2><table><thead><tr><th>考點</th><th class="num">題數</th>'
      + '<th class="num">答對</th><th class="num">答錯</th><th class="num">未答</th><th class="num">正確率</th></tr></thead><tbody>';
    Object.keys(r.byTopic).sort(function (a, b) {
      return r.byTopic[b].total - r.byTopic[a].total;
    }).forEach(function (tp) {
      var t = r.byTopic[tp];
      var pr = t.total ? Math.round((t.ok / t.total) * 100) : 0;
      h += '<tr><td>' + esc(tp) + '</td><td class="num">' + t.total + '</td><td class="num">' + t.ok
        + '</td><td class="num">' + t.no + '</td><td class="num">' + t.none + '</td><td class="num">' + pr + '%</td></tr>';
    });
    h += '</tbody></table></div>';

    // 姓名欄（供 CSV）
    h += '<div class="card tight"><div class="cols2">'
      + '<div class="field"><label for="r-name">姓名（寫入 CSV，僅存本機）</label>'
      + '<input id="r-name" data-inp="who-name" type="text" value="' + esc(who.name || "") + '"></div>'
      + '<div class="field"><label for="r-sid">學號</label>'
      + '<input id="r-sid" data-inp="who-sid" type="text" value="' + esc(who.sid || "") + '"></div>'
      + '</div></div>';

    var listIds = S.order.filter(function (id) {
      if (revFilter === "wrong") return isCorrect(id) === false;
      if (revFilter === "none") return isCorrect(id) === null;
      if (revFilter === "marks") return !!S.marks[id];
      return true;
    });
    h += '<div class="card"><h2>逐題解釋（' + listIds.length + ' 題）</h2>';
    h += '<div class="chips" style="margin-bottom:12px">'
      + fchip("all", "全部 " + S.order.length) + fchip("wrong", "只看錯題 " + r.no)
      + fchip("none", "未作答 " + r.none)
      + fchip("marks", "只看標記 " + r.mark) + '</div>';
    if (!listIds.length) h += '<div class="empty">這個篩選下沒有題目。</div>';
    listIds.forEach(function (id) { h += reviewHTML(id); });
    h += '</div>';
    h += '<footer>資料只存在此瀏覽器；換電腦或清除資料後不會保留。</footer>';
    return h;
  }
  function fchip(v, t) {
    return '<button class="chip" data-act="f-rev" data-v="' + v + '" aria-pressed="' + (revFilter === v) + '">' + esc(t) + '</button>';
  }
  function stat(v, label) {
    return '<div class="stat"><b>' + v + '</b><span>' + esc(label) + '</span></div>';
  }
  function reviewHTML(id) {
    var q = BY_ID[id], c = isCorrect(id), a = picked(id);
    var cls = c === true ? "ok" : (c === false ? "no" : "skip");
    var h = '<div class="rev ' + cls + '">';
    h += '<div class="rh"><b>' + esc(q.src + q.no) + '</b><span>' + esc(SRC_NAME[q.src]) + '</span>'
      + '<span>' + esc(q.topic) + '</span><span>' + (q.type === "mcq" ? "選擇題" : "填空題") + '</span>'
      + '<span>' + (c === true ? "✔ 答對" : c === false ? "✖ 答錯" : "— 未答") + '</span>'
      + (S.marks[id] ? '<span>🔶 曾標記</span>' : "") + '</div>';
    h += '<div class="stem2">' + esc(q.stem) + '</div>';
    if (q.type === "mcq") {
      var disp = S.maps[id], youPos = a && a.picked != null ? a.picked : -1;
      var youOrig = youPos >= 0 ? disp[youPos] : -1;
      var corrPos = J.correctDisplayIndex(disp, q.answerIndex);
      if (youOrig >= 0) h += '<div class="line' + (c ? "" : " you") + '">你的答案：' + letter(youPos) + ". " + esc(q.options[youOrig]) + '</div>';
      h += '<div class="line right">正解：' + letter(corrPos) + ". " + esc(q.answerText) + '</div>';
      h += '<div class="line">' + esc(q.explain) + '</div>';
      h += '<div style="margin-top:6px">';
      disp.forEach(function (oi, di) {
        if (oi === q.answerIndex) return;
        h += '<div class="line"><b>' + letter(di) + '.</b> ' + esc(q.options[oi])
          + ' — ' + esc(q.optionNotes && q.optionNotes[oi] ? q.optionNotes[oi] : "") + '</div>';
      });
      h += '</div>';
    } else {
      h += '<div class="line' + (c ? "" : " you") + '">你答：' + esc(a && a.text ? a.text : "（未作答）") + '</div>';
      h += '<div class="line right">可接受答案：' + esc((q.answers && q.answers.length ? q.answers.join("、") : q.answerText)) + '</div>';
      h += '<div class="line">' + esc(q.explain) + '</div>';
    }
    if (q.note) h += '<div class="teach"><b>老師備註</b>　' + esc(q.note) + '</div>';
    return h + '</div>';
  }

  // ------------------------------------------------------------ 題庫一覽 / 歷次成績
  function renderBank() {
    var q0 = norm(bankQuery);
    var rows = DATA.filter(function (q) {
      if (!q0) return true;
      return norm(q.stem + " " + q.options.join(" ") + " " + q.topic + " " + q.id).indexOf(q0) >= 0;
    });
    var h = topbarHTML("題庫一覽", '<span class="pill">' + rows.length + ' / ' + DATA.length + ' 題</span>');
    h += '<div class="card"><div class="btnrow"><button class="btn" data-act="home">回開始畫面</button>'
      + '<input type="text" id="bank-q" data-inp="bank-q" placeholder="搜尋題幹／選項／考點" value="' + esc(bankQuery) + '" style="flex:1;min-width:180px;font:inherit;padding:8px 11px;border:1.5px solid var(--line);border-radius:10px"></div>';
    h += '<p class="hint" style="margin-top:8px">本表以<b>源檔原始順序</b>呈現（不受作答時洗牌影響），給老師核對答案用。</p></div>';
    h += '<div class="card"><table><thead><tr><th>編號</th><th>考點</th><th>題目</th><th>正解</th></tr></thead><tbody>';
    rows.forEach(function (q) {
      var ans = q.type === "mcq"
        ? letter(q.answerIndex) + ". " + esc(q.answerText)
        : esc((q.answers || [q.answerText]).slice(0, 3).join("／"));
      h += '<tr><td>' + esc(q.src + q.no) + '</td><td>' + esc(q.topic) + '</td><td>' + esc(q.stem)
        + '</td><td>' + ans + '</td></tr>';
    });
    h += '</tbody></table></div>';
    return h;
  }
  function renderHistory() {
    var his = load(K.his, []);
    var h = topbarHTML("歷次成績", '<span class="pill">' + his.length + ' 筆</span>');
    h += '<div class="card"><div class="btnrow">'
      + '<button class="btn" data-act="home">回開始畫面</button>'
      + '<button class="btn" data-act="export-score-all">匯出全部成績 CSV</button>'
      + '<button class="btn danger" data-act="clear-history">清除歷次成績</button></div></div>';
    h += '<div class="card">';
    if (!his.length) h += '<div class="empty">還沒有記錄。完成一組作答後就會出現在這裡。</div>';
    else {
      h += '<table><thead><tr><th>時間</th><th>組合</th><th class="num">得分</th><th class="num">對/錯/未答</th><th class="num">用時</th><th>姓名</th><th></th></tr></thead><tbody>';
      his.slice().reverse().forEach(function (e, ri) {
        var idx = his.length - 1 - ri;
        h += '<tr><td>' + fmtDate(e.ts) + '</td><td>' + esc(e.label) + '</td>'
          + '<td class="num">' + e.score + '</td><td class="num">' + e.ok + "/" + e.no + "/" + e.none + '</td>'
          + '<td class="num">' + fmtClock(e.sec) + '</td><td>' + esc(e.name || "") + '</td>'
          + '<td><button class="btn sm ghost" data-act="del-history" data-v="' + idx + '">刪除</button></td></tr>';
      });
      h += '</tbody></table>';
    }
    h += '</div>';
    return h;
  }

  // ------------------------------------------------------------ 交卷 / 記錄
  function commitHistory(r) {
    var his = load(K.his, []);
    his.push({
      ts: Date.now(), label: S.label, mode: S.cfg.mode, score: r.score,
      ok: r.ok, no: r.no, none: r.none, mark: r.mark, total: S.order.length,
      sec: Math.round(((S.finishedAt || Date.now()) - S.startedAt) / 1000),
      name: who.name || "", sid: who.sid || "", ids: S.order.slice()
    });
    if (his.length > 200) his = his.slice(his.length - 200);
    save(K.his, his);
  }
  function finishExam(auto) {
    var un = S.order.length - answeredCount();
    if (!auto && un > 0) {
      if (!window.confirm("還有 " + un + " 題未作答，未作答計為答錯。確定交卷？")) return;
    }
    S.done = true;
    S.finishedAt = Date.now();
    var r = tally();
    S.submitted = r;
    S.order.forEach(function (id) { bumpWrong(id, isCorrect(id) === true); });
    commitHistory(r);
    revFilter = r.no ? "wrong" : "all";
    stopTimer();
    saveSession();
    screen = "result";
    paint();
    say("交卷完成，得分 " + r.score + " 分，答對 " + r.ok + " 題");
    window.scrollTo(0, 0);
  }
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

  // ------------------------------------------------------------ CSV
  function toCSV(rows) {
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) {
        c = String(c == null ? "" : c);
        return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(",");
    }).join("\r\n");
  }
  function download(name, text) {
    try {
      var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
      return true;
    } catch (e) { return false; }
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes());
  }
  function exportScore(all) {
    var rows = [["時間", "模式", "組合", "題數", "答對", "答錯", "未答", "得分", "用時(秒)", "姓名", "學號"]];
    var his = all ? load(K.his, []) : load(K.his, []).filter(function (e) { return e.ts >= (S ? S.finishedAt || 0 : 0) - 1; });
    if (!all && !his.length) his = load(K.his, []).slice(-1);
    his.forEach(function (e) {
      rows.push([fmtDate(e.ts), e.mode === "exam" ? "考試" : "練習", e.label, e.total, e.ok, e.no, e.none, e.score, e.sec, e.name || "", e.sid || ""]);
    });
    return download("itbasic-quiz-score-" + stamp() + ".csv", toCSV(rows));
  }
  function exportDetail() {
    if (!S) return false;
    var rows = [["編號", "來源", "考點", "題型", "題目", "你的答案", "正解", "結果", "曾標記"]];
    S.order.forEach(function (id) {
      var q = BY_ID[id], a = picked(id), c = isCorrect(id);
      var disp = S.maps[id], youText = "", rightText = q.answerText;
      if (q.type === "mcq") {
        var youOrig = a && a.picked != null ? disp[a.picked] : -1;
        youText = youOrig >= 0 ? letter(a.picked) + ". " + q.options[youOrig] : "";
        rightText = letter(disp.indexOf(q.answerIndex)) + ". " + q.answerText;
      } else {
        youText = a && a.text ? a.text : "";
      }
      rows.push([q.src + q.no, SRC_NAME[q.src], q.topic, q.type === "mcq" ? "選擇" : "填空",
        q.stem, youText, rightText, c === true ? "答對" : c === false ? "答錯" : "未答",
        S.marks[id] ? "是" : ""]);
    });
    if (who.name || who.sid) rows.unshift(["姓名", who.name || "", "學號", who.sid || ""]);
    return download("itbasic-quiz-detail-" + stamp() + ".csv", toCSV(rows));
  }

  // ------------------------------------------------------------ 事件
  // 注意：彈窗（題號總覽／快速鍵）掛在 document.body 而非 #app 內，
  // 所以委派要綁在 document，否則彈窗裡的「關閉／跳題／直接交卷」會失效。
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-act]");
    if (!t) return;
    var act = t.getAttribute("data-act"), v = t.getAttribute("data-v");
    switch (act) {
      case "f-src": D.src = v; paint(); break;
      case "f-type": D.type = v; paint(); break;
      case "f-count": D.count = Number(v); paint(); break;
      case "f-mode": D.mode = v; paint(); break;
      case "f-topic":
        var i = D.topics.indexOf(v);
        if (i < 0) D.topics.push(v); else D.topics.splice(i, 1);
        paint(); break;
      case "f-tg": D[v] = !D[v]; paint(); break;
      case "start": {
        var ids = poolOf(D);
        if (!ids.length) { window.alert("這個篩選組合下沒有題目。"); break; }
        S = newSession(JSON.parse(JSON.stringify(D)), ids);
        screen = "quiz"; saveSession(); startTimerIfNeeded(); paint();
        window.scrollTo(0, 0); break;
      }
      case "redo-wrong": {
        var w = wrongIds();
        if (!w.length) { window.alert("錯題本是空的。"); break; }
        var cfg = JSON.parse(JSON.stringify(D));
        cfg.count = 0; cfg.src = "all"; cfg.type = "all"; cfg.topics = [];
        S = newSession(cfg, w);
        screen = "quiz"; saveSession(); startTimerIfNeeded(); paint();
        window.scrollTo(0, 0); break;
      }
      case "resume": {
        var rs = restoreSession();
        if (rs) { S = rs; screen = rs.done ? "result" : "quiz"; if (!rs.done) startTimerIfNeeded(); paint(); }
        break;
      }
      case "drop-session": drop(K.ses); paint(); break;
      case "pick": {
        var id0 = S.order[S.i], q0 = BY_ID[id0];
        if (S.cfg.mode === "practice" && picked(id0)) break;  // 練習模式揭曉後鎖定
        S.answers[id0] = { picked: Number(t.getAttribute("data-i")) };
        if (S.cfg.mode === "practice") {
          var ok0 = isCorrect(id0);
          bumpWrong(id0, ok0 === true);
          say(ok0 ? "答對了" : "答錯，正解是 " + letter(q0.answerIndex));
          saveSession();
        } else saveSession();
        paint(); break;
      }
      case "blank-go": {
        var inp = $("blank-inp");
        var id1 = S.order[S.i];
        S.answers[id1] = { text: inp ? inp.value : "" };
        if (S.cfg.mode === "practice") {
          var c1 = isCorrect(id1);
          bumpWrong(id1, c1 === true);
          say(c1 ? "答對了" : "答錯");
        } else if (S.i < S.order.length - 1) S.i++;
        saveSession(); paint(); break;
      }
      case "prev": if (S.i > 0) { S.i--; saveSession(); paint(); } break;
      case "next": if (S.i < S.order.length - 1) { S.i++; saveSession(); paint(); } break;
      case "goto": S.i = Number(v); saveSession(); paint(); break;
      case "mark": {
        var id2 = S.order[S.i];
        if (S.marks[id2]) delete S.marks[id2]; else S.marks[id2] = 1;
        saveSession(); paint(); break;
      }
      case "map": openMap(); break;
      case "close": closeOverlay(); break;
      case "finish":
        if (S.cfg.mode === "practice") {
          S.done = true; S.finishedAt = Date.now(); S.submitted = tally();
          commitHistory(S.submitted);
          revFilter = S.submitted.no ? "wrong" : "all";
          stopTimer(); saveSession(); screen = "result"; paint(); window.scrollTo(0, 0);
        } else finishExam(false);
        break;
      case "f-rev": revFilter = v; paint(); break;
      case "again": {
        var cfg2 = JSON.parse(JSON.stringify(S.cfg));
        var ids2 = cfg2.mode === "practice" ? poolOf(cfg2) : S.order.slice();
        if (!ids2.length) ids2 = poolOf(cfg2);
        S = newSession(cfg2, ids2);
        screen = "quiz"; saveSession(); startTimerIfNeeded(); paint(); window.scrollTo(0, 0); break;
      }
      case "home": stopTimer(); screen = "start"; paint(); window.scrollTo(0, 0); break;
      case "bank": screen = "bank"; paint(); break;
      case "history": screen = "history"; paint(); break;
      case "del-history": {
        var his = load(K.his, []); his.splice(Number(v), 1); save(K.his, his); paint(); break;
      }
      case "clear-history":
        if (window.confirm("確定刪除本機全部歷次成績？（錯題本不會被刪除）")) { save(K.his, []); paint(); }
        break;
      case "export-score": if (!exportScore(false)) window.alert("此環境無法下載檔案，請改用瀏覽器選單另存網頁。"); break;
      case "export-score-all": if (!exportScore(true)) window.alert("此環境無法下載檔案。"); break;
      case "export-detail": if (!exportDetail()) window.alert("此環境無法下載檔案。"); break;
      case "clear-data":
        if (window.confirm("將清除：歷次成績、錯題本、尚未完成的作答、姓名學號。確定？")) {
          drop(K.his); drop(K.wrong); drop(K.ses); drop(K.who);
          who = { name: "", sid: "" }; S = null; screen = "start"; paint();
          say("已清除本機記錄");
        }
        break;
      case "shortcuts": openShortcuts(); break;
    }
  });

  app.addEventListener("change", function (ev) {
    var t = ev.target;
    if (t.getAttribute && t.getAttribute("data-act") === "f-tg") {
      D[t.getAttribute("data-v")] = t.checked; paint();
    }
  });
  app.addEventListener("input", function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute("data-inp");
    if (k === "who-name") { who.name = t.value; save(K.who, who); }
    if (k === "who-sid") { who.sid = t.value; save(K.who, who); }
    if (k === "bank-q") { bankQuery = t.value; var p = t.selectionStart; paint(); var n = $("bank-q"); if (n) { n.focus(); try { n.setSelectionRange(p, p); } catch (e) { } } }
    if (k === "blank-inp") { var id = S.order[S.i]; S.answers[id] = { text: t.value }; saveSession(); }
  });

  function openMap() {
    var wrap = document.createElement("div");
    wrap.className = "overlay"; wrap.id = "ovl";
    var h = '<div class="panel"><button class="btn sm x" data-act="close">關閉</button><h2>題號總覽</h2>'
      + '<p class="hint">藍灰＝已作答、白＝未作答、🔶＝已標記不確定；綠／紅只在交卷後顯示。</p><div class="grid">';
    S.order.forEach(function (id, i) {
      var cls = "qbtn";
      if (isCorrect(id) !== null) cls += " done";
      if (S.marks[id]) cls += " mk";
      if (i === S.i) cls += " cur";
      h += '<button class="' + cls + '" data-act="goto" data-v="' + i + '">' + (i + 1) + '</button>';
    });
    h += '</div><div class="btnrow end" style="margin-top:14px">'
      + '<button class="btn dark" data-act="finish">直接交卷</button></div></div>';
    wrap.innerHTML = h;
    wrap.addEventListener("click", function (e) { if (e.target === wrap) closeOverlay(); });
    document.body.appendChild(wrap);
  }
  function openShortcuts() {
    var wrap = document.createElement("div");
    wrap.className = "overlay"; wrap.id = "ovl";
    wrap.innerHTML = '<div class="panel"><button class="btn sm x" data-act="close">關閉</button><h2>鍵盤快速鍵</h2>'
      + '<table><tbody>'
      + row("<kbd>1</kbd>–<kbd>4</kbd> 或 <kbd>A</kbd>–<kbd>D</kbd>", "選擇該選項（考試模式）／揭曉（練習模式）")
      + row("<kbd>Enter</kbd>", "確認填空答案、進到下一題")
      + row("<kbd>←</kbd> / <kbd>→</kbd>", "上一題 / 下一題")
      + row("<kbd>M</kbd>", "標記這一題不確定")
      + row("<kbd>G</kbd>", "開起題號總覽")
      + row("<kbd>?</kbd>", "顯示這個說明")
      + row("<kbd>Esc</kbd>", "關閉彈出視窗")
      + '</tbody></table></div>';
    wrap.addEventListener("click", function (e) { if (e.target === wrap) closeOverlay(); });
    document.body.appendChild(wrap);
    function row(a, b) { return "<tr><td>" + a + "</td><td>" + esc(b) + "</td></tr>"; }
  }
  function closeOverlay() { var o = $("ovl"); if (o) o.remove(); }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeOverlay(); return; }
    if (e.key === "?" || (e.shiftKey && e.key === "/")) { openShortcuts(); e.preventDefault(); return; }
    if (screen !== "quiz" || !S || S.done) return;
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea";
    var id = S.order[S.i], q = BY_ID[id], a = picked(id);
    var practice = S.cfg.mode === "practice", revealed = practice && !!a;

    if (e.key === "Enter") {
      if (q.type === "blank" && !revealed) { e.preventDefault(); doBlank(); }
      else if (!typing) { e.preventDefault(); goNext(); }
      return;
    }
    if (typing) return;
    var k = e.key.toLowerCase();
    if ((k === "arrowright" || k === "n")) { e.preventDefault(); goNext(); return; }
    if (k === "arrowleft" || k === "p") { e.preventDefault(); if (S.i > 0) { S.i--; saveSession(); paint(); } return; }
    if (k === "m") { toggleMark(); return; }
    if (k === "g") { openMap(); return; }
    var idx = -1;
    if (["1", "2", "3", "4"].indexOf(k) >= 0) idx = Number(k) - 1;
    else if (["a", "b", "c", "d"].indexOf(k) >= 0) idx = k.charCodeAt(0) - 97;
    if (idx >= 0 && idx < q.options.length) {
      e.preventDefault();
      if (q.type === "mcq" && !revealed) {
        S.answers[id] = { picked: idx };
        if (practice) { var ok = isCorrect(id); bumpWrong(id, ok === true); say(ok ? "答對了" : "答錯"); }
        saveSession(); paint();
      }
    }
  });
  function goNext() {
    if (S.i < S.order.length - 1) { S.i++; saveSession(); paint(); var st = $("stem"); if (st) st.focus && st.focus(); }
  }
  function doBlank() {
    var inp = $("blank-inp"), id = S.order[S.i];
    S.answers[id] = { text: inp ? inp.value : "" };
    if (S.cfg.mode === "practice") { var c = isCorrect(id); bumpWrong(id, c === true); say(c ? "答對了" : "答錯"); }
    else if (S.i < S.order.length - 1) S.i++;
    saveSession(); paint();
  }
  function toggleMark() {
    var id = S.order[S.i];
    if (S.marks[id]) delete S.marks[id]; else S.marks[id] = 1;
    saveSession(); paint();
  }

  // ------------------------------------------------------------ 渲染
  function paint() {
    var inp = document.activeElement, fk = inp && inp.getAttribute ? inp.getAttribute("data-inp") : null, pos = null;
    if (fk && inp.selectionStart != null) pos = inp.selectionStart;
    var html = screen === "quiz" ? renderQuiz()
      : screen === "result" ? renderResult()
        : screen === "bank" ? renderBank()
          : screen === "history" ? renderHistory() : renderStart();
    app.innerHTML = html;
    closeOverlay();   // 重新渲染後舊彈窗內容已過期（題號狀態、作答著色），一併收掉
    if (fk) {
      var n = app.querySelector("[data-inp='" + fk + "']");
      if (n) { n.focus(); if (pos != null && n.setSelectionRange) { try { n.setSelectionRange(pos, pos); } catch (e) { } } }
    }
    startTimerIfNeeded();
  }

  var boot = restoreSession();
  if (boot && !boot.done) S = boot;   // 供「繼續作答」使用，但停在開始畫面讓學生選擇
  screen = "start";
  paint();
})();
