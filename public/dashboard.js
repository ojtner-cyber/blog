function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function updateSignal(todayPublished) {
  const marker = document.getElementById("signalMarker");
  const statusBox = document.getElementById("signalStatus");
  const statusText = document.getElementById("signalText");

  // 0~6+ 구간을 0~100% 위치로 환산 (6 이상은 끝에 고정)
  const pct = Math.min(todayPublished, 6) / 6 * 100;
  marker.style.left = pct + "%";

  let level = "safe";
  let text = "";
  if (todayPublished === 0) {
    text = "오늘 아직 발행 안 함 — 안전";
    level = "safe";
  } else if (todayPublished <= 3) {
    text = `오늘 ${todayPublished}개 발행 — 안전 구간이에요`;
    level = "safe";
  } else if (todayPublished <= 5) {
    text = `오늘 ${todayPublished}개 발행 — 주의, 오늘은 여기서 멈추는 게 좋아요`;
    level = "caution";
  } else {
    text = `오늘 ${todayPublished}개 발행 — 위험, 어뷰징 탐지 가능성이 커요`;
    level = "risk";
  }

  statusBox.className = "signal-status " + level;
  statusText.textContent = text;
}

async function loadSummary() {
  const res = await fetch("/api/dashboard-summary");
  if (!res.ok) return;
  const data = await res.json();

  document.getElementById("sumThisMonth").textContent = data.thisMonthPublished;
  document.getElementById("sumPending").textContent = data.pendingReview;
  document.getElementById("sumToday").textContent = data.todayPublished;
  document.getElementById("sumTotal").textContent = data.totalDrafts;

  const todayCard = document.getElementById("sumTodayCard");
  if (data.todayOverLimit) todayCard.classList.add("over-limit");

  updateSignal(data.todayPublished);

  const recentList = document.getElementById("recentList");
  if (data.recent.length === 0) {
    recentList.innerHTML = `<p class="empty">아직 활동이 없어요. 초안 관리에서 첫 초안을 만들어보세요.</p>`;
    return;
  }
  recentList.innerHTML = `<div class="rank-list">` + data.recent
    .map((d, i) => {
      const badges = [
        d.status === "성공"
          ? `<span class="badge success">생성완료</span>`
          : `<span class="badge fail">실패</span>`,
        d.reviewStatus === "검수완료" ? `<span class="badge reviewed">검수완료</span>` : "",
        d.published ? `<span class="badge published">발행완료</span>` : "",
      ].join("");
      return `
        <div class="rank-item">
          <div class="rank-num">${i + 1}</div>
          <div class="rank-body">
            <div class="rank-title">${escapeHtml(d.keyword)}</div>
            <div class="rank-meta">${new Date(d.createdAt).toLocaleString("ko-KR")}</div>
          </div>
          <div>${badges}</div>
        </div>`;
    })
    .join("") + `</div>`;
}

document.getElementById("logoutLink").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/logout", { method: "POST" });
  window.location.href = "/login";
});

loadSummary();
