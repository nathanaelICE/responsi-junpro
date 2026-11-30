// Rotary knob: mouse wheel (one detent per notch, Shift = ×10), click-drag (right/up = clockwise),
// click without dragging = push (e.g. PUSH TO ZERO), small ‹ › buttons for single steps,
// and Left/Right/Up/Down keys when focused. onTurn(steps) gets +n for clockwise.

const DRAG_PX = 10;

export function makeKnob({ name, label, sub = '', size = 'm', onTurn, onPush, title = '' }) {
  const wrap = document.createElement('div');
  wrap.className = `knob-wrap knob-${size}`;
  wrap.innerHTML = `
    <div class="knob-row">
      <button class="knob-step" data-knob-step="${name}:-1" title="turn anticlockwise">‹</button>
      <div class="knob" tabindex="0" data-knob="${name}" title="${title || label}"><div class="knob-mark"></div></div>
      <button class="knob-step" data-knob-step="${name}:1" title="turn clockwise">›</button>
    </div>
    <div class="knob-label">${label}</div>${sub ? `<div class="knob-sub">${sub}</div>` : ''}`;
  const knob = wrap.querySelector('.knob'), mark = wrap.querySelector('.knob-mark');
  let angle = 0;
  const turn = n => {
    if (!n) return;
    angle = (angle + n * 15) % 360;
    mark.style.transform = `rotate(${angle}deg)`;
    onTurn(n);
  };

  knob.addEventListener('wheel', e => {
    e.preventDefault();
    const dir = e.deltaY < 0 || e.deltaX > 0 ? 1 : -1;
    turn(dir * (e.shiftKey ? 10 : 1));
  }, { passive: false });

  knob.addEventListener('pointerdown', e => {
    e.preventDefault();
    knob.focus();
    knob.setPointerCapture(e.pointerId);
    let acc = 0, moved = false, lastX = e.clientX, lastY = e.clientY;
    const move = ev => {
      acc += (ev.clientX - lastX) - (ev.clientY - lastY);
      lastX = ev.clientX; lastY = ev.clientY;
      if (Math.abs(acc) > 3) moved = true;
      const n = Math.trunc(acc / DRAG_PX);
      if (n) { acc -= n * DRAG_PX; turn(n); }
    };
    const up = () => {
      knob.removeEventListener('pointermove', move);
      knob.removeEventListener('pointerup', up);
      knob.removeEventListener('pointercancel', up);
      if (!moved && onPush) onPush();
    };
    knob.addEventListener('pointermove', move);
    knob.addEventListener('pointerup', up);
    knob.addEventListener('pointercancel', up);
  });

  knob.addEventListener('keydown', e => {
    const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (k) { e.preventDefault(); turn(k * (e.shiftKey ? 10 : 1)); }
    else if ((e.key === 'Enter' || e.key === ' ') && onPush) { e.preventDefault(); onPush(); }
  });

  for (const b of wrap.querySelectorAll('.knob-step')) {
    b.addEventListener('click', e => turn(Number(b.dataset.knobStep.split(':')[1]) * (e.shiftKey ? 10 : 1)));
  }
  wrap.turn = turn;
  return wrap;
}

/** A labelled panel key. Returns the <button>. */
export function makeKey(name, label, onClick, cls = '') {
  const b = document.createElement('button');
  b.className = `key ${cls}`.trim();
  b.dataset.key = name;
  b.innerHTML = label;
  b.addEventListener('click', onClick);
  return b;
}
