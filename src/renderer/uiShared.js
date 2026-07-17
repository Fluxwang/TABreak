(function exposeSharedUi() {
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.getElementById('themeIconSun')?.classList.toggle('hidden', theme === 'dark');
    document.getElementById('themeIconMoon')?.classList.toggle('hidden', theme !== 'dark');
    localStorage.setItem('theme', theme);
  }

  function initTheme() {
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    applyTheme(localStorage.getItem('theme') || (prefersDark ? 'dark' : 'light'));
    const toggle = document.getElementById('themeToggle');
    if (toggle) {
      toggle.onclick = () => {
        const current = document.documentElement.getAttribute('data-theme');
        applyTheme(current === 'dark' ? 'light' : 'dark');
      };
    }
  }

  function renderBars(week, container) {
    const chartMax = Math.max(60, ...week.map((day) => day.minutes));
    container.replaceChildren(...week.map(({ day, minutes, today }) => {
      const column = document.createElement('div');
      column.className = 'barcol';

      const value = document.createElement('div');
      value.className = 'barval';
      value.textContent = minutes;

      const bar = document.createElement('div');
      bar.className = today ? 'bar today' : 'bar';
      bar.style.height = `${28 + (minutes / chartMax) * 128}px`;

      const label = document.createElement('div');
      label.className = today ? 'barday today' : 'barday';
      label.textContent = day;
      column.append(value, bar, label);
      return column;
    }));
  }

  function renderStats(summary, elements) {
    const hours = Math.floor(summary.todayMinutes / 60);
    const minutes = summary.todayMinutes % 60;
    elements.count.innerHTML = `${summary.todayCount} <span class="unit">次</span>`;
    elements.duration.innerHTML = `${hours}<span class="unit">h</span> ${minutes}<span class="unit">m</span>`;
    elements.streak.innerHTML = `${summary.streakDays} <span class="unit">天</span>`;
    renderBars(summary.week, elements.bars);
  }

  window.uiShared = { initTheme, renderStats };
}());
