# ITBasic 100 題答題測試

A 庫 50 題 + B 庫 50 題（80 選擇 + 20 填空），每题附解釋與錯誤選項逐項點評。
練習模式／考試模式、選項隨機排序、填空可接受別名、錯題本、成績紀錄與 CSV 匯出。

線上網址（GitHub Pages）：見本頁上方 About 的 website，形如 `https://jackhons.github.io/itbasic-quiz/`。

**單一 HTML、零相依、零外部資源請求**：CSS／JS／100 題資料全部內嵌在同一個檔案（約 119 KB），
不需要資料庫、不需要 CDN，學生端只要有瀏覽器即可離線作答。

## 目錄

```
docs/index.html              ← GitHub Pages 實際服務的檔案（Pages 來源：main 分支 + /docs）
docs/itbasic-quiz.html       ← Pages 上的舊檔名別名（與 index.html 相同內容）
public/index.html            ← 自架時的根頁，與 docs/index.html 逐位元組相同
public/itbasic-quiz.html     ← 同一份產物的舊檔名，保留既有連結
server.cjs                   ← 自架用的零相依靜態伺服器（Node 18+）
src/                         ← 來源與建置：template.html / app.js / app.css / judge.cjs / content.cjs
  parse-questions.cjs        ← 解析原始題庫 → src/quiz-data.json（正解以源檔 ** 為準）
  build.cjs                  ← 組裝 → public/ 兩檔 + docs/index.html（三者必須一致）
  test.cjs                   ← 判題單測（洗牌 3,200 次比對 + 填空好／壞輸入回歸 + 三產物一致）
data/bankA-question.txt      ← 原始題庫副本（重建必需）
data/bankB-question.txt
```

推送 `main` 後 Pages 會自動重建，約 10–60 秒生效；線上網址帶 `?v=1` 之類的查詢字串可繞開快取驗證新版本。

## 自行部署（内網 / 任何有 Node 的機器）

```bash
node server.cjs 8080                     # 或 node server.cjs --host 0.0.0.0 --port 8080
```

`/`、`/index.html`、`/itbasic-quiz.html` 都是答題頁，`/healthz` 回 `ok`。
把 `public/index.html` 單一檔案丟進 nginx／Apache／IIS 也一樣能跑（純靜態）。

## 重建與驗證

```bash
node src/parse-questions.cjs   # data/*.txt → src/quiz-data.json
node src/build.cjs             # → public/index.html + public/itbasic-quiz.html + docs/index.html
node src/test.cjs              # 期望最後輸出「✅ 全部單測通過」
```

題庫來源檔預設讀 `data/`，可用 `BANK_A`／`BANK_B` 覆寫；輸出目錄可用 `QUIZ_OUT_DIR` 覆寫（只影響 `public/`，`docs/` 一律寫入）。
改解釋或填空可接受答案，改的是 `src/content.cjs`；改完重跑上面三行，再 `git commit && git push origin main`，Pages 會自動重建。

## 填空判題規則

比對前正規化：去前後空白、全形轉半形、統一小寫、移除 `＿ _ . , 、 ; : ! ? ( ) 【】 - + /` 等雜訊字元。
之後依序嘗試：

1. **完全相符**：命中 `content.cjs` 中該題 `answers` 任一寫法（第 1 個必為源檔標準答案）。
2. **純數字相符**：數字答案會抽出輸入中的所有位數比對（`1 GB`／`1GB` 都算對），但竄改多位數不放行。
3. **常見寫法近似**：只對**含英文／數字的別名**開放，且必須以別名開頭或結尾、多出的部分是中文綴字
   （`M.2 插槽`、`RAM 記憶體`、`GPU 晶片` 可；多出的部分含連寫英文字母則拒絕，避免 `BIOS`／`iOS` 被「OS」誤收）。

政策：**直譯名、上下位概念、整片英文原詞一律不算正確**（例：B34 收 `RAM`／`隨機記憶體`，不收 `隨機存取記憶體`／`DRAM`／`記憶體`）。
`src/test.cjs` 的 C2（12 例應接受）與 C3（22 例應拒絕）就是這條政策的回歸保護；要放寬請連測試一起改，不要動 `judge.cjs` 的規則。

## 兩點必須知道

1. **正解在客戶端**：答案與解釋內嵌在同一個 HTML 裡，學生看網頁原始碼即可取得。這是離線答題工具的必然取捨，
   不適合当作高利害考試。若要防抄，請改用有後端判題的版本。
2. **本 repo 是公開的**，因此 `data/` 原始題庫、`src/content.cjs` 的教師備註與全部別名表也外界可見。
   若只想公開成品，把 Pages 來源留著、把 `src/` 與 `data/` 移到私人 repo 即可。

作答進度、成績、錯題本存在學生瀏覽器 localStorage（`itbasic.quiz.session.v1`／`history.v1`／`wrong.v1`），
不外傳、不入庫，所以換伺服器不需要資料庫；也代表換電腦／換瀏覽器不會帶走紀錄。
