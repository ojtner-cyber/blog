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
const ENV_PATH = path.join(__dirname, ".env");

for (const dir of [DATA_DIR, DRAFTS_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
if (!fs.existsSync(DRAFTS_JSON)) fs.writeFileSync(DRAFTS_JSON, "[]", "utf-8");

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

// ---------- 유틸 ----------
function loadDrafts() {
  return JSON.parse(fs.readFileSync(DRAFTS_JSON, "utf-8"));
}
function saveDrafts(drafts) {
  fs.writeFileSync(DRAFTS_JSON, JSON.stringify(drafts, null, 2), "utf-8");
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

async function callClaude(apiKey, keyword, context) {
  const contextLine = context ? `\n\n[추가 참고사항] ${context}` : "";
  const userPrompt = `키워드: ${keyword}\n이 키워드로 검색할 사람이 가장 궁금해할 내용을 중심으로 블로그 초안을 작성해주세요.${contextLine}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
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

  for (const keyword of keywords) {
    const now = new Date();
    const id = crypto.randomUUID();
    let status = "성공";
    let content = "";
    let errorMsg = "";
    try {
      content = await callClaude(apiKey, keyword, context || "");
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
