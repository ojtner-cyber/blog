function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const PRIORITY_LABEL = { 1: "🔴 높음", 2: "🟡 보통", 3: "⚪ 낮음" };
const STATUSES = ["아이디어", "초안생성됨", "검수완료", "발행완료"];

async function loadKeywords() {
  const res = await fetch("/api/keywords");
  const keywords = await res.json();

  const byStatus = { 아이디어: [], 초안생성됨: [], 검수완료: [], 발행완료: [] };
  keywords.forEach((kw) => byStatus[kw.status]?.push(kw));

  STATUSES.forEach((status) => {
    document.getElementById(`count-${status}`).textContent = byStatus[status].length;
    const col = document.getElementById(`col-${status}`);
    if (byStatus[status].length === 0) {
      col.innerHTML = `<p class="empty">비어있어요</p>`;
      return;
    }
    col.innerHTML = byStatus[status].map((kw) => renderCard(kw)).join("");
  });

  // 버튼 이벤트 바인딩
  document.querySelectorAll("[data-generate]").forEach((btn) => {
    btn.addEventListener("click", () => generateForKeyword(btn.dataset.generate));
  });
  document.querySelectorAll("[data-delete]").forEach((btn) => {
    btn.addEventListener("click", () => deleteKeyword(btn.dataset.delete));
  });
  document.querySelectorAll("[data-schedule]").forEach((btn) => {
    btn.addEventListener("click", () => scheduleKeyword(btn.dataset.schedule));
  });
}

function renderCard(kw) {
  const scheduleTag = kw.scheduledDate
    ? `<span class="kanban-tag schedule">📅 ${kw.scheduledDate}</span>`
    : "";
  const categoryTag = kw.category ? `<span class="kanban-tag">${escapeHtml(kw.category)}</span>` : "";

  let actionBtn = "";
  if (kw.status === "아이디어") {
    actionBtn = `<button class="secondary kanban-action" data-generate="${kw.id}">초안 생성</button>`;
  } else if (kw.status === "초안생성됨") {
    actionBtn = `<a href="/drafts" class="link-btn" style="margin:0;">초안 관리에서 검수 →</a>`;
  }

  return `
    <div class="kanban-card">
      <div class="kanban-card-title">${escapeHtml(kw.keyword)}</div>
      <div class="kanban-tags">
        ${categoryTag}
        <span class="kanban-tag priority">${PRIORITY_LABEL[kw.priority]}</span>
        ${scheduleTag}
      </div>
      <div class="kanban-card-actions">
        ${actionBtn}
        <button class="secondary kanban-action" data-schedule="${kw.id}">📅 날짜</button>
        <button class="danger kanban-action" data-delete="${kw.id}">삭제</button>
      </div>
    </div>`;
}

document.getElementById("addKeywordBtn").addEventListener("click", async () => {
  const keyword = document.getElementById("newKeyword").value.trim();
  const category = document.getElementById("newCategory").value.trim();
  const priority = document.getElementById("newPriority").value;
  if (!keyword) return;

  await fetch("/api/keywords", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keyword, category, priority }),
  });
  document.getElementById("newKeyword").value = "";
  document.getElementById("newCategory").value = "";
  await loadKeywords();
});

async function generateForKeyword(id) {
  const btn = document.querySelector(`[data-generate="${id}"]`);
  if (btn) { btn.disabled = true; btn.textContent = "생성 중..."; }
  const res = await fetch(`/api/keywords/${id}/generate`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "생성 실패");
  } else if (data.draft.status === "실패") {
    alert("초안 생성 실패: " + data.draft.error);
  }
  await loadKeywords();
}

async function deleteKeyword(id) {
  if (!confirm("이 키워드를 삭제할까요? (연결된 초안은 삭제되지 않아요)")) return;
  await fetch(`/api/keywords/${id}`, { method: "DELETE" });
  await loadKeywords();
}

async function scheduleKeyword(id) {
  const date = prompt("발행 예정일을 입력하세요 (YYYY-MM-DD), 취소하려면 비워두세요:");
  if (date === null) return;
  await fetch(`/api/keywords/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scheduledDate: date.trim() || null }),
  });
  await loadKeywords();
}

document.getElementById("logoutLink").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/logout", { method: "POST" });
  window.location.href = "/login";
});

loadKeywords();
