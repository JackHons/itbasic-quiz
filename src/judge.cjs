/* ============================================================================
   判題核心（UMD）：瀏覽器掛 window.QUIZ_JUDGE，node 可 require 做單測
   ============================================================================ */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.QUIZ_JUDGE = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // 比對前一律正規化：去空白、全形轉半形、小寫、去標點
  var JUNK = " ＿_.,、，。;；:：!！?？\"'“”‘’()（）[]【】{}-+/~·＊*｜\\";

  function norm(s) {
    var t = String(s == null ? "" : s).trim().toLowerCase();
    t = t.replace(/[\uFF01-\uFF5E]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
    t = t.replace(/[\u3000]/g, "");
    var out = "";
    for (var i = 0; i < t.length; i++) if (JUNK.indexOf(t[i]) < 0) out += t[i];
    return out;
  }

  function digitsOf(s) {
    var m = String(s == null ? "" : s).match(/[0-9]+(?:\.[0-9]+)?/g);
    return m ? m.join("") : "";
  }

  // 填空判題：完全相符 → 純數字相符 → 長別名的前後綴包含（近似）
  function gradeBlank(q, raw) {
    var al = (q && q.answers && q.answers.length) ? q.answers : [q && q.answerText];
    var n = norm(raw);
    if (!n) return { ok: false, empty: true };
    var i;
    for (i = 0; i < al.length; i++) if (norm(al[i]) === n) return { ok: true, via: "exact" };

    var digitAlias = [];
    for (i = 0; i < al.length; i++) {
      var na = norm(al[i]);
      if (/^[0-9]+$/.test(na)) digitAlias.push(na);
    }
    if (digitAlias.length) {
      var d = digitsOf(raw);
      if (d && digitAlias.indexOf(d) >= 0) return { ok: true, via: "number" };
    }
    for (i = 0; i < al.length; i++) {
      var a2 = norm(al[i]);
      if (a2.length < 2) continue;
      if (/^[0-9]+$/.test(a2)) continue;          // 純數字答案只走嚴格比對（完全相符或抽位數相符）
      if (!hasAscii(a2)) continue;                // 純中文答案只接受別名表中的寫法，避免尾部贅字被誤判
      if (n.length < a2.length) continue;
      if (a2.length + 6 < n.length) continue;
      // 近似：答案出现在開頭或結尾，且多出來的部分不能是連寫的英文字母，
      // 否則 "BIOS"／"iOS" 會被「OS」、"usbx" 會被「USB」這類尾巴誤收。
      var extra = null;
      if (n.indexOf(a2) === 0) extra = n.slice(a2.length);
      else if (n.lastIndexOf(a2) === n.length - a2.length) extra = n.slice(0, n.length - a2.length);
      if (extra !== null && !/[a-z]/i.test(extra)) return { ok: true, via: "near" };
    }
    return { ok: false };
  }

  function hasAscii(s) {
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 32 && c <= 126) return true;
    }
    return false;
  }

  // 選擇題：map[顯示順序] = 原始索引
  function mcqCorrect(map, answerIndex, pickedDisp) {
    if (pickedDisp == null || pickedDisp < 0) return null;
    return map[pickedDisp] === answerIndex;
  }
  function correctDisplayIndex(map, answerIndex) {
    return map.indexOf(answerIndex);
  }

  return {
    norm: norm,
    digitsOf: digitsOf,
    gradeBlank: gradeBlank,
    mcqCorrect: mcqCorrect,
    correctDisplayIndex: correctDisplayIndex
  };
});
