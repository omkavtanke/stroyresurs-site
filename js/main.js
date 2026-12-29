(function () {
  'use strict';
  // Адрес обработчика заявок. Пока пусто, форма честно сообщает, что это макет.
  const FORM_ENDPOINT = '';

  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)');
  root.classList.add('js');

  /* ---------- меню ---------- */
  const burger = $('#burger');
  const menu = on => { root.classList.toggle('open', on); burger.setAttribute('aria-expanded', on); burger.firstElementChild.textContent = on ? 'Закрыть' : 'Меню'; };
  burger.onclick = () => menu(!root.classList.contains('open'));
  $('#nav').addEventListener('click', e => { if (e.target.closest('a')) menu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
  matchMedia('(min-width:1181px)').addEventListener('change', () => menu(false));

  /* ---------- сцена «Сборка» ---------- */
  const scene = $('#scene'), top = $('#top'), rail = $('#rail'), canvas = $('#gl'), steps = $$('.step'), links = $$('a', rail), texts = $$('.step .txt');
  let gl = null;
  try { gl = SRScene.create(canvas); } catch (e) { console.error(e); }

  // положение по этапам: r = i, когда шаг i стоит на месте чтения
  let anchors = [], knots = [], free = [], sceneEnd = 0;
  function measure() {
    const y0 = scene.getBoundingClientRect().top + scrollY, vh = innerHeight;
    anchors = steps.map((s, i) => { const b = s.getBoundingClientRect(); return i === 0 ? y0 : b.top + scrollY + b.height / 2 - vh / 2; });
    sceneEnd = y0 + scene.offsetHeight;
    // последний шаг должен завершиться до того, как сцена уедет
    anchors[4] = Math.min(anchors[4], sceneEnd - vh);
    // анимация идёт вместе с текстом: этап готов чуть раньше, чем текст встал на место,
    // а к моменту, когда текст почти ушёл под шапку, перестройка сделана на 62%: старое разобрано, фасад закрыт
    const ready = i => anchors[i] - vh * .18;
    knots = [[anchors[0], 0]];
    texts.forEach((t, i) => {
      if (i) knots.push([ready(i), i]);
      if (i === 4) return;
      if (i) knots.push([anchors[i], i + .07]);
      const b = t.getBoundingClientRect(), out = innerWidth < 860 ? anchors[i] + vh * .35 : b.top + scrollY + b.height * .75 - top.offsetHeight;
      knots.push([Math.max(anchors[i] + vh * .25, Math.min(out, ready(i + 1) - vh * .3)), i + .62]);
    });
    free = steps.map((s, i) => vh - parseFloat(getComputedStyle(s).paddingBottom) - texts[i].offsetHeight - 14);
    if (gl) gl.resize(free);
  }
  function position() {
    const y = scrollY;
    for (let i = 1; i < knots.length; i++) if (y < knots[i][0]) { const [a, p] = knots[i - 1], [b, q] = knots[i]; return p + (q - p) * Math.max(0, (y - a) / (b - a)); }
    return steps.length - 1;
  }
  $$('a[href^="#s"]').forEach(a => {
    const i = a.hash === '#stages' ? 1 : +a.hash.slice(2);
    if (i) a.addEventListener('click', e => { e.preventDefault(); scrollTo({ top: anchors[i], behavior: still.matches ? 'auto' : 'smooth' }); });
  });

  const tags = gl ? gl.labels.map(l => { const n = el('span', { textContent: l.text, className: l.axis ? 'axis' : l.soil ? 'soil' + (l.dark ? ' dk' : '') : 'tag' }); $('#labels').append(n); return n; }) : [];
  let r = 0, seen = true, start = 0, last = 0, ptr = [0, 0], ptrT = [0, 0], dirty = true, tone = '';

  function chrome(pos, bg) {
    const past = scrollY > sceneEnd - top.offsetHeight - rail.offsetHeight - 24;
    const lum = bg ? bg[0] * .3 + bg[1] * .59 + bg[2] * .11 : (pos > .5 && pos < 2.5 ? 0 : 1);
    const t = past ? 'solid' : lum < .55 ? 'light' : 'plain';
    if (t !== tone) { tone = t; top.classList.toggle('solid', past); top.classList.toggle('light', t === 'light'); rail.classList.toggle('light', t === 'light'); }
    rail.classList.toggle('off', pos < .45);
    links.forEach((a, i) => {
      a.style.setProperty('--p', Math.min(1, Math.max(0, pos - i)));
      if (Math.round(pos) === i + 1) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
    });
  }
  function tick(now) {
    requestAnimationFrame(tick);
    if (!gl) return;
    const dt = Math.min(.3, (now - last) / 1000); last = now;
    if (!start) start = now;
    const goal = position(), k = still.matches ? 1 : 1 - Math.exp(-dt * 11);
    const moving = Math.abs(goal - r) > .0004;
    r = moving ? r + (goal - r) * k : goal;
    ptr[0] += (ptrT[0] - ptr[0]) * k; ptr[1] += (ptrT[1] - ptr[1]) * k;
    const intro = still.matches ? 1 : 1 - Math.pow(1 - Math.min(1, (now - start) / 2600), 2.2);
    const active = moving || dirty || intro < 1 || (r > 2.4 && r < 3.7 && !still.matches) || Math.abs(ptrT[0] - ptr[0]) + Math.abs(ptrT[1] - ptr[1]) > .002;
    if (!seen || !active) return;
    dirty = false;
    const bg = gl.draw(r, intro, still.matches ? 0 : now / 1000, ptr);
    gl.labels.forEach((l, i) => {
      const near = Math.abs(r - l.stage) < .2;
      tags[i].style.opacity = near ? 1 : 0;
      if (near) { const p = gl.project(l.p); if (p) tags[i].style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)` + (l.left ? ' translateX(-100%) translateX(-10px)' : l.axis ? '' : l.soil ? ' translateY(-50%)' : ' translate(8px,-24px)'); }
    });
    chrome(r, bg);
  }
  if (gl) {
    new IntersectionObserver(e => { seen = e[0].isIntersecting; dirty = true; }).observe($('.stick'));
    if (matchMedia('(hover:hover)').matches && !still.matches)
      scene.addEventListener('pointermove', e => { ptrT = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); location.hash || (gl = null); $('.fallback').hidden = false; canvas.hidden = true; });
  } else {
    canvas.hidden = true; $('.fallback').hidden = false;
    steps.forEach(s => s.classList.remove('on-dark'));
  }
  // текст этапа растворяется у нижней границы шапки, а не проезжает под логотипом
  function dissolve() {
    const narrow = innerWidth < 860, foot = rail.getBoundingClientRect().top - 4;
    texts.forEach((t, i) => {
      // на узком экране здание стоит над текстом, поэтому текст растворяется под ним, а не едет по нему
      const h = narrow && gl ? free[i] - 32 : top.offsetHeight, b = t.getBoundingClientRect(), cut = h - b.top;
      if (b.top > innerHeight || b.bottom < -100) return;
      t.style.setProperty('--cut', Math.max(-60, cut).toFixed(0) + 'px');
      // снизу так же растворяется над шкалой этапов; у неподвижного текста маска не срабатывает
      t.style.setProperty('--low', i && b.bottom > foot ? Math.max(0, foot - b.top).toFixed(0) + 'px' : '9999px');
      t.style.visibility = b.bottom < h + 10 || (i && b.top > foot) ? 'hidden' : '';
    });
  }
  addEventListener('scroll', dissolve, { passive: true });
  addEventListener('scroll', () => { dirty = true; if (!gl || scrollY > sceneEnd - 200) chrome(gl ? r : 0); }, { passive: true });
  const remeasure = () => { measure(); dissolve(); dirty = true; };
  new ResizeObserver(remeasure).observe(scene);
  addEventListener('resize', remeasure);
  measure(); dissolve(); r = position(); chrome(gl ? r : 0);
  requestAnimationFrame(tick);

  /* ---------- объекты ---------- */
  const arts = $$('.oview article'), list = $('#olist'), dots = $('#dots'), NS = 'http://www.w3.org/2000/svg';
  list.setAttribute('role', 'tablist'); list.setAttribute('aria-label', 'Объекты');
  const items = arts.map((a, idx) => {
    const id = a.dataset.id, pics = $('.pics', a), imgs = pics ? $$('img', pics) : [];
    a.id = 'o-' + id; a.setAttribute('role', 'tabpanel'); a.setAttribute('aria-labelledby', 't-' + id);
    // галерея
    const frame = el('div', { className: 'frame' }), thumbs = el('div', { className: 'thumbs' });
    const show = n => { imgs.forEach((m, i) => { m.classList.toggle('on', i === n); m.setAttribute('aria-hidden', i !== n); }); [...thumbs.children].forEach((b, i) => b.setAttribute('aria-pressed', i === n)); };
    frame.append(...imgs);
    if (imgs.length > 1) imgs.forEach((m, i) => { const b = el('button', { type: 'button', onclick: () => show(i) }, el('img', { src: m.src, alt: '' })); b.setAttribute('aria-label', 'Фото ' + (i + 1) + ': ' + m.alt); thumbs.append(b); });
    if (pics) { pics.replaceWith(frame, thumbs); show(0); } else a.classList.add('bare');
    // строка списка
    const btn = el('button', { type: 'button', id: 't-' + id, onclick: () => pick(idx) }, el('b', { textContent: a.dataset.short }), el('span', { textContent: a.dataset.place }));
    if ('team' in a.dataset && !$('.ogroup', list)) { const h = el('p', { className: 'ogroup', textContent: 'Проекты, где работали наши сотрудники' }); h.setAttribute('role', 'presentation'); list.append(h); }
    btn.setAttribute('role', 'tab'); btn.setAttribute('aria-controls', a.id); list.append(btn);
    // точка на схеме: силуэт знака
    // схема МКАД: 565 и 979 единиц на градус; то, что дальше, прижато к краю в свою сторону
    const [lon, lat] = a.dataset.ll.split(',').map(Number), x = Math.max(8, Math.min(438, 293 + (lon - 37.606) * 565)), y = Math.max(26, Math.min(480, 275 - (lat - 55.7425) * 979)), g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'dot'); g.setAttribute('transform', `translate(${x} ${y})`);
    g.innerHTML = '<circle r="24" fill="transparent"/><path d="M-9 0V-13L0-24v7L9-9V0z"/>';
    const t = document.createElementNS(NS, 'text'), right = x > 250; t.textContent = a.dataset.place.includes('га') ? a.dataset.short : a.dataset.place;
    t.setAttribute('x', x > 400 ? 8 : right ? 0 : 20); t.setAttribute('y', right ? 30 : -4); if (right) t.style.textAnchor = x > 400 ? 'end' : 'middle'; g.append(t);
    if ('area' in a.dataset) g.toggleAttribute('hidden', true);
    g.addEventListener('click', () => pick(idx)); dots.append(g);
    return { a, btn, g };
  });
  let city = null;
  function pick(n, scroll = true) {
    items.forEach((o, i) => {
      const on = i === n; o.a.classList.toggle('on', on); o.g.classList.toggle('on', on);
      o.btn.setAttribute('aria-selected', on); o.btn.tabIndex = on ? 0 : -1;
      if (on) { dots.append(o.g); if (scroll) { if (list.scrollWidth > list.clientWidth) list.scrollTo({ left: o.btn.offsetLeft - 20, behavior: 'smooth' }); else if (list.scrollHeight > list.clientHeight) { const d = o.btn.offsetTop - list.offsetTop; if (d < list.scrollTop + 40 || d > list.scrollTop + list.clientHeight - 80) list.scrollTo({ top: d - list.clientHeight / 2, behavior: 'smooth' }); } } }
    });
    if (city && scroll) city.go(n);
  }
  list.addEventListener('keydown', e => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault();
    const vis = items.filter(o => !o.btn.hidden), at = vis.findIndex(o => o.btn === document.activeElement), nx = vis[(at + step + vis.length) % vis.length];
    pick(items.indexOf(nx)); nx.btn.focus();
  });
  const fbtn = $$('.filter button');
  fbtn.forEach(b => b.onclick = () => {
    fbtn.forEach(x => x.setAttribute('aria-pressed', x === b));
    items.forEach(o => { const h = b.dataset.f !== 'all' && !o.a.dataset.cat.split(' ').includes(b.dataset.f); o.btn.hidden = h; o.g.toggleAttribute('hidden', h || 'area' in o.a.dataset); });
    list.scrollTo(0, 0);
    const og = $('.ogroup', list); if (og) og.hidden = items.every(o => !('team' in o.a.dataset) || o.btn.hidden);
    if (city) city.show(i => !items[i].btn.hidden);
    if (items.find(o => o.a.classList.contains('on')).btn.hidden) pick(items.findIndex(o => !o.btn.hidden));
  });
  pick(0, false);

  /* ---------- 3D-карта ---------- */
  // Грузится, когда до раздела остаётся пара экранов. Если не вышло, остаётся обычный список со схемой МКАД.
  const sec = $('#objects'), box = $('#city');
  const pad = () => {
    if (innerWidth < 860) return { left: 0, right: 0, top: 170, bottom: 40 };
    const s = $('.side').getBoundingClientRect(), v = $('.oview').getBoundingClientRect();
    return { left: s.right, right: innerWidth - v.left, top: 60, bottom: 0 };
  };
  new IntersectionObserver(async (e, io) => {
    if (!e.some(x => x.isIntersecting)) return;
    io.disconnect(); sec.classList.add('live');
    try {
      const data = items.map(o => { const d = o.a.dataset; return { id: d.id, name: d.short, place: d.place, ll: d.ll.split(',').map(Number), view: d.view.split(',').map(Number), building: 'building' in d, area: 'area' in d }; });
      city = await SRMap.create(box, data, { onPick: i => pick(i), padding: pad, still: () => still.matches });
      city.show(i => !items[i].btn.hidden); city.go(items.findIndex(o => o.a.classList.contains('on')));
      sec.classList.add('ready'); $('#whole').onclick = () => city.all();
      new IntersectionObserver((v, o) => { if (v[0].isIntersecting) { o.disconnect(); city.start(); } }, { threshold: .35 }).observe(box);
    } catch (err) { console.warn('3D-карта недоступна:', err.message); city = null; box.replaceChildren(); sec.classList.remove('live', 'ready'); }
  }, { rootMargin: '1600px 0px' }).observe(sec);

  /* ---------- реквизиты ---------- */
  $('#copy').onclick = async e => {
    const b = e.currentTarget, dt = $$('#req dt'), text = [$('#req h3').textContent, ...dt.map(d => d.textContent + ': ' + d.nextElementSibling.textContent)].join('\n');
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch (_) {
      const t = el('textarea', { value: text }); document.body.append(t); t.select(); ok = document.execCommand('copy'); t.remove();
    }
    b.textContent = ok ? 'Реквизиты скопированы' : 'Не удалось скопировать'; setTimeout(() => { b.textContent = 'Скопировать реквизиты'; }, 2200);
  };

  /* ---------- форма ---------- */
  const form = $('#form'), status = $('#status');
  const TOPIC = {
    project: ['Что нужно построить или благоустроить', 'Приложить ТЗ или смету'],
    supply: ['Какие работы или материалы предлагаете', 'Приложить предложение или прайс'],
    job: ['Кем работаете и какой опыт', 'Приложить резюме']
  };
  const topic = v => { form.topic.value = v; $('#msgl').textContent = TOPIC[v][0]; $('#filel').textContent = TOPIC[v][1]; };
  form.addEventListener('change', e => { if (e.target.name === 'topic') topic(e.target.value); });
  $$('[data-topic]').forEach(a => a.addEventListener('click', () => topic(a.dataset.topic)));

  const phone = $('#phone');
  phone.addEventListener('input', () => {
    let d = phone.value.replace(/\D/g, ''); if (!d) return;
    if (phone.selectionStart !== phone.value.length) return;
    if (d[0] === '8') d = '7' + d.slice(1); if (d[0] === '9') d = '7' + d; if (d[0] !== '7') return;
    d = d.slice(0, 11);
    phone.value = '+7' + (d.length > 1 ? ' ' + d.slice(1, 4) : '') + (d.length > 4 ? ' ' + d.slice(4, 7) : '') + (d.length > 7 ? '-' + d.slice(7, 9) : '') + (d.length > 9 ? '-' + d.slice(9) : '');
  });
  const MAX = 20 * 1024 * 1024, HINT = $('#filen').textContent;
  $('#file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f && f.size > MAX) { e.target.value = ''; $('#filen').textContent = 'Файл больше 20 МБ, выберите поменьше'; return; }
    $('#filen').textContent = f ? f.name : HINT;
  });
  const fail = (input, text) => {
    const box = input.closest('.f'); $('.err', box)?.remove(); box.classList.toggle('bad', !!text); input.setAttribute('aria-invalid', !!text);
    if (text) { const e = el('span', { className: 'err', id: input.id + '-err', textContent: text }); box.append(e); input.setAttribute('aria-describedby', e.id); } else input.removeAttribute('aria-describedby');
    return !!text;
  };
  form.addEventListener('submit', async e => {
    e.preventDefault(); status.textContent = '';
    const name = $('#name'), agree = $('#agree');
    const b1 = fail(name, name.value.trim() ? '' : 'Напишите, как к вам обращаться');
    const b2 = fail(phone, phone.value.replace(/\D/g, '').length >= 11 ? '' : 'Укажите телефон полностью, 11 цифр');
    const b3 = !agree.checked; agree.closest('label').classList.toggle('bad', b3);
    if (b1 || b2 || b3) { (b1 ? name : b2 ? phone : agree).focus(); if (b3 && !b1 && !b2) status.textContent = 'Нужно согласие на обработку данных'; return; }
    if (!FORM_ENDPOINT) { status.textContent = 'Это макет сайта: форма заполнена верно, но заявка никуда не отправлена.'; return; }
    const btn = $('button[type=submit]', form); btn.disabled = true;
    try {
      const res = await fetch(FORM_ENDPOINT, { method: 'POST', body: new FormData(form) });
      if (!res.ok) throw new Error(res.status);
      form.reset(); topic('project'); $('#filen').textContent = HINT; status.textContent = 'Заявка отправлена. Перезвоним по указанному номеру.';
    } catch (_) { status.textContent = 'Не удалось отправить. Позвоните нам: 8 (499) 550-15-05.'; }
    btn.disabled = false;
  });
})();
