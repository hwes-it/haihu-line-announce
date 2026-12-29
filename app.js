// 海湖國小 LINE 公告小助手
// 貼上要說的話 → 選對象/語氣/長度 → AI 潤飾（Supabase Edge Function polish-text）
// → 正式版/簡短版一鍵複製。範本與歷史存本機 localStorage。
(function () {
"use strict";

// ---------- 純邏輯（可獨立測試） ----------
var AUDIENCES = [
{ id: "teachers", label: "全校老師"},
{ id: "parents", label: "家長"},
{ id: "admin", label: "行政同仁"},
{ id: "students", label: "學生"},
];
var TONES = [
{ id: "formal", label: "正式"},
{ id: "warm", label: "親切"},
{ id: "brief", label: "簡短"},
{ id: "reminder", label: "提醒"},
];
var LENGTHS = [
{ id: "short", label: "短一點"},
{ id: "medium", label: "適中"},
{ id: "long", label: "詳細一點"},
];
var STRENGTHS = [
{ id: "strong", label: "明顯改寫"},
{ id: "light", label: "輕微修飾"},
];

var BUILTIN_TEMPLATES = [
{
name: "📅 會議通知",
text: "【日期】【時間】在【地點】召開【會議名稱】，請【參加對象】準時出席，並攜帶【需攜帶物品】。預計【時長】，如無法出席請事先告知。",
},
{
name: "🎒 活動提醒",
text: "【日期】是【活動名稱】，請【對象】於【集合時間】在【集合地點】集合，記得帶【物品】，穿著【服裝】。如遇天氣變化將另行通知。",
},
{
name: "💰 繳費提醒",
text: "【費用名稱】每人【金額】元，請於【截止日期】前繳交至【繳交方式】。已繳交者請忽略本訊息，謝謝配合。",
},
{
name: "🏫 放假／停課",
text: "因【原因】，【日期】全校【停課／放假】一天，【後續安排】。請家長留意孩子作息，復課時間另行通知。",
},
{
name: "🔧 設備維護",
text: "【日期】【時間】進行【設備／系統名稱】維護，期間【影響範圍】暫停使用，預計【完成時間】恢復。造成不便敬請見諒。",
},
{
name: "🍱 午餐公告",
text: "【日期】午餐【事項】，請各班於【時間】前【配合事項】。如有疑問請洽午餐秘書。",
},
{
name: "📝 資料繳交",
text: "請【對象】於【截止日期】前繳交【資料名稱】至【繳交地點／方式】，格式請依【格式說明】。逾期將影響後續作業，謝謝配合。",
},
{
name: "⚠️ 安全提醒",
text: "提醒【對象】：【安全事項】。請務必【具體做法】，共同維護校園安全。",
},
];

// 從原文抓出不可竄改的關鍵資訊：日期、時間、金額、數字
function extractFacts(text) {
var facts = [];
var seen = {};
var patterns = [
/\d{1,4}\s*[\/\-年]\s*\d{1,2}\s*[\/\-月]\s*\d{1,2}\s*日?/g, // 2026/12/29、12月29日
/\d{1,2}\s*[\/月]\s*\d{1,2}\s*日?/g, // 12/29、12月29
/(上午|下午|中午|早上|晚上)?\s*\d{1,2}\s*[:：點]\s*\d{0,2}\s*分?/g, // 8:00、8點30分
/\d[\d,]*\s*(元|塊|人|名|位|天|週|小時|分鐘|%|％)/g, // 金額與數量
/\d[\d,]*/g, // 其餘數字
];
patterns.forEach(function (re) {
var m;
while ((m = re.exec(text))!== null) {
var v = m[0].replace(/\s+/g, "");
if (v &&!seen[v]) {
seen[v] = true;
facts.push(v);
}
}
});
return facts;
}

// 檢查產出是否漏掉原文的數字資訊（正規化空白與千分位後比對）
function missingFacts(sourceText, outputText) {
var norm = function (s) {
return String(s || "").replace(/[\s,，]/g, "");
};
var out = norm(outputText);
return extractFacts(sourceText).filter(function (f) {
return out.indexOf(norm(f)) === -1;
});
}

// 本機快速整理（不用 AI）：第一句當標題，其餘分段條列
function localFormat(text, opts) {
opts = opts || {};
var clean = String(text || "").trim();
if (!clean) return { formal: "", short: ""};
var sentences = clean
.split(/(?<=[。！？!?；;])\s*|\n+/)
.map(function (s) { return s.trim();})
.filter(Boolean);
var title = sentences[0].replace(/[。！？!?；;]$/, "");
var body = sentences.slice(1);
if (title.length > 30) {
// 長句：取第一個逗號前當標題，完整原句保留在內文，不截斷資訊
var cut = title.search(/[，,、]/);
body = [sentences[0]].concat(body);
title = cut > 4 ? title.slice(0, cut) : title.slice(0, 30) + "…";
}
var emoji = opts.emoji === false? "": "📣 ";
var formalLines = [emoji + "【" + title + "】", ""];
if (body.length) {
body.forEach(function (s) { formalLines.push("・" + s);});
} else {
formalLines.push(sentences[0]);
}
if (opts.sign) formalLines.push("", "— " + opts.sign);
var shortLines = [emoji + title];
if (body.length) shortLines.push(body.join(""));
if (opts.sign) shortLines.push("— " + opts.sign);
return { formal: formalLines.join("\n"), short: shortLines.join("\n")};
}

function makeId() {
return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

var Core = {
AUDIENCES: AUDIENCES,
TONES: TONES,
LENGTHS: LENGTHS,
STRENGTHS: STRENGTHS,
BUILTIN_TEMPLATES: BUILTIN_TEMPLATES,
extractFacts: extractFacts,
missingFacts: missingFacts,
localFormat: localFormat,
makeId: makeId,
};
if (typeof module!== "undefined" && module.exports) module.exports = Core;
if (typeof window!== "undefined") window.LineAnnounceCore = Core;
if (typeof document === "undefined") return; // Node 測試環境只載入邏輯

// ---------- 本機儲存 ----------
var LS_TPL = "haihu-line-announce-templates-v1";
var LS_HIS = "haihu-line-announce-history-v1";
var LS_SET = "haihu-line-announce-settings-v1";
var HISTORY_MAX = 30;

function lsGet(key, fallback) {
try {
var v = localStorage.getItem(key);
return v? JSON.parse(v): fallback;
} catch (e) {
return fallback;
}
}
function lsSet(key, value) {
try {
localStorage.setItem(key, JSON.stringify(value));
} catch (e) { /* 儲存空間不足時忽略 */}
}

// ---------- 狀態 ----------
var settings = Object.assign(
{ audience: "teachers", tone: "warm", length: "medium", strength: "strong", emoji: true, sign: ""},
lsGet(LS_SET, {})
);
var current = null; // {formal, short, source, settings, at}
var user = null;

// ---------- DOM ----------
function $(id) { return document.getElementById(id);}
var inputText = $("inputText"), inputCount = $("inputCount");
var signInput = $("signInput"), extraInput = $("extraInput"), emojiToggle = $("emojiToggle");
var msgBox = $("msgBox"), outputArea = $("outputArea");

function showMsg(text, kind) {
msgBox.textContent = text;
msgBox.className = "msg show " + (kind || "ok");
}
function hideMsg() { msgBox.className = "msg"; msgBox.textContent = "";}

function buildChips(containerId, options, key) {
var box = $(containerId);
box.innerHTML = "";
options.forEach(function (opt) {
var b = document.createElement("button");
b.type = "button";
b.className = "chip";
b.textContent = opt.label;
b.setAttribute("aria-pressed", settings[key] === opt.id? "true": "false");
b.addEventListener("click", function () {
settings[key] = opt.id;
lsSet(LS_SET, settings);
buildChips(containerId, options, key);
});
box.appendChild(b);
});
}
function refreshChips() {
buildChips("audienceChips", AUDIENCES, "audience");
buildChips("toneChips", TONES, "tone");
buildChips("lengthChips", LENGTHS, "length");
buildChips("strengthChips", STRENGTHS, "strength");
}

// ---------- Supabase 登入 ----------
var sb = null;
try {
if (window.supabase && window.APP_CONFIG) {
sb = window.supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY);
}
} catch (e) { sb = null;}

function renderAuth() {
var who = $("whoBox");
if (user && user.email) {
who.textContent = "已登入：" + user.email;
$("loginBtn").hidden = true;
$("logoutBtn").hidden = false;
} else {
who.textContent = "未登入（可看介面與範本）";
$("loginBtn").hidden = false;
$("logoutBtn").hidden = true;
}
}

if (sb) {
sb.auth.getSession().then(function (res) {
user = (res.data && res.data.session && res.data.session.user) || null;
renderAuth();
});
sb.auth.onAuthStateChange(function (_event, session) {
user = (session && session.user) || null;
renderAuth();
// 登入回跳後清掉網址上的 auth 參數，避免累積
if (location.hash.indexOf("access_token")!== -1) {
history.replaceState(null, "", location.pathname + location.search);
}
});
}

$("loginBtn").addEventListener("click", async function () {
if (!sb) { showMsg("登入元件載入失敗，請重新整理再試。", "err"); return;}
var redirectTo = location.origin + location.pathname;
var res = await sb.auth.signInWithOAuth({
provider: "google",
options: { redirectTo: redirectTo, queryParams: { hd: APP_CONFIG.SCHOOL_DOMAIN}},
});
if (res.error) showMsg("登入失敗：" + res.error.message, "err");
});
$("logoutBtn").addEventListener("click", async function () {
if (sb) await sb.auth.signOut();
user = null;
renderAuth();
showMsg("已登出。", "ok");
});

// ---------- 輸出渲染 ----------
function esc(s) {
return String(s || "").replace(/[&<>"']/g, function (c) {
return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c];
});
}

function renderOutputs() {
if (!current) return;
var missingFormal = missingFacts(current.source, current.formal);
var missingShort = missingFacts(current.source, current.short);
function card(key, title, text, missing) {
var warn = missing.length
? '<div class="msg show warn" style="margin:0 0 10px">⚠️ 原文的「' + esc(missing.join("、")) +
"」在這個版本裡找不到，請確認是否被改寫或漏掉。</div>"
: "";
return (
'<div class="out-card">' +
'<div class="out-head"><b>' + title + '</b>' +
'<span class="meta"><span id="count-' + key + '">' + text.length + "</span> 字</span></div>" +
warn +
'<textarea id="out-' + key + '" aria-label="' + title + '">' + esc(text) + "</textarea>" +
'<div class="actions">' +
'<button type="button" class="btn-accent" data-copy="' + key + '">📋 複製這個版本</button>' +
'<button type="button" data-save-tpl="' + key + '">存成範本</button>' +
"</div></div>"
);
}
outputArea.innerHTML =
card("formal", "📄 正式版", current.formal, missingFormal) +
card("short", "⚡ 簡短版", current.short, missingShort);

["formal", "short"].forEach(function (key) {
var ta = $("out-" + key);
ta.addEventListener("input", function () {
current[key] = ta.value;
$("count-" + key).textContent = ta.value.length;
});
});
outputArea.querySelectorAll("[data-copy]").forEach(function (btn) {
btn.addEventListener("click", function () {
copyText($("out-" + btn.getAttribute("data-copy")).value, btn);
});
});
outputArea.querySelectorAll("[data-save-tpl]").forEach(function (btn) {
btn.addEventListener("click", function () {
saveTemplate($("out-" + btn.getAttribute("data-save-tpl")).value);
});
});
}

async function copyText(text, btn) {
var done = function () {
var old = btn.textContent;
btn.textContent = "✅ 已複製，去 LINE 貼上吧";
setTimeout(function () { btn.textContent = old;}, 2200);
};
try {
await navigator.clipboard.writeText(text);
done();
} catch (e) {
var ta = document.createElement("textarea");
ta.value = text;
ta.style.position = "fixed";
ta.style.opacity = "0";
document.body.appendChild(ta);
ta.select();
try { document.execCommand("copy"); done();}
catch (e2) { showMsg("複製失敗，請長按文字手動複製。", "err");}
document.body.removeChild(ta);
}
}

function setCurrent(formal, short, source) {
current = {
formal: formal || "",
short: short || "",
source: source,
settings: Object.assign({}, settings),
at: new Date().toISOString(),
};
renderOutputs();
pushHistory(current);
}

// ---------- AI 潤飾 ----------
$("polishBtn").addEventListener("click", async function () {
hideMsg();
var text = inputText.value.trim();
if (!text) { showMsg("先貼上要說的話，或點下方範本套用。", "warn"); inputText.focus(); return;}
if (!sb) { showMsg("登入元件載入失敗，請重新整理再試。", "err"); return;}
if (!user) {
showMsg("AI 潤飾需要先用學校帳號登入（右上角按鈕）。未登入可以先用「本機快速整理」或範本。", "warn");
return;
}
var btn = $("polishBtn");
btn.disabled = true;
btn.innerHTML = '<span class="spin"></span>AI 潤飾中…';
try {
var res = await sb.functions.invoke("polish-text", {
body: {
text: text,
audience: settings.audience,
tone: settings.tone,
length: settings.length,
strength: settings.strength || "strong",
emoji: emojiToggle.checked,
sign: signInput.value.trim(),
extra: extraInput.value.trim(),
},
});
if (res.error) {
var detail = "";
try {
if (res.error.context && typeof res.error.context.json === "function") {
var body = await res.error.context.json();
detail = body && body.error? body.error: "";
}
} catch (e) { /* 忽略 */}
throw new Error(detail || res.error.message || "AI 潤飾失敗");
}
var data = res.data || {};
if (data.error) throw new Error(data.error);
if (!data.formal &&!data.short) throw new Error("AI 沒有回傳內容，請再試一次。");
setCurrent(data.formal, data.short, text);
showMsg("潤飾完成，檢查一下日期金額人名，沒問題就複製貼到 LINE。", "ok");
} catch (err) {
showMsg("潤飾失敗：" + (err && err.message? err.message: err) + "。可先用「本機快速整理」。", "err");
} finally {
btn.disabled = false;
btn.textContent = "✨ AI 潤飾公告";
}
});

$("localBtn").addEventListener("click", function () {
hideMsg();
var text = inputText.value.trim();
if (!text) { showMsg("先貼上要說的話，或點下方範本套用。", "warn"); inputText.focus(); return;}
var out = localFormat(text, { emoji: emojiToggle.checked, sign: signInput.value.trim()});
setCurrent(out.formal, out.short, text);
showMsg("已用本機快速整理（未經 AI 潤飾），文字內容未改動，只加標題與條列。", "ok");
});

$("exampleBtn").addEventListener("click", function () {
inputText.value =
"明天12/30早上8點晨會在會議室，請各班導師帶班級名冊，討論下週戶外教育分組，預計40分鐘，請準時，無法出席先跟教務處請假";
syncInputCount();
inputText.focus();
});
$("clearBtn").addEventListener("click", function () {
inputText.value = "";
extraInput.value = "";
syncInputCount();
hideMsg();
inputText.focus();
});

function syncInputCount() { inputCount.textContent = inputText.value.length;}
inputText.addEventListener("input", syncInputCount);

signInput.value = settings.sign || "";
emojiToggle.checked = settings.emoji!== false;
signInput.addEventListener("input", function () {
settings.sign = signInput.value.trim();
lsSet(LS_SET, settings);
});
emojiToggle.addEventListener("change", function () {
settings.emoji = emojiToggle.checked;
lsSet(LS_SET, settings);
});

// ---------- 範本 ----------
function renderBuiltin() {
var box = $("builtinTpl");
box.innerHTML = "";
BUILTIN_TEMPLATES.forEach(function (tpl) {
var b = document.createElement("button");
b.type = "button";
b.className = "tpl";
b.innerHTML = "<b>" + esc(tpl.name) + "</b><span>" + esc(tpl.text) + "</span>";
b.addEventListener("click", function () {
inputText.value = tpl.text;
syncInputCount();
hideMsg();
inputText.focus();
inputText.scrollIntoView({ behavior: "smooth", block: "center"});
showMsg("已套用範本，請把裡的內容改成這次的資訊。", "ok");
});
box.appendChild(b);
});
}

function saveTemplate(text) {
var clean = String(text || "").trim();
if (!clean) { showMsg("沒有內容可以存成範本。", "warn"); return;}
var name = window.prompt("範本名稱（例如：晨會通知）", clean.split("\n")[0].slice(0, 20));
if (name === null) return;
name = name.trim() || "未命名範本";
var list = lsGet(LS_TPL, []);
list.unshift({ id: makeId(), name: name, text: clean, at: new Date().toISOString()});
lsSet(LS_TPL, list.slice(0, 50));
renderMyTemplates();
showMsg("已存成範本「" + name + "」（只存這台裝置）。", "ok");
}

function renderMyTemplates() {
var box = $("myTplList");
var list = lsGet(LS_TPL, []);
if (!list.length) {
box.innerHTML = '<p class="hint" style="margin:0">還沒有自存範本。在公告版本按「存成範本」，或把輸入框內容存起來下次套用。</p>';
return;
}
box.innerHTML = "";
list.forEach(function (tpl) {
var div = document.createElement("div");
div.className = "list-item";
div.innerHTML =
'<div class="grow"><b>' + esc(tpl.name) + '</b>' +
'<div class="preview">' + esc(tpl.text) + "</div></div>" +
'<button type="button" class="btn-sm" data-apply>套用</button>' +
'<button type="button" class="btn-sm btn-danger" data-del>刪除</button>';
div.querySelector("[data-apply]").addEventListener("click", function () {
inputText.value = tpl.text;
syncInputCount();
inputText.focus();
inputText.scrollIntoView({ behavior: "smooth", block: "center"});
});
div.querySelector("[data-del]").addEventListener("click", function () {
lsSet(LS_TPL, lsGet(LS_TPL, []).filter(function (t) { return t.id!== tpl.id;}));
renderMyTemplates();
});
box.appendChild(div);
});
}

$("saveInputTplBtn").addEventListener("click", function () {
saveTemplate(inputText.value);
});

// ---------- 歷史 ----------
function pushHistory(entry) {
var list = lsGet(LS_HIS, []);
list.unshift({
id: makeId(),
at: entry.at,
source: entry.source,
formal: entry.formal,
short: entry.short,
settings: entry.settings,
});
lsSet(LS_HIS, list.slice(0, HISTORY_MAX));
renderHistory();
}

function labelOf(options, id) {
var found = options.filter(function (o) { return o.id === id;})[0];
return found? found.label: id;
}

function renderHistory() {
var box = $("historyList");
var list = lsGet(LS_HIS, []);
if (!list.length) {
box.innerHTML = '<p class="hint" style="margin:0">還沒有紀錄。</p>';
return;
}
box.innerHTML = "";
list.forEach(function (h) {
var when = new Date(h.at);
var whenText = isNaN(when)? "":
(when.getMonth() + 1) + "/" + when.getDate() + " " +
String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0");
var div = document.createElement("div");
div.className = "list-item";
div.innerHTML =
'<div class="grow"><b>' + esc((h.formal || h.source || "").split("\n")[0].slice(0, 40)) + "</b>" +
'<div class="meta">' + esc(whenText) + "・" +
esc(labelOf(AUDIENCES, h.settings && h.settings.audience)) + "・" +
esc(labelOf(TONES, h.settings && h.settings.tone)) + "</div>" +
'<div class="preview">' + esc(h.source) + "</div></div>" +
'<button type="button" class="btn-sm" data-load>載入</button>' +
'<button type="button" class="btn-sm btn-danger" data-del>刪除</button>';
div.querySelector("[data-load]").addEventListener("click", function () {
inputText.value = h.source || "";
syncInputCount();
if (h.settings) {
settings = Object.assign(settings, h.settings);
lsSet(LS_SET, settings);
refreshChips();
signInput.value = settings.sign || "";
emojiToggle.checked = settings.emoji!== false;
}
current = {
formal: h.formal || "", short: h.short || "", source: h.source || "",
settings: h.settings || {}, at: h.at,
};
renderOutputs();
outputArea.scrollIntoView({ behavior: "smooth", block: "start"});
});
div.querySelector("[data-del]").addEventListener("click", function () {
lsSet(LS_HIS, lsGet(LS_HIS, []).filter(function (x) { return x.id!== h.id;}));
renderHistory();
});
box.appendChild(div);
});
}

$("clearHistoryBtn").addEventListener("click", function () {
if (!window.confirm("確定清除全部歷史紀錄？")) return;
lsSet(LS_HIS, []);
renderHistory();
});

// ---------- 初始化 ----------
refreshChips();
renderBuiltin();
renderMyTemplates();
renderHistory();
syncInputCount();
renderAuth();

if ("serviceWorker" in navigator) {
navigator.serviceWorker.register("sw.js").catch(function () { /* PWA 註冊失敗不影響使用 */});
}
})();
