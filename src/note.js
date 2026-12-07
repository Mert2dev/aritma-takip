const COLORS = { yellow: '#fff3a8', green: '#c8f0c0', blue: '#c5e2ff', pink: '#ffd0e0', dark: '#2b2b2e' };
const $ = (id) => document.getElementById(id);

let timer = null;
let pinned = true;

function applyColor(color) {
  $('note').dataset.color = color;
}

function applyPin() {
  $('pin').classList.toggle('on', pinned);
  $('pin').title = pinned ? 'Üstte tutmayı kapat' : 'Üstte tut';
}

(async () => {
  const n = await window.noteApi.get();
  if (!n) return;
  $('text').value = n.text;
  pinned = n.pinned !== false;
  applyColor(n.color);
  applyPin();

  $('colors').innerHTML = Object.entries(COLORS)
    .map(([k, v]) => `<button class="dot" data-c="${k}" style="background:${v}" title="Renk"></button>`).join('');

  $('colors').addEventListener('click', (e) => {
    const c = e.target.dataset.c;
    if (!c) return;
    applyColor(c);
    window.noteApi.update({ color: c });
  });

  $('text').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => window.noteApi.update({ text: $('text').value }), 300);
  });
  window.addEventListener('beforeunload', () => window.noteApi.update({ text: $('text').value }));

  $('pin').addEventListener('click', () => {
    pinned = !pinned;
    applyPin();
    window.noteApi.update({ pinned });
  });
  $('add').addEventListener('click', () => window.noteApi.create());
  $('del').addEventListener('click', () => {
    if ($('text').value.trim() && !confirm('Bu not silinsin mi?')) return;
    window.noteApi.remove();
  });

  if (!n.text) $('text').focus();
})();
