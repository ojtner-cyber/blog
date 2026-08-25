function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function loadSummary() {
  const res = await fetch("/api/dashboard-summary");
  if (!res.ok) return;
  const data = await res.json();

  document.getElementById("sumThisMonth").textContent = data.thisMonthPublished;
  document.getElementById("sumPending").textContent = data.pendingReview;
  document.getElementById("sumToday").textContent = data.todayPublished;
  document.getElementById("sumTotal").textContent = data.totalDrafts;

  const warningBanner = document.getElementById("warningBanner");
  const todayCard = document.getElementById("sumTodayCard");
  if (data.todayOverLimit) {
    warningBanner.classList.remove("hidden");
    todayCard.classList.add("over-limit");
  }

  const recentList = document.getElementById("recentList");
  if (data.recent.length === 0) {
    recentList.innerHTML = `<p class="empty">아직 활동이 없어요. 초안 관리에서 첫 초안을 만들어보세요.</p>`;
    return;
  }
  recentList.innerHTML = data.recent
    .map((d) => {
      const badges = [
        d.status === "성공"
          ? `<span class="badge success">생성완료</span>`
          : `<span class="badge fail">실패</span>`,
        d.reviewStatus === "검수완료" ? `<span class="badge reviewed">검수완료</span>` : "",
        d.published ? `<span class="badge published">발행완료</span>` : "",
      ].join("");
      return `
        <div class="draft-item">
          <div>
            <div class="kw">${escapeHtml(d.keyword)}</div>
            <div class="meta">${new Date(d.createdAt).toLocaleString("ko-KR")}</div>
          </div>
          <div>${badges}</div>
        </div>`;
    })
    .join("");
}

document.getElementById("logoutLink").addEventListener("click", async (e) => {
  e.preventDefault();
  await fetch("/logout", { method: "POST" });
  window.location.href = "/login";
});

loadSummary();
