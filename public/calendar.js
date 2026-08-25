function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

let viewYear, viewMonth; // viewMonth: 0-based

function initMonth() {
  const now = new Date();
  viewYear = now.getFullYear();
  viewMonth = now.getMonth();
}

async function render() {
  const [keywordsRes, draftsRes] = await Promise.all([fetch("/api/keywords"), fetch("/api/drafts")]);
  const keywords = await keywordsRes.json();
  const drafts = await draftsRes.json();

  document.getElementById("monthLabel").textContent = `${viewYear}년 ${viewMonth + 1}월`;

  const firstDay = new Date(viewYear, viewMonth, 1);
  const lastDay = new Date(viewYear, viewMonth + 1, 0);
  const startWeekday = firstDay.getDay();
  const daysInMonth = lastDay.getDate();

  // 날짜별로 예정/발행 항목 묶기
  const byDate = {};
  const pad = (n) => String(n).padStart(2, "0");
  const key = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;

  keywords.forEach((kw) => {
    if (kw.scheduledDate) {
      (byDate[kw.scheduledDate] ??= { planned: [], published: [] }).planned.push(kw);
    }
  });
  drafts.forEach((d) => {
    if (d.publishedAt) {
      const dt = new Date(d.publishedAt);
      const k = key(dt.getFullYear(), dt.getMonth(), dt.getDate());
      (byDate[k] ??= { planned: [], published: [] }).published.push(d);
    }
  });

  const cells = [];
  const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
  WEEKDAYS.forEach((w, i) => {
    cells.push(`<div class="calendar-weekday ${i === 0 ? "sun" : ""} ${i === 6 ? "sat" : ""}">${w}</div>`);
  });
  for (let i = 0; i < startWeekday; i++) cells.push(`<div class="calendar-cell empty"></div>`);

  for (let d = 1; d <= daysInMonth; d++) {
    const k = key(viewYear, viewMonth, d);
    const entry = byDate[k] || { planned: [], published: [] };
    const publishedCount = entry.published.length;
    const overLimit = publishedCount > 3;

    const items = [
      ...entry.published.map((dr) => `<div class="cal-item published" title="${escapeHtml(dr.keyword)}">✅ ${escapeHtml(dr.keyword)}</div>`),
      ...entry.planned.map((kw) => `<div class="cal-item planned" title="${escapeHtml(kw.keyword)}">📅 ${escapeHtml(kw.keyword)}</div>`),
    ].join("");

    cells.push(`
      <div class="calendar-cell ${overLimit ? "over-limit" : ""}">
        <div class="calendar-date">${d}</div>
        <div class="calendar-items">${items}</div>
      </div>`);
  }

  document.getElementById("calendarGrid").innerHTML = cells.join("");

  // 백로그 (날짜 미지정, 발행 안 된 것)
  const backlog = keywords.filter((kw) => !kw.scheduledDate && kw.status !== "발행완료");
  const backlogEl = document.getElementById("backlogList");
  if (backlog.length === 0) {
    backlogEl.innerHTML = `<p class="empty">백로그가 비어있어요.</p>`;
  } else {
    backlogEl.innerHTML = backlog
      .map(
        (kw) => `
      <div class="draft-item" style="cursor:default;">
        <div>
          <div class="kw">${escapeHtml(kw.keyword)}</div>
          <div class="meta">${kw.status}</div>
        </div>
        <a href="/keywords" class="link-btn" style="margin:0;">키워드 뱅크에서 날짜 지정 →</a>
      </div>`
      )
      .join("");
  }
}

document.getElementById("prevMonthBtn").addEventListener("click", () => {
  viewMonth--;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  render();
});
document.getElementById("nextMonthBtn").addEventListener("click", () => {
  viewMonth++;
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  render();
});

document.getElementById("logoutLink").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/logout", { method: "POST" });
  window.location.href = "/login";
});

initMonth();
render();
