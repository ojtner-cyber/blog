const keyStatusEl = document.getElementById("keyStatus");
const apiKeyInput = document.getElementById("apiKeyInput");
const saveKeyBtn = document.getElementById("saveKeyBtn");

const keywordsInput = document.getElementById("keywordsInput");
const contextInput = document.getElementById("contextInput");
const generateBtn = document.getElementById("generateBtn");
const generateStatus = document.getElementById("generateStatus");

const draftListEl = document.getElementById("draftList");

const modalOverlay = document.getElementById("modalOverlay");
const modalTitle = document.getElementById("modalTitle");
const modalContent = document.getElementById("modalContent");
const modalReviewed = document.getElementById("modalReviewed");
const closeModalBtn = document.getElementById("closeModalBtn");
const modalSaveBtn = document.getElementById("modalSaveBtn");
const modalDownloadBtn = document.getElementById("modalDownloadBtn");
const modalDeleteBtn = document.getElementById("modalDeleteBtn");
const modalPublishBtn = document.getElementById("modalPublishBtn");

let currentDraftId = null;

async function refreshStatus() {
  const res = await fetch("/api/status");
  const data = await res.json();
  if (data.hasKey) {
    keyStatusEl.textContent = `✅ 키 설정됨 (${data.maskedKey})`;
    keyStatusEl.className = "key-status ok";
  } else {
    keyStatusEl.textContent = "⚠️ 키가 설정되어 있지 않습니다. 아래에 입력 후 저장하세요.";
    keyStatusEl.className = "key-status missing";
  }
}

saveKeyBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) return;
  saveKeyBtn.disabled = true;
  try {
    const res = await fetch("/api/key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "저장 실패");
    } else {
      apiKeyInput.value = "";
      await refreshStatus();
      alert("키가 저장되었습니다.");
    }
  } finally {
    saveKeyBtn.disabled = false;
  }
});

function badgeHtml(draft) {
  const statusBadge =
    draft.status === "성공"
      ? `<span class="badge success">생성완료</span>`
      : `<span class="badge fail">실패</span>`;
  const reviewBadge =
    draft.reviewStatus === "검수완료"
      ? `<span class="badge reviewed">검수완료</span>`
      : "";
  const publishedBadge = draft.publishedAt
    ? `<span class="badge published">발행완료</span>`
    : "";
  return statusBadge + reviewBadge + publishedBadge;
}

async function loadDrafts() {
  const res = await fetch("/api/drafts");
  const drafts = await res.json();
  if (drafts.length === 0) {
    draftListEl.innerHTML = `<p class="empty">아직 생성된 초안이 없어요.</p>`;
    return;
  }
  draftListEl.innerHTML = drafts
    .map(
      (d) => `
      <div class="draft-item" data-id="${d.id}">
        <div>
          <div class="kw">${escapeHtml(d.keyword)}</div>
          <div class="meta">${new Date(d.createdAt).toLocaleString("ko-KR")}</div>
        </div>
        <div>${badgeHtml(d)}</div>
      </div>`
    )
    .join("");

  draftListEl.querySelectorAll(".draft-item").forEach((el) => {
    el.addEventListener("click", () => openModal(el.dataset.id));
  });
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

generateBtn.addEventListener("click", async () => {
  const keywords = keywordsInput.value
    .split("\n")
    .map((k) => k.trim())
    .filter(Boolean);
  if (keywords.length === 0) {
    generateStatus.textContent = "키워드를 한 줄에 하나씩 입력해주세요.";
    return;
  }
  generateBtn.disabled = true;
  generateStatus.textContent = `${keywords.length}개 키워드 생성 중... (시간이 좀 걸릴 수 있어요)`;

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keywords, context: contextInput.value.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      generateStatus.textContent = `오류: ${data.error}`;
    } else {
      const successCount = data.results.filter((r) => r.status === "성공").length;
      generateStatus.textContent = `완료: ${successCount}/${data.results.length}개 성공`;
      keywordsInput.value = "";
      await loadDrafts();
    }
  } catch (e) {
    generateStatus.textContent = `오류: ${e.message}`;
  } finally {
    generateBtn.disabled = false;
  }
});

async function openModal(id) {
  const res = await fetch(`/api/drafts/${id}`);
  if (!res.ok) return;
  const draft = await res.json();
  currentDraftId = draft.id;
  modalTitle.textContent = draft.keyword;
  modalContent.value = draft.status === "성공" ? draft.content : `(생성 실패: ${draft.error})`;
  modalReviewed.checked = draft.reviewStatus === "검수완료";
  modalOverlay.classList.remove("hidden");
}

function closeModal() {
  modalOverlay.classList.add("hidden");
  currentDraftId = null;
}
closeModalBtn.addEventListener("click", closeModal);
modalOverlay.addEventListener("click", (e) => {
  if (e.target === modalOverlay) closeModal();
});

modalSaveBtn.addEventListener("click", async () => {
  if (!currentDraftId) return;
  await fetch(`/api/drafts/${currentDraftId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      content: modalContent.value,
      reviewStatus: modalReviewed.checked ? "검수완료" : "검수전",
    }),
  });
  await loadDrafts();
  closeModal();
});

modalDownloadBtn.addEventListener("click", () => {
  if (!currentDraftId) return;
  window.location.href = `/api/drafts/${currentDraftId}/download`;
});

modalDeleteBtn.addEventListener("click", async () => {
  if (!currentDraftId) return;
  if (!confirm("이 초안을 삭제할까요?")) return;
  await fetch(`/api/drafts/${currentDraftId}`, { method: "DELETE" });
  await loadDrafts();
  closeModal();
});

modalPublishBtn.addEventListener("click", async () => {
  if (!currentDraftId) return;
  const res = await fetch(`/api/drafts/${currentDraftId}/publish`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) {
    alert(data.error || "처리 실패");
    return;
  }
  if (data.warning) alert(data.warning);
  await loadDrafts();
  closeModal();
});

document.getElementById("logoutLink").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/logout", { method: "POST" });
  window.location.href = "/login";
});

// ---------- 참고 블로그 스타일 ----------
const referenceUrlInput = document.getElementById("referenceUrlInput");
const analyzeStyleBtn = document.getElementById("analyzeStyleBtn");
const referenceStyleBox = document.getElementById("referenceStyleBox");

function renderStyleBox(data) {
  if (data && data.referenceStyle) {
    referenceStyleBox.innerHTML = `
      <div class="style-summary">
        <strong>현재 참고 중:</strong> ${escapeHtml(data.referenceUrl)}<br/>
        ${escapeHtml(data.referenceStyle)}
      </div>
      <button class="secondary" id="clearStyleBtn" style="margin-top:8px;">참고 스타일 해제</button>
    `;
    document.getElementById("clearStyleBtn").addEventListener("click", async () => {
      await fetch("/api/reference-style", { method: "DELETE" });
      referenceUrlInput.value = "";
      renderStyleBox(null);
    });
  } else {
    referenceStyleBox.innerHTML = "";
  }
}

async function loadReferenceStyle() {
  const res = await fetch("/api/reference-style");
  const data = await res.json();
  renderStyleBox(data.referenceStyle ? data : null);
}

analyzeStyleBtn.addEventListener("click", async () => {
  const url = referenceUrlInput.value.trim();
  if (!url) return;
  analyzeStyleBtn.disabled = true;
  analyzeStyleBtn.textContent = "분석 중...";
  try {
    const res = await fetch("/api/reference-style", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "분석 실패");
    } else {
      renderStyleBox(data);
    }
  } finally {
    analyzeStyleBtn.disabled = false;
    analyzeStyleBtn.textContent = "스타일 분석";
  }
});

refreshStatus();
loadDrafts();
loadReferenceStyle();
