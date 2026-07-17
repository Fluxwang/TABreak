const themeToggleEl = document.getElementById('themeToggle');
const themeIconSunEl = document.getElementById('themeIconSun');
const themeIconMoonEl = document.getElementById('themeIconMoon');
const barsEl = document.getElementById('bars');
const cardCountEl = document.getElementById('cardCount');
const cardDurationEl = document.getElementById('cardDuration');
const cardStreakEl = document.getElementById('cardStreak');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  themeIconSunEl.classList.toggle('hidden', theme === 'dark');
  themeIconMoonEl.classList.toggle('hidden', theme !== 'dark');
  localStorage.setItem('theme', theme);
}

function initTheme() {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const saved = localStorage.getItem('theme');
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  themeToggleEl.onclick = () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  };
}

function renderBars(week) {
  const chartMax = Math.max(60, ...week.map((d) => d.minutes));
  barsEl.innerHTML = '';
  week.forEach(({ day, minutes, today }) => {
    const col = document.createElement('div');
    col.className = 'barcol';

    const val = document.createElement('div');
    val.className = 'barval';
    val.textContent = minutes;

    const bar = document.createElement('div');
    bar.className = today ? 'bar today' : 'bar';
    bar.style.height = `${28 + (minutes / chartMax) * 128}px`;

    const label = document.createElement('div');
    label.className = today ? 'barday today' : 'barday';
    label.textContent = day;

    col.append(val, bar, label);
    barsEl.appendChild(col);
  });
}

function renderStats(summary) {
  cardCountEl.innerHTML = `${summary.todayCount} <span class="unit">次</span>`;
  const hours = Math.floor(summary.todayMinutes / 60);
  const minutes = summary.todayMinutes % 60;
  cardDurationEl.innerHTML = `${hours}<span class="unit">h</span> ${minutes}<span class="unit">m</span>`;
  cardStreakEl.innerHTML = `${summary.streakDays} <span class="unit">天</span>`;
  renderBars(summary.week);
}

async function init() {
  initTheme();
  const summary = await window.api.getStats();
  renderStats(summary);
  window.api.onStatsUpdate(renderStats);
}

init();
