const $ = id => document.getElementById(id);
const svgNS = 'http://www.w3.org/2000/svg';

export function drawHero() {
  const art = $('hero-art');
  function add(tag, attrs) {
    const node = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    art.append(node);
  }
  for (let x = 32; x < 620; x += 36) add('path', { d: `M${x} 18V318`, stroke: '#ffffff', 'stroke-opacity': '.06' });
  for (let y = 31; y < 320; y += 30) add('path', { d: `M20 ${y}H620`, stroke: '#ffffff', 'stroke-opacity': '.06' });
  const branches = [
    { y: 49, x: 480, shade: '#f3aa7c', n: 15 }, { y: 112, x: 533, shade: '#f1a9d5', n: 24 },
    { y: 176, x: 495, shade: '#bc9cff', n: 35 }, { y: 246, x: 524, shade: '#8fdbbf', n: 26 },
    { y: 294, x: 425, shade: '#a4b2fe', n: 10 }
  ];
  add('path', { d: 'M93 175H275', stroke: '#c7a9fa', 'stroke-opacity': '.32', 'stroke-width': 2, 'stroke-dasharray': '3 7' });
  for (const branch of branches) {
    const {x, y, shade, n} = branch;
    add('path', { d: `M230 175C360 175 340 ${y} ${x - 29} ${y}`, fill: 'none', stroke: shade, 'stroke-width': 2, 'stroke-opacity': '.64' });
    add('circle', { cx: x - 29, cy: y, r: 5, fill: shade });
    add('circle', { cx: x - 29, cy: y, r: 10, fill: 'none', stroke: shade, 'stroke-opacity': '.36' });
    for (let i = 0; i < n; i++) {
      const angle = i * 2.39996;
      const radius = 4.2 * Math.sqrt(i);
      add('circle', { cx: x + 10 + Math.cos(angle) * radius * 1.75, cy: y + Math.sin(angle) * radius * .83,
        r: i % 7 === 0 ? 3 : 1.9, fill: shade, 'fill-opacity': .56 + (i % 5) * .1 });
    }
  }
  for (let i = 0; i < 126; i++) {
    const angle = i * 2.39996;
    const radius = 6.5 * Math.sqrt(i);
    add('circle', { cx: 143 + Math.cos(angle) * radius * 1.17, cy: 175 + Math.sin(angle) * radius,
      r: i % 19 === 0 ? 3.7 : 2.15, fill: i % 19 === 0 ? '#f9b378' : '#cdb4fb', 'fill-opacity': .38 + (i % 7) * .087 });
  }
  add('circle', { cx: 230, cy: 175, r: 6, fill: '#f9b378' });
  add('circle', { cx: 230, cy: 175, r: 13, fill: 'none', stroke: '#f9b378', 'stroke-opacity': '.4' });
}

function tile(groups, x, y, w, h, result) {
  if (!groups.length) return;
  if (groups.length === 1) {
    result.push({ ...groups[0], x, y, w, h });
    return;
  }
  const count = groups.reduce((sum, group) => sum + group.members.length, 0);
  let left = groups[0].members.length;
  let split = 1;
  while (split < groups.length - 1 && left + groups[split].members.length / 2 < count / 2) left += groups[split++].members.length;
  const ratio = left / count;
  if (w >= h) {
    tile(groups.slice(0, split), x, y, w * ratio, h, result);
    tile(groups.slice(split), x + w * ratio, y, w * (1 - ratio), h, result);
  } else {
    tile(groups.slice(0, split), x, y, w, h * ratio, result);
    tile(groups.slice(split), x, y + h * ratio, w, h * (1 - ratio), result);
  }
}

export function dotMap(words, onGroup) {
  const canvas = $('dots');
  const ctx = canvas.getContext('2d');
  const tip = $('dot-tip');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let groups = [];
  let frames = [];
  let dots = new Map();
  let animation;
  let highlight = -1;
  let width, height, scale;
  let colors;

  function draw(progress = 1) {
    ctx.clearRect(0, 0, width, height);
    for (const frame of frames) {
      const { x, y, w, h, members, code, columns, dx, dy, left, top } = frame;
      const selected = highlight === code;
      const color = colors[code % colors.length];
      ctx.globalAlpha = highlight < 0 || selected ? 1 : .32;
      if (w >= 13 && h >= 13) {
        ctx.fillStyle = `${color}${selected ? '34' : '18'}`;
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
      }
      ctx.fillStyle = color;
      const radius = Math.max(.6, Math.min(3.8, Math.min(dx, dy) * .255));
      ctx.beginPath();
      for (let i = 0; i < members.length; i++) {
        let px = left + (i % columns + .5) * dx;
        let py = top + (Math.floor(i / columns) + .5) * dy;
        if (progress < 1) {
          const before = dots.get(members[i]);
          if (before) {
            px = before.x + (px - before.x) * progress;
            py = before.y + (py - before.y) * progress - Math.sin(progress * Math.PI) * Math.min(17, Math.abs(px - before.x) * .12);
          }
        }
        ctx.moveTo(px + radius, py);
        ctx.arc(px, py, radius, 0, 2 * Math.PI);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function layout(animate) {
    cancelAnimationFrame(animation);
    tip.hidden = true;
    const box = canvas.getBoundingClientRect();
    width = box.width;
    height = box.height;
    scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const computed = getComputedStyle(document.documentElement);
    colors = Array.from({length: 8}, (_, i) => computed.getPropertyValue(`--dot-${i}`).trim());
    frames = [];
    tile(groups, 5, 5, Math.max(1, width - 10), Math.max(1, height - 10), frames);
    const latest = new Map();
    for (const frame of frames) {
      const {x, y, w, h, members} = frame;
      const pad = Math.min(5, w / 5, h / 5);
      const columns = Math.min(members.length, Math.max(1, Math.ceil(Math.sqrt(members.length * (w - 2 * pad) / (h - 2 * pad)))));
      const rows = Math.ceil(members.length / columns);
      Object.assign(frame, {columns, dx: (w - 2 * pad) / columns, dy: (h - 2 * pad) / rows, left: x + pad, top: y + pad});
      members.forEach((id, i) => latest.set(id, {x: frame.left + (i % columns + .5) * frame.dx, y: frame.top + (Math.floor(i / columns) + .5) * frame.dy}));
    }
    if (!animate || !dots.size || reduce.matches) {
      dots = latest;
      draw();
      return;
    }
    const start = performance.now();
    function step(now) {
      const fraction = Math.min(1, (now - start) / 420);
      draw(1 - (1 - fraction) ** 3);
      if (fraction < 1) animation = requestAnimationFrame(step);
      else dots = latest;
    }
    animation = requestAnimationFrame(step);
  }

  function nearest(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const frame = frames.find(f => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
    if (!frame) return null;
    const col = Math.min(frame.columns - 1, Math.max(0, Math.floor((x - frame.left) / frame.dx)));
    const row = Math.min(Math.ceil(frame.members.length / frame.columns) - 1, Math.max(0, Math.floor((y - frame.top) / frame.dy)));
    return { code: frame.code, id: frame.members[Math.min(frame.members.length - 1, row * frame.columns + col)], x, y };
  }

  function show(event) {
    const point = nearest(event);
    tip.hidden = !point;
    if (point) {
      tip.textContent = words[point.id].toUpperCase();
      tip.style.left = `${Math.max(3, Math.min(width - 73, point.x + 9))}px`;
      tip.style.top = `${Math.max(3, point.y - 27)}px`;
    }
    return point;
  }

  canvas.addEventListener('pointermove', show);
  canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
  canvas.addEventListener('click', event => {
    const point = show(event);
    if (point) onGroup(point.code, point.id);
  });
  new ResizeObserver(() => layout(false)).observe(canvas);
  return {
    set(next) { groups = next; highlight = -1; layout(true); },
    highlight(code) { highlight = code; cancelAnimationFrame(animation); draw(); },
    recolor() { layout(false); }
  };
}
