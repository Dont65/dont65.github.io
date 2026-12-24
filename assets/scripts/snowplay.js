// --- Комы снега, бульдозер, снеговики --- //
document.addEventListener("menuLoaded", () => {
    const $ = (id) => document.getElementById(id);
    const section = $("snowExtrasCategory");
    if (!section) return;
    const get = (k, def) => (localStorage.getItem(k) ?? def) === "true";
    const balls = [], grabs = new Map(), bits = [];
    const dozerImg = new Image();
    dozerImg.src = "/assets/icons/bulldozer.png";
    const DOZER_W = 170; // ширина бульдозера на экране
    const PILE = 12; // высота отвала перед ковшом, в клетках
    let mask = null; // хитбокс: высота спрайта в клетках для каждой колонки
    let solid = []; // клетки сетки, занятые бульдозером и комьями
    dozerImg.onload = () => {
        const s = SNOW_BLOCK_SIZE, w = DOZER_W, h = Math.round((w * dozerImg.naturalHeight) / dozerImg.naturalWidth);
        const t = document.createElement("canvas");
        t.width = w; t.height = h;
        const g = t.getContext("2d");
        g.drawImage(dozerImg, 0, 0, w, h);
        const data = g.getImageData(0, 0, w, h).data;
        mask = Array.from({ length: Math.ceil(w / s) }, (_, col) => {
            for (let y = 0; y < h; y++)
                for (let x = col * s; x < Math.min(w, col * s + s); x++)
                    if (data[(y * w + x) * 4 + 3] > 128) return Math.ceil((h - y) / s);
            return 0;
        });
    };
    let ballsOn, dozerOn, dozer = null, wait = 2000, last = 0, running = false;

    const cv = document.createElement("canvas");
    cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:900";
    document.body.appendChild(cv);
    const c = cv.getContext("2d");
    const resize = () => { cv.width = innerWidth; cv.height = innerHeight; solid = []; };
    addEventListener("resize", resize);
    resize();

    function refresh() {
        const active = snowGrid.length > 0 || get("snowExtrasForced", "false");
        section.style.display = active ? "" : "none";
        ballsOn = active && get("snowballsEnabled", "true");
        dozerOn = active && get("bulldozerEnabled", "false");
        if (!ballsOn) grabs.clear();
        if (!dozerOn) dozer = null;
        if (!ballsOn && !dozerOn) balls.length = 0;
        if (!running && (ballsOn || dozerOn)) { running = true; last = performance.now(); requestAnimationFrame(loop); }
    }

    [["snowballsToggle", "snowballsEnabled", "true"], ["bulldozerToggle", "bulldozerEnabled", "false"],
     ["snowExtrasForceToggle", "snowExtrasForced", "false"]].forEach(([id, key, def]) => {
        const el = $(id);
        el.checked = get(key, def);
        el.addEventListener("change", () => { localStorage.setItem(key, el.checked); refresh(); });
    });
    $("snowExtrasForceRow").style.display = "";

    // Снег в коме утрамбован, поэтому растёт медленно (m — число клеток)
    const radius = (m) => Math.min(50, Math.sqrt(144 + m * 0.45));
    const ball = (x, y, m, r = radius(m)) => ({ x, y, m, r, vx: 0, vy: 0, a: 0, stack: 0, peak: y });
    // Снеговик — одно тело из двух кругов; dy — смещение круга от центра нижнего
    const parts = (b) => b.head ? [[0, b.r], [-(b.r + b.head * 0.8), b.head]] : [[0, b.r]];
    const snowman = (x, r, head, m, y = cv.height - r) => ({ ...ball(x, y, m, r), head });

    // Собирает (или только считает) лежащий снег; падающие снежинки не в счёт
    function eat(x0, y0, x1, y1, inside, dry) {
        let n = 0;
        const s = SNOW_BLOCK_SIZE;
        for (let y = Math.max(0, Math.floor(y0 / s)); y < Math.min(gridRows, y1 / s); y++)
            for (let x = Math.max(0, Math.floor(x0 / s)); x < Math.min(gridCols, x1 / s); x++) {
                const i = y * gridCols + x;
                if (snowGrid[i] !== 1 || (y < gridRows - 1 && !snowGrid[i + gridCols]) || (inside && !inside(x * s, y * s))) continue;
                if (!dry) snowGrid[i] = 0;
                n++;
            }
        return n;
    }
    const scoop = (x, y, r, dry) => eat(x - r, y - r, x + r, y + r, (px, py) => Math.hypot(px - x, py - y) < r, dry);

    // Ссыпает n клеток снега кучкой вокруг точки cx
    function deposit(cx, n, width) {
        if (!snowGrid.length) return;
        const spread = width / SNOW_BLOCK_SIZE, mid = cx / SNOW_BLOCK_SIZE;
        for (let i = 0; i < n; i++) {
            const x = Math.round(mid + (Math.random() - Math.random()) * spread);
            if (x < 0 || x >= gridCols) continue;
            let y = gridRows - 1;
            while (y >= 0 && snowGrid[y * gridCols + x]) y--;
            if (y >= 0) snowGrid[y * gridCols + x] = 1;
        }
    }
    // Разбивает ком: назад в кучу возвращается около половины, остальное разлетается в пыль
    function crumble(b) {
        b.dead = true;
        for (const [id, g] of grabs) if (g.b === b) grabs.delete(id);
        deposit(b.x, Math.round(b.m * (0.45 + Math.random() * 0.15)), b.r * 2.5);
        for (let i = 0; i < Math.min(40, b.r * 1.5); i++)
            bits.push({ x: b.x + (Math.random() - 0.5) * b.r, y: b.y + (Math.random() - 0.5) * b.r,
                vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 6, s: 2 + Math.random() * 3, life: 30 + Math.random() * 30 });
    }

    // Высота лежащего снега в колонке: только то, что опирается на землю
    function snowHeight(px) {
        const x = Math.floor(px / SNOW_BLOCK_SIZE);
        if (!snowGrid.length || x < 0 || x >= gridCols) return 0;
        let y = gridRows - 1;
        while (y >= 0 && snowGrid[y * gridCols + x] === 1) y--;
        return (gridRows - 1 - y) * SNOW_BLOCK_SIZE;
    }
    // Самое низкое положение центра круга радиуса r, при котором он не тонет в снегу
    function floorY(x, r) {
        let low = cv.height - r;
        for (let dx = -r * 0.9; dx <= r * 0.9; dx += SNOW_BLOCK_SIZE)
            low = Math.min(low, cv.height - snowHeight(x + dx) - Math.sqrt(r * r - dx * dx));
        return low;
    }
    // Ком при качении снимает только верхний слой под собой
    function roll(b, dist) {
        const s = SNOW_BLOCK_SIZE, chance = Math.min(0.35, dist / 20);
        for (let dx = -b.r * 0.5; dx <= b.r * 0.5; dx += s) {
            const x = Math.floor((b.x + dx) / s), h = snowHeight(b.x + dx);
            if (!h || b.m >= 5300 || Math.random() > chance) continue;
            const bottom = b.y + Math.sqrt(b.r * b.r - dx * dx);
            if (cv.height - h - bottom > 6) continue; // не касается
            snowGrid[(gridRows - h / s) * gridCols + x] = 0;
            b.m++;
        }
        b.r = Math.max(b.r, radius(b.m));
    }
    // Двигает ком по горизонтали: в гору он не проходит насквозь, а заезжает наверх
    function travel(b, dx) {
        const n = Math.ceil(Math.abs(dx) / 3), step = dx / (n || 1);
        for (let i = 0; i < n; i++) {
            const rise = b.y - floorY(b.x + step, b.r);
            if (rise > 7) { b.y -= 5; b.vx *= 0.93; b.vy = Math.min(b.vy, 0); continue; } // карабкается
            b.x += step;
            if (rise > 0) { b.y -= rise; b.vx *= 1 - Math.min(0.05, rise * 0.008); }
        }
    }

    // Твёрдые клетки помечаются двойкой: симуляция снега сайта не пускает в них снежинки,
    // поэтому снег сам ложится на тела и осыпается с них
    function clearSolid() {
        for (const i of solid) if (snowGrid[i] === 2) snowGrid[i] = 0;
        solid = [];
    }
    function occupy(x, y) {
        const i = y * gridCols + x;
        snowGrid[i] = 2;
        solid.push(i);
    }
    // Переносит снежинку на первое свободное место выше строки y
    function lift(x, y) {
        while (y >= 0 && snowGrid[y * gridCols + x]) y--;
        if (y >= 0) snowGrid[y * gridCols + x] = 1;
    }
    function solidBalls() {
        const s = SNOW_BLOCK_SIZE;
        for (const b of balls)
            for (const [dy, pr] of parts(b)) {
                const r = pr - 3, cy = b.y + dy;
                for (let y = Math.max(0, Math.floor((cy - r) / s)); y < Math.min(gridRows, (cy + r) / s); y++)
                    for (let x = Math.max(0, Math.floor((b.x - r) / s)); x < Math.min(gridCols, (b.x + r) / s); x++) {
                        if (Math.hypot((x + 0.5) * s - b.x, (y + 0.5) * s - cy) > r) continue;
                        if (snowGrid[y * gridCols + x] === 1) lift(x, Math.floor((cy - pr) / s));
                        occupy(x, y);
                    }
            }
    }

    // Приземление: если летел с большой высоты — разбивается
    function land(b) {
        if (!b.held && b.y - b.peak > cv.height * 0.4) crumble(b);
        b.peak = b.y;
    }

    // Управление: мышь и несколько пальцев
    function grab(id, x, y, target, touch) {
        if (!ballsOn || target.closest("a,button,input,select,textarea,label,.modal,.menu,[onclick]")) return false;
        const pad = touch ? 28 : 8;
        let b = balls.find((o) => parts(o).some(([dy, r]) => Math.hypot(o.x - x, o.y + dy - y) < r + pad));
        if (!b) {
            if (y < Math.min(innerHeight * 0.67, innerHeight - snowHeight(x) - 40) || balls.length >= 25) return false;
            let m = 0;
            if (snowGrid.length) {
                const reach = touch ? 32 : 24;
                if (scoop(x, y, reach, true) < 12) return false; // снега слишком мало
                m = scoop(x, y, reach);
            }
            b = ball(x, y, m);
            balls.push(b);
        }
        b.held = true;
        grabs.set(id, { b, x, y, ox: b.x - x, oy: b.y - y });
        document.body.style.userSelect = "none";
        return true;
    }
    const move = (id, x, y) => { const g = grabs.get(id); if (g) { g.x = x; g.y = y; } };
    const drop = (id) => {
        const g = grabs.get(id);
        if (g) { g.b.held = false; grabs.delete(id); }
        if (!grabs.size) document.body.style.userSelect = "";
    };
    document.addEventListener("mousedown", (e) => { if (e.button === 0 && grab("m", e.clientX, e.clientY, e.target)) e.preventDefault(); });
    document.addEventListener("mousemove", (e) => move("m", e.clientX, e.clientY));
    addEventListener("mouseup", () => drop("m"));
    addEventListener("blur", () => [...grabs.keys()].forEach(drop));
    const touches = (e, fn) => { for (const t of e.changedTouches) fn(t); };
    document.addEventListener("touchstart", (e) => touches(e, (t) => {
        if (grab(t.identifier, t.clientX, t.clientY, e.target, true) && e.cancelable) e.preventDefault();
    }), { passive: false });
    document.addEventListener("touchmove", (e) => touches(e, (t) => {
        if (grabs.has(t.identifier) && e.cancelable) e.preventDefault();
        move(t.identifier, t.clientX, t.clientY);
    }), { passive: false });
    ["touchend", "touchcancel"].forEach((n) => document.addEventListener(n, (e) => touches(e, (t) => drop(t.identifier))));

    function physics(k) {
        for (const g of grabs.values()) {
            const b = g.b, ox = b.x, oy = b.y, ty = g.y + g.oy;
            travel(b, Math.max(-40, Math.min(40, g.x + g.ox - b.x)));
            b.y = b.peak = Math.min(ty, floorY(b.x, b.r)); // не ниже поверхности снега
            b.vx = Math.max(-30, Math.min(30, (b.x - ox) / k));
            b.vy = Math.max(-30, Math.min(30, (b.y - oy) / k));
            b.a += (b.x - ox) / b.r;
        }
        for (const b of balls) {
            const px = b.x;
            if (!b.held) {
                b.vy += 0.5 * k;
                travel(b, b.vx * k);
                b.y += b.vy * k;
                b.peak = Math.min(b.peak, b.y);
                const floor = floorY(b.x, b.r);
                if (b.y >= floor) {
                    b.y = floor;
                    land(b);
                    b.vy = b.vy > 3 ? -b.vy * 0.2 : 0;
                    // скатывается со склона, на ровном месте тормозит
                    const slope = (floorY(b.x + 6, b.r) - floorY(b.x - 6, b.r)) / 12;
                    if (Math.abs(slope) > 0.2) b.vx += Math.max(-1, Math.min(1, slope)) * 0.2 * k;
                    b.vx *= Math.pow(b.head ? 0.93 : 0.98, k);
                }
                b.a += (b.x - px) / b.r;
            }
            const speed = Math.hypot(b.vx, b.vy);
            if (!b.dead && !b.head && speed > 0.4) roll(b, speed * k);
        }
        for (let i = bits.length - 1; i >= 0; i--) {
            const q = bits[i];
            q.vy += 0.4 * k; q.x += q.vx * k; q.y += q.vy * k;
            if ((q.life -= k) < 0 || q.y > cv.height) bits.splice(i, 1);
        }
        for (let i = 0; i < balls.length; i++)
            for (let j = i + 1; j < balls.length; j++) {
                const a = balls[i], b = balls[j];
                if (a.dead || b.dead) continue;
                if (!a.head && !b.head && !a.held && !b.held) {
                    const low = a.y > b.y ? a : b, top = low === a ? b : a;
                    if (a.r + b.r - Math.hypot(b.x - a.x, b.y - a.y) > -2 && Math.abs(b.x - a.x) < low.r * 0.5 && low.y - top.y > low.r * 0.7) {
                        a.vx = b.vx = 0;
                        if ((top.stack += k) > 45) {
                            a.dead = b.dead = true;
                            balls.push(snowman(low.x, low.r, top.r, a.m + b.m, low.y));
                            continue;
                        }
                    }
                }
                const ia = a.held ? 0 : 1 / (a.r * a.r), ib = b.held ? 0 : 1 / (b.r * b.r), sum = ia + ib;
                if (!sum) continue;
                for (const [ady, ar] of parts(a))
                    for (const [bdy, br] of parts(b)) {
                        const dx = b.x - a.x, dy = b.y + bdy - a.y - ady, d = Math.hypot(dx, dy) || 0.01, over = ar + br - d;
                        if (over <= 0 || a.dead || b.dead) continue;
                        const nx = dx / d, ny = dy / d;
                        a.x -= nx * over * ia / sum; a.y -= ny * over * ia / sum;
                        b.x += nx * over * ib / sum; b.y += ny * over * ib / sum;
                        const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
                        if (v < 0) {
                            const p = -1.3 * v / sum;
                            a.vx -= p * ia * nx; a.vy -= p * ia * ny;
                            b.vx += p * ib * nx; b.vy += p * ib * ny;
                        }
                        land(a); land(b);
                    }
            }
        // Рассыпавшиеся и укатившиеся за экран удаляются
        for (let i = balls.length - 1; i >= 0; i--) {
            const b = balls[i];
            if (b.dead || (!b.held && (b.x < -b.r || b.x > cv.width + b.r))) balls.splice(i, 1);
        }
    }

    // Высота снега в колонке от земли (вместе с занятыми клетками)
    function stackHeight(x) {
        let y = gridRows - 1;
        while (y >= 0 && snowGrid[y * gridCols + x]) y--;
        return gridRows - 1 - y;
    }
    // Толкает одну снежинку вперёд: ищет место в отвале и даёт ей осыпаться по склону
    function push(x, dir) {
        x = dir > 0 ? Math.max(0, x) : Math.min(gridCols - 1, x);
        let best = x, low = Infinity;
        for (let n = 0; n < 90 && low >= PILE; n++, x += dir) {
            if (x < 0 || x >= gridCols) return; // увезли за экран
            const h = stackHeight(x);
            if (h < low) { low = h; best = x; }
        }
        x = best;
        while (stackHeight(x) > 0) {
            const next = x + dir;
            if (next < 0 || next >= gridCols || stackHeight(next) >= stackHeight(x)) break;
            x = next;
        }
        lift(x, gridRows - 1);
    }
    // Колонки хитбокса на экране: номер колонки сетки и высота в клетках
    function hull(d) {
        const left = Math.round((d.x - DOZER_W / 2) / SNOW_BLOCK_SIZE);
        return mask.map((h, i) => ({ x: left + i, h: d.dir > 0 ? h : mask[mask.length - 1 - i] })).filter((col) => col.h);
    }
    // Снег, попавший внутрь хитбокса, выталкивается: спереди — в отвал, остальной — наверх
    function solidDozer(d) {
        if (!snowGrid.length) return;
        const cols = hull(d), mid = d.x / SNOW_BLOCK_SIZE, front = [], top = [];
        for (const { x, h } of cols) {
            if (x < 0 || x >= gridCols) continue;
            for (let y = Math.max(0, gridRows - h); y < gridRows; y++) {
                if (snowGrid[y * gridCols + x] === 1) {
                    if ((x - mid) * d.dir > 0) front.push(x);
                    else top.push([x, gridRows - 1 - h]);
                }
                occupy(x, y);
            }
        }
        // отвал не даёт горе перевалиться через ковш на кабину
        const blade = d.dir > 0 ? cols.slice(-11, -5) : cols.slice(5, 11); // колонки сразу за отвалом
        const tall = Math.max(...mask) + 6;
        for (const { x, h } of blade) {
            if (x < 0 || x >= gridCols) continue;
            for (let y = Math.max(0, gridRows - tall); y < gridRows - h; y++)
                if (snowGrid[y * gridCols + x] === 1) { snowGrid[y * gridCols + x] = 0; front.push(x); }
        }
        const edge = d.dir > 0 ? cols[cols.length - 1].x + 1 : cols[0].x - 1;
        for (let i = 0; i < front.length; i++) push(edge, d.dir);
        for (const [x, y] of top) lift(x, y);
    }
    // Комья упираются в тот же хитбокс: сверху лежат на нём, спереди и сзади отталкиваются
    function hitBalls(d) {
        const s = SNOW_BLOCK_SIZE;
        for (const b of balls) {
            if (b.held) continue;
            for (const { x, h } of hull(d)) {
                const left = x * s, topY = cv.height - h * s;
                const dx = b.x - Math.max(left, Math.min(b.x, left + s)), dy = b.y - Math.max(topY, b.y);
                if (dx * dx + dy * dy >= b.r * b.r) continue;
                if (b.y < topY && Math.abs(dy) >= Math.abs(dx)) {
                    b.y = topY - Math.sqrt(b.r * b.r - dx * dx);
                    b.vy = Math.min(b.vy, 0);
                } else {
                    const side = b.x >= d.x ? 1 : -1;
                    b.x = side > 0 ? left + s + b.r : left - b.r;
                    b.vx = side * 3;
                }
            }
        }
    }
    function drive(k, ms) {
        if (!mask) return;
        if (!dozer) {
            if ((wait -= ms) > 0) return;
            const dir = Math.random() < 0.5 ? 1 : -1;
            dozer = { dir, x: dir > 0 ? -90 : cv.width + 90, man: Math.random() < 0.35 ? cv.width * (0.15 + Math.random() * 0.7) : null };
        }
        const d = dozer, half = DOZER_W / 2;
        d.x += d.dir * 1.8 * k;
        hitBalls(d);
        solidDozer(d);
        if (d.man !== null && (d.x - d.man) * d.dir > 160) {
            const r = 14 + Math.random() * 18, head = r * (0.5 + Math.random() * 0.35);
            if (balls.length < 25) balls.push(snowman(d.man, r, head, Math.round((r * r + head * head - 144) / 0.45)));
            d.man = null;
        }
        const rear = d.x - d.dir * half;
        if (d.dir > 0 ? rear > cv.width + 10 : rear < -10) { dozer = null; wait = 12000; }
    }

    const circle = (x, y, r, color) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    const rect = (x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
    const snowball = (x, y, r) => { circle(x, y, r, "#cbdcec"); circle(x - r * 0.1, y - r * 0.12, r * 0.86, "#fff"); };

    function draw() {
        c.clearRect(0, 0, cv.width, cv.height);
        for (const b of balls) {
            for (const [dy, r] of parts(b)) snowball(b.x, b.y + dy, r);
            if (b.head) {
                const r = b.head, y = b.y - b.r - r * 0.8;
                circle(b.x - r * 0.3, y - r * 0.2, r * 0.11, "#222"); circle(b.x + r * 0.3, y - r * 0.2, r * 0.11, "#222");
                rect(b.x, y + r * 0.05, r * 0.8, r * 0.18, "#f08a24");
                rect(b.x - r * 0.55, y - r * 1.5, r * 1.1, r * 0.7, "#35495e");
            } else circle(b.x + Math.cos(b.a) * b.r * 0.55, b.y + Math.sin(b.a) * b.r * 0.55, b.r * 0.13, "#cbdcec");
            if (b.held) { c.strokeStyle = "rgba(160,200,255,.9)"; c.setLineDash([5, 5]); c.beginPath(); c.arc(b.x, b.y, b.r + 22, 0, 7); c.stroke(); c.setLineDash([]); }
        }
        for (const q of bits) rect(q.x, q.y, q.s, q.s, "#fff");
        if (dozer) {
            const w = DOZER_W, h = (w * dozerImg.naturalHeight) / dozerImg.naturalWidth;
            const x = Math.round((dozer.x - w / 2) / SNOW_BLOCK_SIZE) * SNOW_BLOCK_SIZE; // ровно по хитбоксу
            c.save();
            c.translate(x + w / 2, cv.height);
            c.scale(dozer.dir, 1);
            c.drawImage(dozerImg, -w / 2, -h, w, h);
            c.restore();
        }
    }

    function loop(t) {
        clearSolid(); // тела сдвинутся — старые метки снимаем
        if (!ballsOn && !dozerOn) { running = false; c.clearRect(0, 0, cv.width, cv.height); return; }
        const ms = Math.min(50, t - last), k = Math.max(0.2, ms / 16.7);
        last = t;
        physics(k);
        if (dozerOn) drive(k, ms);
        solidBalls();
        draw();
        requestAnimationFrame(loop);
    }
    refresh();
});
