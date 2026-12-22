(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  let choice;
  try { choice = localStorage.getItem('naber-theme'); } catch {}
  function apply() {
    const dark = choice ? choice === 'dark' : system.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    for (const button of document.querySelectorAll('.theme')) {
      button.title = dark ? 'Aydınlık tema' : 'Karanlık tema';
      button.setAttribute('aria-label', button.title);
      button.querySelector('use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
    }
  }
  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    for (const button of document.querySelectorAll('.theme')) {
      button.onclick = () => {
        choice = root.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('naber-theme', choice); } catch {}
        apply();
      };
    }
  });
})();
