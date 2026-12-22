const size = document.querySelector('#font-size');
const enter = document.querySelector('#enter-send');
const typing = document.querySelector('#share-typing');

export function preferences() {
  return { size: size.value, enter: enter.checked, typing: typing.checked };
}

function display() {
  document.documentElement.dataset.font = size.value;
}

export function loadPreferences(userId) {
  const key = 'naber-preferences-' + userId;
  let saved;
  try { if (userId) saved = JSON.parse(localStorage.getItem(key)); } catch {}
  size.value = ['small', 'large'].includes(saved?.size) ? saved.size : 'normal';
  enter.checked = saved?.enter !== false;
  typing.checked = saved?.typing !== false;
  display();
  for (const input of [size, enter, typing]) {
    input.onchange = () => {
      display();
      try { localStorage.setItem(key, JSON.stringify(preferences())); } catch {}
    };
  }
}
