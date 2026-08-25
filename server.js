const express = require("express");
const session = require("express-session");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 3300;
const APP_PASSWORD = process.env.APP_PASSWORD || ""; // 비어있으면 로그인 없이 오픈 (로컬 개발용)

const DATA_DIR = path.join(__dirname, "data");
const DRAFTS_DIR = path.join(__dirname, "drafts");
const DRAFTS_JSON = path.join(DATA_DIR, "drafts.json");
const KEYWORDS_JSON = path.join(DATA_DIR, "keywords.json");
const SETTINGS_JSON = path.join(DATA_DIR, "settings.json");
const ENV_PATH = path.join(__dirname, ".env");

for (const dir of [DATA_DIR, DRAFTS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
if (!fs.existsSync(DRAFTS_JSON)) fs.writeFileSync(DRAFTS_JSON, "[]", "utf-8");
if (!fs.existsSync(KEYWORDS_JSON)) fs.writeFileSync(KEYWORDS_JSON, "[]", "utf-8");
if (!fs.existsSync(SETTINGS_JSON)) fs.writeFileSync(SETTINGS_JSON, JSON.stringify({ referenceUrl: "", referenceStyle: "" }), "utf-8");

app.use(express.json({ limit: "2mb" }));
app.set("trust proxy", 1); // Railway 등 프록시 뒤에서 secure 쿠키 동작하도록
app.use(
  session({
    secret: process.env.SESSION_SECRET || "naver-blog-webapp-local-secret",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 }, // 7일
  })
);

// 로그인 여부와 무관하게 필요한 정적 파일(로그인 페이지 등)
app.use(express.static(path.join(__dirname, "public"), { index: false }));

function requireAuthPage(req, res, next) {
  if (!APP_PASSWORD || req.session.authed) return next();
  res.redirect("/login");
}
function requireAuthApi(req, res, next) {
  if (!APP_PASSWORD || req.session.authed) return next();
  res.status(401).json({ error: "로그인이 필요합니다." });
}

app.get("/login", (req, res) => {
  if (!APP_PASSWORD || req.session.authed) return res.redirect("/");
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

app.post("/login", (req, res) => {
  const { password } = req.body || {};
  if (APP_PASSWORD && password === APP_PASSWORD) {
    req.session.authed = true;
    return res.json({ ok: true });
  }
  res.status(401).json({ error: "비밀번호가 틀렸습니다." });
});

app.post("/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/", requireAuthPage, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "dashboard.html"));
});

app.get("/drafts", requireAuthPage, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "drafts.html"));
});

app.get("/keywords", requireAuthPage, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "keywords.html"));
});

app.get("/calendar", requireAuthPage, (req, res) => {
  res.sendFile(path.join(__dirname, "public", "calendar.html"));
});

// ---------- 유틸 ----------

function loadDrafts() {
  return JSON.parse(fs.readFileSync(DRAFTS_JSON, "utf-8"));
}
function saveDrafts(drafts) {
  fs.writeFileSync(DRAFTS_JSON, JSON.stringify(drafts, null, 2), "utf-8");
}
function loadKeywords() {
  return JSON.parse(fs.readFileSync(KEYWORDS_JSON, "utf-8"));
}
function saveKeywords(keywords) {
  fs.writeFileSync(KEYWORDS_JSON, JSON.stringify(keywords, null, 2), "utf-8");
}
function loadSettings() {
  return JSON.parse(fs.readFileSync(SETTINGS_JSON, "utf-8"));
}
function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_JSON, JSON.stringify(settings, null, 2), "utf-8");
}
function maskKey(key) {
  if (!key || key.length < 10) return null;
  return key.slice(0, 11) + "..." + key.slice(-4);
}
function sanitizeFilename(text) {
  return text.replace(/[\\/:*?"<>|]/g, "").trim().slice(0, 40);
}

const SYSTEM_PROMPT = `당신은 네이버 블로그 SEO에 정통한 한국어 콘텐츠 작가입니다.
아래 원칙을 반드시 지켜 블로그 초안을 작성하세요.

[네이버 SEO/저품질 회피 원칙]
- 제목은 25자 이내, 핵심 키워드를 앞부분에 배치
- 서론 없이 첫 문단에서 바로 핵심 답변/결론 제시 (네이버 AI 브리핑 인용 대응)
- 본문은 반드시 소제목(##)으로 구조화하고, 가능하면 체크리스트나 비교표를 포함
- 다른 글의 복붙처럼 보이는 뻔한 표현, 과도한 키워드 반복 금지
- 상업성 표현(구매 유도, 광고 문구)은 최소화 — 정보 제공이 90%, 홍보는 10% 이하
- 사실 확인이 어려운 수치나 의학적/법적 단정은 피하고, 확실하지 않으면 일반적 조언 수준으로 서술
- 글 말미에 FAQ 2~3개를 포함
- [작성자 경험 추가 필요] 라는 표시를 본문 중 1~2곳에 남겨서, 실제 발행 전 사람이 자기 경험을 채워 넣도록 유도

[출력 형식]
마크다운으로 작성하고, 다음 구조를 따르세요:
# (제목)
(핵심 답변 첫 문단)
## 소제목1
## 소제목2
...
## 자주 묻는 질문
- Q:
  A:`;

async function callClaude(apiKey, keyword, context, referenceStyle) {
  const contextLine = context ? `\n\n[추가 참고사항] ${context}` : "";
  const styleLine = referenceStyle
    ? `\n\n[참고 문체] 아래는 참고하고 싶은 블로그의 문체 특징 요약입니다. 내용을 베끼지 말고 말투·구성 스타일만 참고해서 써주세요:\n${referenceStyle}`
    : "";
  const userPrompt = `키워드: ${keyword}\n이 키워드로 검색할 사람이 가장 궁금해할 내용을 중심으로 블로그 초안을 작성해주세요.${contextLine}${styleLine}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5",
      max_tokens: 2000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

// ---------- 아래 API 라우트는 모두 로그인 필요 ----------
app.use("/api", requireAuthApi);

// ---------- API 키 관리 ----------
app.get("/api/status", (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY || "";
  res.json({ hasKey: !!key, maskedKey: maskKey(key) });
});

app.post("/api/key", (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey || !apiKey.trim()) {
    return res.status(400).json({ error: "키를 입력해주세요." });
  }
  const trimmed = apiKey.trim();
  if (!trimmed.startsWith("sk-ant-")) {
    return res.status(400).json({ error: "sk-ant-로 시작하는 키가 아닙니다. 콘솔에서 정확히 복사했는지 확인해주세요." });
  }
  // 주의: Railway 등 배포 환경은 재배포 시 파일시스템이 초기화되어 .env가 사라집니다.
  // 배포 환경에서는 이 화면 대신 Railway 대시보드 Variables에 ANTHROPIC_API_KEY를 등록하세요.
  // 이 저장 방식은 로컬 실행 시에만 영구적으로 유지됩니다.
  fs.writeFileSync(ENV_PATH, `ANTHROPIC_API_KEY=${trimmed}\n`, "utf-8");
  process.env.ANTHROPIC_API_KEY = trimmed;
  res.json({ ok: true, maskedKey: maskKey(trimmed) });
});

// ---------- 초안 생성 ----------
app.post("/api/generate", async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(400).json({ error: "API 키가 설정되어 있지 않습니다." });

  let { keywords, context } = req.body;
  if (!Array.isArray(keywords)) keywords = [];
  keywords = [...new Set(keywords.map((k) => String(k).trim()).filter(Boolean))];
  if (keywords.length === 0) return res.status(400).json({ error: "키워드가 없습니다." });

  const drafts = loadDrafts();
  const results = [];
  const settings = loadSettings();

  for (const keyword of keywords) {
    const now = new Date();
    const id = crypto.randomUUID();
    let status = "성공";
    let content = "";
    let errorMsg = "";
    try {
      content = await callClaude(apiKey, keyword, context || "", settings.referenceStyle || "");
    } catch (e) {
      status = "실패";
      errorMsg = e.message;
    }

    const record = {
      id,
      keyword,
      content,
      status, // 성공 | 실패
      reviewStatus: "검수전", // 검수전 | 검수완료
      createdAt: now.toISOString(),
      error: errorMsg,
    };
    drafts.unshift(record);
    results.push(record);

    if (status === "성공") {
      const filename = `${now.toISOString().slice(0, 10).replace(/-/g, "")}_${sanitizeFilename(keyword)}.md`;
      fs.writeFileSync(path.join(DRAFTS_DIR, filename), content, "utf-8");
    }
  }

  saveDrafts(drafts);
  res.json({ results });
});

// ---------- 초안 목록/조회/수정/삭제 ----------
app.get("/api/drafts", (req, res) => {
  const drafts = loadDrafts();
  res.json(drafts);
});

app.get("/api/drafts/:id", (req, res) => {
  const draft = loadDrafts().find((d) => d.id === req.params.id);
  if (!draft) return res.status(404).json({ error: "찾을 수 없습니다." });
  res.json(draft);
});

app.put("/api/drafts/:id", (req, res) => {
  const drafts = loadDrafts();
  const idx = drafts.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "찾을 수 없습니다." });

  const { content, reviewStatus } = req.body;
  if (typeof content === "string") drafts[idx].content = content;
  if (reviewStatus) drafts[idx].reviewStatus = reviewStatus;
  saveDrafts(drafts);
  res.json(drafts[idx]);
});

app.delete("/api/drafts/:id", (req, res) => {
  let drafts = loadDrafts();
  drafts = drafts.filter((d) => d.id !== req.params.id);
  saveDrafts(drafts);
  res.json({ ok: true });
});

app.post("/api/drafts/:id/publish", (req, res) => {
  const drafts = loadDrafts();
  const idx = drafts.findIndex((d) => d.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "찾을 수 없습니다." });

  const now = new Date();
  drafts[idx].publishedAt = now.toISOString();
  saveDrafts(drafts);

  // 오늘 발행 개수 계산 (어뷰징 방지 안내용)
  const todayStr = now.toISOString().slice(0, 10);
  const todayCount = drafts.filter(
    (d) => d.publishedAt && d.publishedAt.slice(0, 10) === todayStr
  ).length;

  const result = { ok: true, draft: drafts[idx] };
  if (todayCount > 3) {
    result.warning = `오늘 이미 ${todayCount}개를 발행 표시했어요. 네이버는 하루 1~3개 발행이 안전합니다.`;
  }
  res.json(result);
});

// ---------- 참고 블로그 스타일 학습 ----------
function stripHtmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

app.get("/api/reference-style", (req, res) => {
  const settings = loadSettings();
  res.json({ referenceUrl: settings.referenceUrl || "", referenceStyle: settings.referenceStyle || "" });
});

app.delete("/api/reference-style", (req, res) => {
  saveSettings({ referenceUrl: "", referenceStyle: "" });
  res.json({ ok: true });
});

app.post("/api/reference-style", async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(400).json({ error: "API 키가 먼저 설정되어 있어야 해요." });

  const { url } = req.body;
  if (!url || !/^https?:\/\//.test(url)) {
    return res.status(400).json({ error: "올바른 블로그 글 주소(URL)를 입력해주세요." });
  }

  let pageText;
  try {
    const pageRes = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
    });
    if (!pageRes.ok) throw new Error(`페이지 응답 오류 (${pageRes.status})`);
    const html = await pageRes.text();
    pageText = stripHtmlToText(html).slice(0, 6000);
    if (pageText.length < 100) throw new Error("본문을 충분히 읽지 못했어요.");
  } catch (e) {
    return res.status(400).json({ error: `페이지를 가져오지 못했어요: ${e.message}` });
  }

  try {
    const analysisRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 400,
        system:
          "당신은 글쓰기 스타일 분석가입니다. 주어진 블로그 글 텍스트에서 문체적 특징만 뽑아 한국어로 200자 내외로 요약하세요. " +
          "말투(존댓말/반말, 친근함 정도), 문장 길이 경향, 이모지·기호 사용 여부, 소제목·목록 활용 패턴, 도입부를 여는 방식만 서술하세요. " +
          "절대 원문 문장을 그대로 인용하거나 옮기지 마세요. 특징 요약만 출력하고 다른 말은 하지 마세요.",
        messages: [{ role: "user", content: pageText }],
      }),
    });
    const data = await analysisRes.json();
    if (!analysisRes.ok) throw new Error(data?.error?.message || "분석 실패");
    const styleText = data.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();

    saveSettings({ referenceUrl: url, referenceStyle: styleText });
    res.json({ referenceUrl: url, referenceStyle: styleText });
  } catch (e) {
    res.status(500).json({ error: `스타일 분석 중 오류: ${e.message}` });
  }
});

// ---------- 키워드 뱅크 ----------
function computeKeywordStatus(kw, drafts) {
  if (!kw.linkedDraftId) return "아이디어";
  const draft = drafts.find((d) => d.id === kw.linkedDraftId);
  if (!draft) return "아이디어";
  if (draft.publishedAt) return "발행완료";
  if (draft.reviewStatus === "검수완료") return "검수완료";
  return "초안생성됨";
}

app.get("/api/keywords", (req, res) => {
  const keywords = loadKeywords();
  const drafts = loadDrafts();
  const enriched = keywords.map((kw) => ({
    ...kw,
    status: computeKeywordStatus(kw, drafts),
  }));
  res.json(enriched);
});

app.post("/api/keywords", (req, res) => {
  const { keyword, category, priority } = req.body;
  if (!keyword || !keyword.trim()) return res.status(400).json({ error: "키워드를 입력해주세요." });

  const keywords = loadKeywords();
  const record = {
    id: crypto.randomUUID(),
    keyword: keyword.trim(),
    category: (category || "").trim(),
    priority: [1, 2, 3].includes(Number(priority)) ? Number(priority) : 2,
    scheduledDate: null,
    linkedDraftId: null,
    createdAt: new Date().toISOString(),
  };
  keywords.unshift(record);
  saveKeywords(keywords);
  res.json(record);
});

app.put("/api/keywords/:id", (req, res) => {
  const keywords = loadKeywords();
  const idx = keywords.findIndex((k) => k.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "찾을 수 없습니다." });

  const { keyword, category, priority, scheduledDate } = req.body;
  if (typeof keyword === "string" && keyword.trim()) keywords[idx].keyword = keyword.trim();
  if (typeof category === "string") keywords[idx].category = category.trim();
  if ([1, 2, 3].includes(Number(priority))) keywords[idx].priority = Number(priority);
  if (scheduledDate === null || typeof scheduledDate === "string") keywords[idx].scheduledDate = scheduledDate || null;

  saveKeywords(keywords);
  res.json(keywords[idx]);
});

app.delete("/api/keywords/:id", (req, res) => {
  let keywords = loadKeywords();
  keywords = keywords.filter((k) => k.id !== req.params.id);
  saveKeywords(keywords);
  res.json({ ok: true });
});

app.post("/api/keywords/:id/generate", async (req, res) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(400).json({ error: "API 키가 설정되어 있지 않습니다." });

  const keywords = loadKeywords();
  const kwIdx = keywords.findIndex((k) => k.id === req.params.id);
  if (kwIdx === -1) return res.status(404).json({ error: "찾을 수 없습니다." });
  const kw = keywords[kwIdx];

  const settings = loadSettings();
  const drafts = loadDrafts();
  const now = new Date();
  let status = "성공";
  let content = "";
  let errorMsg = "";
  try {
    content = await callClaude(apiKey, kw.keyword, req.body?.context || "", settings.referenceStyle || "");
  } catch (e) {
    status = "실패";
    errorMsg = e.message;
  }

  const draft = {
    id: crypto.randomUUID(),
    keyword: kw.keyword,
    content,
    status,
    reviewStatus: "검수전",
    createdAt: now.toISOString(),
    error: errorMsg,
  };
  drafts.unshift(draft);
  saveDrafts(drafts);

  if (status === "성공") {
    kw.linkedDraftId = draft.id;
    saveKeywords(keywords);
    const filename = `${now.toISOString().slice(0, 10).replace(/-/g, "")}_${sanitizeFilename(kw.keyword)}.md`;
    fs.writeFileSync(path.join(DRAFTS_DIR, filename), content, "utf-8");
  }

  res.json({ draft, keyword: { ...kw, status: computeKeywordStatus(kw, drafts) } });
});

app.get("/api/dashboard-summary", (req, res) => {
  const drafts = loadDrafts();
  const now = new Date();
  const thisMonth = now.toISOString().slice(0, 7); // YYYY-MM
  const todayStr = now.toISOString().slice(0, 10);

  const thisMonthPublished = drafts.filter(
    (d) => d.publishedAt && d.publishedAt.slice(0, 7) === thisMonth
  ).length;
  const todayPublished = drafts.filter(
    (d) => d.publishedAt && d.publishedAt.slice(0, 10) === todayStr
  ).length;
  const pendingReview = drafts.filter(
    (d) => d.status === "성공" && d.reviewStatus !== "검수완료" && !d.publishedAt
  ).length;
  const recent = drafts.slice(0, 5).map((d) => ({
    id: d.id,
    keyword: d.keyword,
    status: d.status,
    reviewStatus: d.reviewStatus,
    published: !!d.publishedAt,
    createdAt: d.createdAt,
  }));

  res.json({
    thisMonthPublished,
    todayPublished,
    todayOverLimit: todayPublished > 3,
    pendingReview,
    totalDrafts: drafts.length,
    recent,
  });
});

app.get("/api/drafts/:id/download", (req, res) => {
  const draft = loadDrafts().find((d) => d.id === req.params.id);
  if (!draft) return res.status(404).send("찾을 수 없습니다.");
  const filename = `${sanitizeFilename(draft.keyword)}.md`;
  res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
  res.setHeader("Content-Type", "text/markdown; charset=utf-8");
  res.send(draft.content);
});

app.listen(PORT, () => {
  console.log(`네이버 블로그 초안 생성기 실행 중: http://localhost:${PORT}`);
});
