// Loupe : un verre grossissant qui suit la souris au-dessus des pages,
// sans changer le zoom de la page elle-même.

const SIZE = 280;          // diamètre à l'écran (px)
const POWER = 2.5;         // grossissement par rapport à la page affichée
const MAX_PIXELS = 40e6;   // au-delà, l'image de travail est un peu moins fine

let on = false;
let glass, ctx, button;
let mouse = null;          // dernière position de la souris { x, y }
let sharp = null;          // image nette de la page survolée { box, width, canvas, task }

export function initLoupe(btn) {
  button = btn;
  glass = document.createElement('canvas');
  glass.id = 'loupe';
  glass.hidden = true;
  document.body.appendChild(glass);
  ctx = glass.getContext('2d');
  button.onclick = () => toggleLoupe();
  document.addEventListener('mousemove', (e) => { mouse = { x: e.clientX, y: e.clientY }; if (on) updateLoupe(); });
  document.documentElement.addEventListener('mouseleave', () => { mouse = null; updateLoupe(); });
}

export const loupeOn = () => on;

export function toggleLoupe(v = !on) {
  on = v;
  button.classList.toggle('on', on);
  document.body.classList.toggle('loupe-on', on);
  if (!on) dropSharp();
  updateLoupe();
}

function dropSharp() {
  sharp?.task?.cancel();
  sharp = null;
}

/** Redessine la loupe à la position de la souris (ou la cache hors d'une page). */
export function updateLoupe() {
  if (!glass) return;
  const under = on && mouse ? document.elementFromPoint(mouse.x, mouse.y) : null;
  const box = under?.closest('.page-box');
  const shown = box?.querySelector('canvas');
  if (!shown) { glass.hidden = true; return; }
  const r = shown.getBoundingClientRect();
  prepareSharp(box, r.width);

  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const px = Math.round(SIZE * ratio);
  if (glass.width !== px) { glass.width = px; glass.height = px; }
  glass.hidden = false;
  glass.style.transform = `translate(${mouse.x - SIZE / 2}px, ${mouse.y - SIZE / 2}px)`;

  const src = sharp?.box === box && sharp.canvas ? sharp.canvas : shown;
  const w = r.width * POWER * ratio, h = r.height * POWER * ratio;
  const fx = (mouse.x - r.left) / r.width, fy = (mouse.y - r.top) / r.height;
  ctx.fillStyle = '#8a94a3';
  ctx.fillRect(0, 0, px, px);
  ctx.drawImage(src, px / 2 - fx * w, px / 2 - fy * h, w, h);
}

/** Dessine une fois la page survolée en grand, pour un texte net dans la loupe. */
async function prepareSharp(box, width) {
  const info = box.pageInfo;
  if (!info || (sharp?.box === box && Math.abs(sharp.width - width) < 1)) return;
  // Pendant un zoom, on garde l'ancienne image nette jusqu'à la nouvelle.
  const old = sharp?.box === box ? sharp.canvas : null;
  dropSharp();
  const mine = sharp = { box, width, canvas: old, task: null };
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  const base = info.page.getViewport({ scale: 1, rotation: info.rot });
  const scale = Math.min((width / base.width) * POWER * ratio, Math.sqrt(MAX_PIXELS / (base.width * base.height)));
  const vp = info.page.getViewport({ scale, rotation: info.rot });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  try {
    mine.task = info.page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    await mine.task.promise;
  } catch { return; } // rendu annulé : la page affichée sert d'image de secours
  if (sharp !== mine) return;
  mine.canvas = canvas;
  mine.task = null;
  updateLoupe();
}
