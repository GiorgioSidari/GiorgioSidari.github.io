const COLS = 9, ROWS = 8, MAX_FIRES = 8;

/** Repeatable pseudo-random numbers, so the map has the same streets on every visit. */
function generator(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Street grid with shifted crossings, some missing roads and some diagonals. Coordinates are 0 to 1. */
function buildNetwork() {
  const random = generator(11);
  const nodes = [], edges = [];
  const id = (col, row) => row * COLS + col;
  const jitter = () => (random() - 0.5) * 0.55;
  const connect = (a, b) => edges.push({ a, b, length: Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y) });
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++)
      nodes.push({ x: (col + 0.5 + jitter()) / COLS, y: (row + 0.5 + jitter()) / ROWS });
  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      if (col < COLS - 1 && random() > 0.1) connect(id(col, row), id(col + 1, row));
      if (row < ROWS - 1 && random() > 0.1) connect(id(col, row), id(col, row + 1));
      if (col < COLS - 1 && row < ROWS - 1 && random() > 0.72) connect(id(col, row), id(col + 1, row + 1));
    }
  return { nodes, edges, source: id(1, 6), target: id(7, 1) };
}

/**
 * Up to two routes from source to target that share no road, with minimum total length.
 * Runs two successive shortest paths on the residual graph: crossing a used road
 * in the opposite direction gives its length back and frees it.
 */
function disjointRoutes({ nodes, edges, source, target }, isOpen) {
  const open = edges.map(isOpen);
  const flow = edges.map(() => 0);
  let found = 0;
  while (found < 2) {
    const distance = nodes.map(() => Infinity);
    const previous = nodes.map(() => null);
    distance[source] = 0;
    for (let round = 0, changed = true; changed && round < nodes.length; round++) {
      changed = false;
      edges.forEach((edge, i) => {
        if (!open[i]) return;
        for (const direction of [1, -1]) {
          if (flow[i] === direction) continue;
          const [from, to] = direction === 1 ? [edge.a, edge.b] : [edge.b, edge.a];
          const cost = flow[i] === -direction ? -edge.length : edge.length;
          if (distance[from] + cost < distance[to] - 1e-9) {
            distance[to] = distance[from] + cost;
            previous[to] = { i, direction, from };
            changed = true;
          }
        }
      });
    }
    if (distance[target] === Infinity) break;
    for (let node = target; node !== source;) {
      const { i, direction, from } = previous[node];
      flow[i] += direction;
      node = from;
    }
    found++;
  }
  return Array.from({ length: found }, () => {
    const route = [source];
    for (let node = source; node !== target;) {
      const i = edges.findIndex((e, k) => (flow[k] === 1 && e.a === node) || (flow[k] === -1 && e.b === node));
      node = flow[i] === 1 ? edges[i].b : edges[i].a;
      flow[i] = 0;
      route.push(node);
    }
    return route;
  });
}

function setupMap() {
  const canvas = document.querySelector(".map canvas");
  const portrait = document.querySelector(".portrait");
  const state = document.querySelector(".state");
  const burn = document.querySelector(".burn");
  const reset = document.querySelector(".reset");
  const ctx = canvas.getContext("2d");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const network = buildNetwork();
  const { nodes, edges, source, target } = network;
  let width = 0, height = 0, colors = {}, fires = [], routes = [], touched = false, visible = true, running = false;

  const px = (i) => [nodes[i].x * width, nodes[i].y * height];
  const fireSize = () => Math.min(width, height) * 0.13;
  const isBurning = (x, y) => fires.some((f) => Math.hypot(x - f.x * width, y - f.y * height) < f.radius);
  const isOpen = ({ a, b }) => {
    const [ax, ay] = px(a), [bx, by] = px(b);
    return ![0, 0.25, 0.5, 0.75, 1].some((t) => isBurning(ax + (bx - ax) * t, ay + (by - ay) * t));
  };
  const say = (key) => { if (state.textContent !== state.dataset[key]) state.textContent = state.dataset[key]; };

  function solve() {
    routes = disjointRoutes(network, isOpen);
    burn.disabled = routes.length === 0 || fires.length >= MAX_FIRES;
    say(!fires.length ? "start" : ["none", "one", "two"][routes.length]);
  }

  function readColors() {
    const style = getComputedStyle(document.documentElement);
    for (const name of ["bg", "fg", "road", "road-edge", "blue", "pink", "fire"]) colors[name] = style.getPropertyValue("--" + name).trim();
  }

  function stroke(path, color, lineWidth) {
    ctx.beginPath();
    path.forEach((i) => ctx.lineTo(...px(i)));
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  /** Dots that travel along a route, evenly spaced. */
  function drawTravellers(route, time) {
    const points = route.map(px);
    const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
    const total = lengths.reduce((sum, l) => sum + l, 0);
    for (let k = 0; k < 4; k++) {
      let along = (time * 0.055 + (k * total) / 4) % total, i = 0;
      while (i < lengths.length - 1 && along > lengths[i]) along -= lengths[i++];
      const t = along / lengths[i];
      ctx.beginPath();
      ctx.arc(points[i][0] + (points[i + 1][0] - points[i][0]) * t, points[i][1] + (points[i + 1][1] - points[i][1]) * t, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = colors.fg;
      ctx.fill();
    }
  }

  function drawFire(fire, time) {
    ctx.beginPath();
    for (let step = 0; step < 60; step++) {
      const angle = (step / 60) * Math.PI * 2;
      const wobble = 1 + 0.07 * Math.sin(angle * 5 + fire.x * 20 + time / 700) + 0.05 * Math.sin(angle * 8 - time / 500);
      ctx.lineTo(fire.x * width + Math.cos(angle) * fire.radius * wobble, fire.y * height + Math.sin(angle) * fire.radius * wobble);
    }
    ctx.closePath();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = colors.fire;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawExit() {
    const [x, y] = px(target);
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = colors.bg;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = colors.fg;
    ctx.stroke();
    ctx.font = '600 15px "Instrument", sans-serif';
    ctx.textAlign = "center";
    const label = canvas.dataset.exit, labelWidth = ctx.measureText(label).width + 16;
    ctx.fillStyle = colors.fg;
    ctx.fillRect(x - labelWidth / 2, y - 48, labelWidth, 26);
    ctx.fillStyle = colors.bg;
    ctx.fillText(label, x, y - 30);
  }

  function draw(time) {
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = ctx.lineJoin = "round";
    edges.forEach((e) => stroke([e.a, e.b], colors["road-edge"], 10));
    edges.forEach((e) => stroke([e.a, e.b], colors.road, 6));
    fires.forEach((f) => drawFire(f, time));
    routes.forEach((route, i) => {
      stroke(route, colors.bg, 14);
      stroke(route, i ? colors.pink : colors.blue, 8);
      if (!calm) drawTravellers(route, time);
    });
    drawExit();
  }

  function frame(time) {
    if (!canvas.isConnected || !visible) { running = false; return; }
    const growing = fires.filter((f) => f.radius < f.limit);
    growing.forEach((f) => { f.radius = Math.min(f.limit, f.radius + f.limit / 70); });
    if (growing.length) solve();
    draw(time);
    requestAnimationFrame(frame);
  }

  function refresh() {
    solve();
    if (calm) draw(0);
    else if (!running) { running = true; requestAnimationFrame(frame); }
  }

  function ignite(x, y) {
    if (fires.length >= MAX_FIRES) return;
    const limit = fireSize();
    const gap = (i) => Math.hypot(x * width - px(i)[0], y * height - px(i)[1]);
    if (gap(source) < limit + portrait.offsetWidth * 0.6 || gap(target) < limit * 1.35) { say("near"); return; }
    fires.push({ x, y, radius: calm ? limit : 2, limit });
    refresh();
  }

  function igniteRoute() {
    const route = routes[fires.length % routes.length];
    if (!route) return;
    const { x, y } = nodes[route[Math.floor(route.length / 2)]];
    ignite(x, y);
  }

  function resize() {
    const box = canvas.getBoundingClientRect(), ratio = devicePixelRatio || 1;
    if (!box.width) return;
    ({ width, height } = box);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    fires.forEach((f) => { f.limit = fireSize(); f.radius = Math.min(f.radius, f.limit); });
    portrait.style.left = `${nodes[source].x * 100}%`;
    portrait.style.top = `${nodes[source].y * 100}%`;
    refresh();
  }

  canvas.addEventListener("click", (event) => {
    const box = canvas.getBoundingClientRect();
    touched = true;
    ignite((event.clientX - box.left) / width, (event.clientY - box.top) / height);
  });
  burn.addEventListener("click", () => { touched = true; igniteRoute(); });
  reset.addEventListener("click", () => { touched = true; fires = []; refresh(); });
  document.addEventListener("themechange", () => { readColors(); refresh(); });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible && width) refresh(); }).observe(canvas);

  readColors();
  resize();
  if (!calm) setTimeout(() => { if (!touched && canvas.isConnected) igniteRoute(); }, 2200);
}
