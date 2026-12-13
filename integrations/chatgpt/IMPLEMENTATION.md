# Taskboard ChatGPT MCP 整合修正與交付報告

日期，2026-10-01  
工作樹，/Users/kent/Documents/Codex/2026-09-27/taskboard-dispatcher/work/taskboard-chatgpt  
分支，feat/chatgpt-taskboard  
基準，6a79ef522238ff11681cb85a9d803d19442a3d00  
範圍，integrations/chatgpt  

## 修正項目與落實對照

依規範與查核問題，完成以下修正。

1. Ext-Apps SDK 實裝、前端打包與 HTML 回調替換修正  
board.html 移除手寫 postMessage 與假 RPC 實作，改由 src/public/client.js 引入 @modelcontextprotocol/ext-apps 的 App 類別。透過 esbuild 將客戶端腳本與 SDK 依賴直接打包為行內 ESM 區塊。修正 scripts/build.mjs 之 String.replace，改用回調函式 `() => inlineScript` 注入，避免字串替換將打包程式碼中的 `$&` 與 `` $` `` 誤判為反向參照而重複複製前段 HTML。重新建置後確認 dist/public/board.html 僅存在 1 個 DOCTYPE、1 組 script 標籤，且完全無 app-bundle 佔位符。抽出的 JavaScript 經 `node --check --input-type=module` 檢驗確認語法完全正確。連線前設定 app.ontoolresult 與 app.ontoolinput，連線成功後依序呼叫 app.connect 與 app.callServerTool。所有工具 metadata 均明確標註 ui.visibility 為 [app, model]，open_taskboard 標註 ui.resourceUri 為 ui://taskboard/board.html。

2. 留言讀回遊標遍歷與嚴格比對  
在 src/taskboard-adapter.mjs 的 addComment 實作中，發送 POST 建立留言後，透過 comments API 的 after 遊標分頁機制遍歷各頁留言，直到比對出相同 ID 且 body 內文完全相符的紀錄。若未找到相符紀錄，直接回傳已送出但讀回未確認錯誤，不採用尾端項目回退，亦不自動重試送出。listComments 同步支援分頁遍歷，完整收集所有歷史留言。

3. 任務狀態變更前置校驗與讀回比對  
在 setTaskStatus 實作中，送出變更前先讀取任務當前資料，若 current.version 與 expectedVersion 不符則立即拒絕操作。送出 move 請求後，透過 GET 讀回資料庫最新任務物件，比對 status 是否等於預期狀態、version 是否剛好增加 1，以及 threadId、codexProjectId、codexProjectKind、codexHostId、workspacePath 等 5 個執行緒綁定欄位是否維持原值。任一欄位不符即回報已寫入但讀回不符。

4. 移除未使用的 HTTP 伺服器與假 OAuth  
主路徑已確認為 STDIO 進入點，因此刪除 src/auth.mjs、src/server.mjs 及編譯產物，避免向外暴露不存在的 /oauth authorization_servers 端點或留下未啟用的認證中介層。package.json 的 main 設定為 dist/stdio.js，維持單一標準 STDIO 進入點。

5. 官方 tunnel-client runtimes 命令整合、單引號跳脫與明確白名單要求  
scripts/tunnel.mjs 操作官方 CLI 的 runtimes connect、runtimes status --json 與 runtimes stop 子命令。產生之 dist/run-stdio.sh 包裝腳本與傳遞給 tunnel-client 之 `--mcp-command` 參數均採用嚴格單引號 shell quoting 跳脫。移除預設 CMUBH 白名單，改為 start 時必須明確帶入 `--allowed-project-ids` 或環境變數，未提供時立即中斷退出（fail-closed）。金鑰統一以 file:/path 或 env:NAME 參考值傳遞，不將金鑰內容讀入記憶體或印於終端機。

6. 唯讀實際專案任務查詢驗證  
建置完成後啟動 STDIO 進入點，依序執行 initialize、tools/list、resources/read 以及 list_taskboard_tasks 查詢 CMUBH 專案（ID 為 da1011cd-4307-4d52-affc-83e5930b62a9），確認取得 19 筆任務，僅輸出計數，未修改任何真實卡片，亦未執行任何測試套件。

## 檔案清單

- integrations/chatgpt/package.json，設定入口為 dist/stdio.js，移除 HTTP 啟動腳本。
- integrations/chatgpt/src/stdio.mjs，標準 STDIO 伺服器入口。
- integrations/chatgpt/src/taskboard-adapter.mjs，遊標分頁留言讀回、狀態變更前後比對與無快取描述檔讀取。
- integrations/chatgpt/src/mcp-app.mjs，註冊 7 個工具與 Ext-Apps UI 資源，聲明 ui.visibility。
- integrations/chatgpt/src/public/client.js，使用 @modelcontextprotocol/ext-apps SDK 的看板客戶端邏輯。
- integrations/chatgpt/src/public/board.html，看板範本與結構標籤。
- integrations/chatgpt/scripts/build.mjs，透過 esbuild 打包客戶端行內腳本，採用回調替換並產生 dist 產物與 run-stdio.sh。
- integrations/chatgpt/scripts/tunnel.mjs，官方 tunnel-client runtimes 監護操作腳本，支援單引號跳脫與強制白名單要求。
- integrations/chatgpt/README.md，說明 STDIO 與 Tunnel 運作方式。
- integrations/chatgpt/dist/，包含最新產物 dist/stdio.js、dist/mcp-app.js、dist/taskboard-adapter.js、dist/run-stdio.sh 與 dist/public/board.html。

## 實際驗證紀錄

1. 打包建置與 HTML 單一性檢查  
執行 npm run build，esbuild 成功打包 Ext-Apps 客戶端模組，使用回調函式替換產生 dist/public/board.html。驗證確認，
- DOCTYPE 出現次數，恰好 1 次。
- script 標籤次數，恰好 1 組。
- app-bundle 佔位文字出現次數，0 次。
- 抽出之行內 JavaScript 透過 `node --check --input-type=module` 檢驗，順利通過無任何語法錯誤。
- 資源總字元數由原本錯誤複製之 527,079 降為正常之 329,466 字元。

2. Shell Quoting 與白名單強制性  
- 檢查 dist/run-stdio.sh，路徑與參數均使用單引號包裹。
- 執行 `node scripts/tunnel.mjs start --tunnel-id test`（未帶白名單），程式立即提示 `--allowed-project-ids is required` 並中斷退出。

3. STDIO 通訊協定握手  
透過 stdin 發送 initialize，自 stdout 取得伺服器名稱 codex-taskboard 版本 1.0.0。

4. 工具清單與 Metadata 驗證  
執行 tools/list，回傳 7 個工具。open_taskboard 包含 resourceUri 與 visibility，其餘 6 個工具之 ui.visibility 均包含 app 與 model。

5. 看板 UI 資源讀取  
執行 resources/read 讀取 ui://taskboard/board.html，回傳 MIME 類型 text/html;profile=mcp-app，內容為正確無多餘標頭之單一頁面，無外連 CDN 依賴。

6. CMUBH 實際任務查詢（唯讀）  
執行 tools/call 呼叫 list_taskboard_tasks，傳入 projectId da1011cd-4307-4d52-affc-83e5930b62a9，成功取得 19 筆任務。

7. Tunnel 指令介面驗證  
執行 node scripts/tunnel.mjs status，成功呼叫官方 tunnel-client runtimes status taskboard --json。

## 本機完成狀態與平台設定說明

本機 MCP STDIO 進入點、Ext-Apps 行內 UI 資源與 Tunnel 監護腳本已建置並完成先前記錄的唯讀查驗。桌面版 Plugin 套件由 `plugin.json`、`mcp.json` 與 repo marketplace 提供；網頁版仍可選擇 Secure MCP Tunnel。

以下項目只適用於 ChatGPT 網頁版 Tunnel 路徑，需要具備相應權限。
- 在 OpenAI Platform 組織設定中建立 Tunnel 並取得 Tunnel ID。
- 在 OpenAI Platform 建立 Runtime API Key 並保存至本機檔案。
- 透過 `node scripts/tunnel.mjs start --tunnel-id <ID> --allowed-project-ids <IDS> --key-file <KEY_FILE>` 建立連線。
- 在 ChatGPT 網頁的 Plugins → + → Add custom MCP server 選取 Tunnel，建立並安裝 Plugin。

## 目前狀態核對（2026-12-13）

- 使用者確認目標是 Mac 桌面版 ChatGPT，並確認只開放已查驗的 project `da1011cd-4307-4d52-affc-83e5930b62a9`。
- `src/mcp-app.mjs` 原本就替 `open_taskboard` 設定 `global` 與 `thread` entrypoints。OpenAI Plugin Extensions 文件定義 `global` 為全域側欄入口，`thread` 為對話側欄入口；截圖中的新側欄版面不是這段 metadata 的原因。
- 原始整合資料夾缺少 Plugin manifest 與 repo marketplace，因此 ChatGPT Desktop 沒有可發現／安裝的本機 Plugin。已新增 `integrations/chatgpt/plugin.json`、`integrations/chatgpt/mcp.json` 與 repo 根目錄 `.agents/plugins/marketplace.json`。
- `mcp.json` 以本機 STDIO 啟動伺服器，並限制到使用者確認的單一 project。建置流程新增自包含的 `dist/chatgpt-stdio.js`，避免安裝套件必須攜帶 `node_modules`；啟動腳本會尋找 Node.js 20 以上所需的本機執行檔位置。
- 新版 `origin/main` 的 `server/app.mjs` 仍提供整合使用的 `/api/projects`、`/api/tasks`、task comments 與 task detail routes；近期主線差異未變更這些 route，因此無需為本次更新適配 API。
- 本機 `launcher-runtime.json` 存在且可讀。網頁 Tunnel alias `taskboard` 仍未建立，但桌面版本機 Plugin 不使用 Tunnel。
- 工作樹為 `/Users/kent/.codex/worktrees/chatgpt-desktop-plugin/taskboard-chatgpt`，分支 `fix/chatgpt-desktop-plugin`，基底為 `origin/main` commit `7ac7601`。`npm run build` 成功；伺服器 bundle、shell 啟動腳本與三份 JSON 的語法／解析檢查通過，啟動腳本具執行權限。
- 直接啟動打包後的 STDIO 入口，完成 MCP `initialize` 與 `tools/list`；回傳 `codex-taskboard`，且 `open_taskboard` metadata 含 `global` 與 `thread` entrypoints。實作代理依身分檔及專案規範檢查目前改動，未發現需修正的具體缺陷。可重用的實作角色檔位於 `agents/taskboard-chatgpt-implementer/AGENT.md`。
- ChatGPT Desktop 尚未安裝此本機 Plugin，因此尚不能確認它已出現在側欄。未執行測試套件、未修改 ChatGPT App 設定，也未部署。
- 下一步由 ChatGPT Desktop 重新載入此工作樹的 repo marketplace，在 Plugins Directory 選擇 `Codex Taskboard` 並安裝，再確認側欄入口可開啟。
- 推送至原 repo `chuspeeism/dashi-taskboard` 受寫入權限阻擋後，使用者指定改推至其 `kentlin0919/dashi-taskboard` fork。已新增 `kentlin0919` Git 遠端，將 `c66c696` 推送到 `fix/chatgpt-desktop-plugin`，並讀回確認遠端 SHA 相同。`origin` 仍指向原 repo；未修改原 repo `main`，也未建立 PR。
- 依使用者要求重新建置桌面 Plugin；`npm run build` 與 `node --check dist/chatgpt-stdio.js` 通過。桌面啟動器需要的 `integrations/chatgpt/dist/chatgpt-stdio.js` 及 `integrations/chatgpt/dist/public/board.html` 已納入此分支；其他 `dist/` 輸出仍由 `.gitignore` 排除。Fork 目前沒有 GitHub Release 或 ZIP。
