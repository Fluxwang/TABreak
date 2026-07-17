const barsEl = document.getElementById('bars');
const cardCountEl = document.getElementById('cardCount');
const cardDurationEl = document.getElementById('cardDuration');
const cardStreakEl = document.getElementById('cardStreak');

const statsElements = { bars: barsEl, count: cardCountEl, duration: cardDurationEl, streak: cardStreakEl };

async function init() {
  window.uiShared.initTheme();
  const summary = await window.api.getStats();
  window.uiShared.renderStats(summary, statsElements);
  window.api.onStatsUpdate((nextSummary) => window.uiShared.renderStats(nextSummary, statsElements));
}

init();
