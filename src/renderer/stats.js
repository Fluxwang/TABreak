const themeToggleEl = document.getElementById('themeToggle');
const themeIconSunEl = document.getElementById('themeIconSun');
const themeIconMoonEl = document.getElementById('themeIconMoon');
const barsEl = document.getElementById('bars');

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

const WEEK_DATA = [
  { day: '一', minutes: 95 },
  { day: '二', minutes: 128 },
  { day: '三', minutes: 74, today: true },
  { day: '四', minutes: 142 },
  { day: '五', minutes: 110 },
  { day: '六', minutes: 48 },
  { day: '日', minutes: 156 },
];
const CHART_MAX = 160;

function renderBars() {
  barsEl.innerHTML = '';
  WEEK_DATA.forEach(({ day, minutes, today }) => {
    const col = document.createElement('div');
    col.className = 'barcol';

    const val = document.createElement('div');
    val.className = 'barval';
    val.textContent = minutes;

    const bar = document.createElement('div');
    bar.className = today ? 'bar today' : 'bar';
    bar.style.height = `${28 + (minutes / CHART_MAX) * 128}px`;

    const label = document.createElement('div');
    label.className = today ? 'barday today' : 'barday';
    label.textContent = day;

    col.append(val, bar, label);
    barsEl.appendChild(col);
  });
}

initTheme();
renderBars();
