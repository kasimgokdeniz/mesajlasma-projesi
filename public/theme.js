(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  try { choice = localStorage.getItem('naber-theme'); } catch {}
  function apply() {
    const dark = choice ? choice === 'dark' : system.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    const picker = document.querySelector('#theme-choice');
    if (picker) picker.value = choice || 'system';
    for (const button of document.querySelectorAll('.theme')) {
      button.title = dark ? 'Aydınlık tema' : 'Karanlık tema';
      button.setAttribute('aria-label', button.title);
      button.querySelector('use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
    }
  }
  function choose(value) {
    choice = value === 'system' ? null : value;
    try {
      if (choice) localStorage.setItem('naber-theme', choice);
      else localStorage.removeItem('naber-theme');
    } catch {}
    apply();
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.querySelector('#theme-choice').onchange = event => choose(event.target.value);
    for (const button of document.querySelectorAll('.theme'))
      button.onclick = () => choose(root.dataset.theme === 'dark' ? 'light' : 'dark');
  });
})();
