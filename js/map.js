/* 3D-карта объектов: MapLibre GL JS + открытые данные OpenStreetMap (тайлы OpenFreeMap, ключ не нужен).
   SRMap.create(контейнер, объекты, { onPick, padding, still }) -> Promise<{ go(i), all(), show(ids), start() }>
   Границы государств намеренно не рисуются. */
(function () {
  'use strict';
  const LIB = ['https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl', 'https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl'];
  const SRI = { js: 'sha384-5+cfbwT0iiub6VsQAdn6yz16nr6sDiQoHx6tm4O8OVYXHYOxcffFmCJBL0dgdvGp', css: 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK' };
  const TILES = 'https://tiles.openfreemap.org/planet', FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const FAR = { center: [62, 57], zoom: 2.3, pitch: 0, bearing: 0 }; // отсюда начинается первый пролёт

  const tag = (name, props) => new Promise((ok, no) => { const n = Object.assign(document.createElement(name), props, { crossOrigin: 'anonymous', onload: ok, onerror: () => { n.remove(); no(new Error('не загрузилось: ' + (props.src || props.href))); } }); document.head.append(n); });
  // сеть может не отказать, а зависнуть, поэтому у каждой загрузки есть предел
  const within = (ms, list) => Promise.race([Promise.all(list), new Promise((_, no) => setTimeout(() => no(new Error('нет ответа за ' + ms / 1000 + ' с')), ms))]);
  async function library() {
    if (window.maplibregl) return;
    let err;
    for (const u of LIB) try {
      await within(8000, [tag('link', { rel: 'stylesheet', href: u + '.css', integrity: SRI.css }), tag('script', { src: u + '.js', integrity: SRI.js })]);
      return;
    } catch (e) { err = e; }
    throw err;
  }

  const C = { land: '#dde2e5', wood: '#93a67a', grass: '#b9c6a3', water: '#7ea5bd', road: '#ffffff', major: '#c3cbcf', rail: '#aeb7bb', ink: '#3a4246', blue: '#0071bc', cyan: '#00a0e3' };
  const z = (...s) => ['interpolate', ['exponential', 1.5], ['zoom'], ...s], cls = (...c) => ['match', ['get', 'class'], c, true, false];
  const NAME = ['coalesce', ['get', 'name:ru'], ['get', 'name']];

  function style(items) {
    const src = { source: 'osm' }, HT = ['coalesce', ['get', 'render_height'], 6];
    const tint = ['interpolate', ['linear'], HT, 0, '#f7f8f8', 30, '#eef1f2', 90, '#d9e0e4', 250, '#bfcbd2'];
    // тени домов: контур сдвинут от солнца на длину тени; три полупрозрачных шага дают мягкий край и затемнение у стен
    const shades = [[0, 8, 5], [8, 14, 11], [14, 24, 19], [24, 45, 34], [45, 999, 70]].flatMap(([a, b, h], i) => [.33, .66, 1].map((k, j) => {
      const at = zz => { const px = h * k * .95 * Math.pow(2, zz) / 44100; return ['literal', [px * .64, px * -.77]]; };
      return { id: 'shade' + i + j, type: 'fill', ...src, 'source-layer': 'building', filter: ['all', ['>=', HT, a], ['<', HT, b]], minzoom: 13.6,
        paint: { 'fill-color': '#4d6270', 'fill-antialias': false, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.6, 0, 14.6, .15], 'fill-translate-anchor': 'map', 'fill-translate': ['interpolate', ['exponential', 2], ['zoom'], 13, at(13), 18, at(18)] } };
    }));
    const label = (id, filter, min, max, size, font, extra) => Object.assign({ id, type: 'symbol', ...src, 'source-layer': 'place', filter, minzoom: min, maxzoom: max,
      layout: { 'text-field': NAME, 'text-font': [font], 'text-size': size, 'text-max-width': 8 }, paint: { 'text-color': C.ink, 'text-halo-color': 'rgba(238,240,240,.9)', 'text-halo-width': 1.6 } }, extra);
    return {
      version: 8, glyphs: FONTS, projection: { type: 'globe' },
      sources: { osm: { type: 'vector', url: TILES }, beams: { type: 'geojson', data: beams(items) }, built: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
      light: { anchor: 'map', position: [1.5, 220, 48], color: '#ffffff', intensity: .42 },
      sky: { 'sky-color': '#cfdbe2', 'horizon-color': '#eef0f0', 'fog-color': '#e9edee', 'sky-horizon-blend': .7, 'horizon-fog-blend': .7, 'fog-ground-blend': .55, 'atmosphere-blend': 0 },
      layers: [
        { id: 'land', type: 'background', paint: { 'background-color': C.land } },
        { id: 'grass', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('grass', 'farmland', 'wetland'), paint: { 'fill-color': C.grass, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, .25, 12, .6, 15, .9] } },
        { id: 'park', type: 'fill', ...src, 'source-layer': 'park', minzoom: 9, paint: { 'fill-color': C.grass, 'fill-opacity': .45 } },
        { id: 'wood', type: 'fill', ...src, 'source-layer': 'landcover', filter: cls('wood'), paint: { 'fill-color': C.wood, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, .35, 9, .55, 14, .85] } },
        { id: 'water', type: 'fill', ...src, 'source-layer': 'water', paint: { 'fill-color': C.water } },
        { id: 'stream', type: 'line', ...src, 'source-layer': 'waterway', minzoom: 5, paint: { 'line-color': C.water, 'line-width': z(6, .6, 12, 1.2, 16, 6) } },
        { id: 'pier', type: 'fill', ...src, 'source-layer': 'transportation', filter: ['all', ['==', ['geometry-type'], 'Polygon'], cls('pier', 'path', 'bridge')], paint: { 'fill-color': '#f2f3f2' } },
        { id: 'path', type: 'line', ...src, 'source-layer': 'transportation', filter: cls('path', 'track'), minzoom: 14, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#f3f2ec', 'line-width': z(14, .8, 17, 5) } },
        { id: 'street', type: 'line', ...src, 'source-layer': 'transportation', filter: cls('minor', 'service', 'tertiary'), minzoom: 11, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.road, 'line-width': z(11, .5, 14, 2, 17, 13) } },
        { id: 'major', type: 'line', ...src, 'source-layer': 'transportation', filter: cls('motorway', 'trunk', 'primary', 'secondary'), minzoom: 5, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['interpolate', ['linear'], ['zoom'], 6, '#b6c0c5', 13, C.major], 'line-width': z(5, .5, 10, 1.6, 14, 6, 17, 26) } },
        { id: 'rail', type: 'line', ...src, 'source-layer': 'transportation', filter: cls('rail', 'transit'), minzoom: 11, paint: { 'line-color': C.rail, 'line-width': z(11, .6, 16, 2.5) } },
        ...shades,
        // леса и дома вырастают, когда камера подлетает
        { id: 'trees', type: 'fill-extrusion', ...src, 'source-layer': 'landcover', filter: cls('wood'), minzoom: 13.5, paint: { 'fill-extrusion-pattern': 'crowns', 'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.6, 7], 'fill-extrusion-opacity': .96 } },
        { id: 'houses', type: 'fill-extrusion', ...src, 'source-layer': 'building', filter: ['!', ['has', 'hide_3d']], minzoom: 13, paint: {
          'fill-extrusion-color': tint, 'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.3, ['coalesce', ['get', 'render_height'], 6]], 'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.3, ['coalesce', ['get', 'render_min_height'], 0]] } },
        { id: 'built', type: 'fill-extrusion', source: 'built', minzoom: 13, paint: { 'fill-extrusion-color': C.blue, 'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.3, ['get', 'h']] } },
        { id: 'beams', type: 'fill-extrusion', source: 'beams', minzoom: 12, paint: { 'fill-extrusion-color': C.cyan, 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-opacity': .3 } },
        label('district', cls('suburb', 'quarter', 'village', 'hamlet'), 11, 14.2, 13, 'Noto Sans Regular'),
        label('town', cls('town'), 7.5, 13, ['interpolate', ['linear'], ['zoom'], 8, 12, 12, 16], 'Noto Sans Regular'),
        label('city', cls('city'), 3, 12, ['interpolate', ['linear'], ['zoom'], 3, 12, 10, 21], 'Noto Sans Bold')
      ]
    };
  }
  function beams(items) {
    return { type: 'FeatureCollection', features: items.filter(o => !o.area).map(o => {
      const r = 7, k = 111320, c = Math.cos(o.ll[1] * Math.PI / 180), ring = Array.from({ length: 25 }, (_, i) => { const a = i / 24 * 6.28319; return [o.ll[0] + Math.cos(a) * r / k / c, o.ll[1] + Math.sin(a) * r / k]; });
      return { type: 'Feature', properties: { id: o.id, h: 170 }, geometry: { type: 'Polygon', coordinates: [ring] } };
    }) };
  }

  // текстура крон для лесных массивов
  function crowns() {
    const n = 128, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = n; x.fillStyle = '#7f9264'; x.fillRect(0, 0, n, n);
    let s = 11; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 520; i++) {
      const px = rnd() * n, py = rnd() * n, r = 2.5 + rnd() * 4, v = rnd();
      for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
        const g = x.createRadialGradient(px + ox - r * .3, py + oy + r * .3, 0, px + ox, py + oy, r);
        g.addColorStop(0, v > .5 ? '#a3b487' : '#96a97a'); g.addColorStop(.7, '#8a9d6e'); g.addColorStop(1, 'rgba(104,122,82,.25)'); x.fillStyle = g; x.beginPath(); x.arc(px + ox, py + oy, r, 0, 7); x.fill();
      }
    }
    return x.getImageData(0, 0, n, n);
  }
  const inside = (p, ring) => { let r = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) r = !r; } return r; };

  async function create(box, items, opt) {
    if (!document.createElement('canvas').getContext('webgl2')) throw new Error('нет WebGL2');
    // без данных карты библиотека не нужна: проверяем их первыми, чтобы сразу показать запасную схему
    await within(8000, [fetch(TILES).then(r => { if (!r.ok) throw new Error('данные карты: ' + r.status); return r.json(); })]);
    await library();
    const touch = matchMedia('(pointer:coarse)').matches;
    const map = new maplibregl.Map(Object.assign({
      container: box, style: style(items), attributionControl: false, maxPitch: 70, minZoom: 1.5, maxZoom: 18, scrollZoom: false, cooperativeGestures: touch, fadeDuration: 200, canvasContextAttributes: { antialias: true, powerPreference: 'high-performance' },
      locale: { 'NavigationControl.ZoomIn': 'Приблизить', 'NavigationControl.ZoomOut': 'Отдалить', 'NavigationControl.ResetBearing': 'Повернуть на север', 'AttributionControl.ToggleAttribution': 'Источники карты', 'Map.Title': 'Карта объектов', 'CooperativeGesturesHandler.MobileHelpText': 'Двигайте карту двумя пальцами', 'CooperativeGesturesHandler.WindowsHelpText': 'Ctrl и колёсико меняют масштаб', 'CooperativeGesturesHandler.MacHelpText': '⌘ и колёсико меняют масштаб' }
    }, FAR, { padding: opt.padding() }));
    map.on('styleimagemissing', e => { if (e.id === 'crowns' && !map.hasImage('crowns')) map.addImage('crowns', crowns(), { pixelRatio: 2 }); });
    await new Promise((ok, no) => {
      // время считаем по кадрам: в фоновой вкладке карта не рисуется, и это не поломка
      let spent = 0, last = performance.now(), done = false;
      const beat = () => { const n = performance.now(); spent += Math.min(250, n - last); last = n; if (done) return; if (spent > 15000) no(new Error('карта не ответила за 15 секунд')); else requestAnimationFrame(beat); };
      beat(); map.once('load', () => { done = true; ok(); });
      map.on('error', e => { if (e.sourceId === 'osm' && !map.isSourceLoaded('osm') && !map.loaded()) console.warn('карта:', e.error && e.error.message); });
    }).catch(e => { map.remove(); throw e; });
    map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-left');
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-left');

    const marks = items.map((o, i) => {
      const n = document.createElement('button'); n.type = 'button'; n.className = 'pin'; n.tabIndex = -1; n.setAttribute('aria-hidden', 'true');
      n.innerHTML = '<i></i><span></span>'; n.lastChild.textContent = o.name; n.onclick = e => { e.stopPropagation(); opt.onPick(i); };
      return { n, m: new maplibregl.Marker({ element: n, anchor: 'bottom', subpixelPositioning: true }).setLngLat(o.ll).addTo(map) };
    });

    // издалека точки Москвы и области сливаются, вместо них одна общая
    const near = items.map((o, i) => i).filter(i => { const [x, y] = items[i].ll; return Math.hypot((x - 37.62) * 62, (y - 55.75) * 111) < 150; });
    const hub = document.createElement('button'); hub.type = 'button'; hub.className = 'pin hub'; hub.tabIndex = -1; hub.setAttribute('aria-hidden', 'true'); hub.innerHTML = '<i></i><span></span>';
    hub.onclick = e => { e.stopPropagation(); fly({ center: [37.45, 55.74], zoom: innerWidth < 860 ? 8.2 : 9, pitch: 35, bearing: 0, padding: opt.padding() }, 3200); };
    new maplibregl.Marker({ element: hub, anchor: 'bottom', subpixelPositioning: true }).setLngLat([37.62, 55.75]).addTo(map);
    // подписи соседних дальних точек по очереди сверху и снизу, чтобы не накрывали друг друга
    items.map((o, i) => i).filter(i => !near.includes(i)).sort((a, b) => items[a].ll[0] - items[b].ll[0]).forEach((i, k) => marks[i].n.classList.toggle('low', k % 2 === 1));
    let ok = () => true;
    function gather() {
      const wide = map.getZoom() < 7, live = near.filter(ok);
      box.classList.toggle('wide', wide); hub.hidden = !wide || live.length < 2;
      hub.lastChild.textContent = 'Москва и область: ' + live.length;
      marks.forEach((k, i) => { k.n.lastChild.textContent = wide ? items[i].place : items[i].name; k.n.hidden = !!items[i].area || !ok(i) || (!hub.hidden && near.includes(i)); });
      hub.classList.toggle('on', !hub.hidden && near.includes(cur));
    }

    // здание, которое построила компания: берём его контур из карты и красим в синий
    // первые куски карты упрощённые, поэтому контур уточняем, пока рядом со зданием не загрузятся подробные
    const built = new Map(), exact = new Set();
    function paintBuilt() {
      const full = map.getZoom() >= 14.2 && map.isSourceLoaded('osm');
      items.forEach(o => {
        if (!o.building || exact.has(o.id)) return;
        const parts = map.querySourceFeatures('osm', { sourceLayer: 'building' }).flatMap(f => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).map(p => ({ p, h: f.properties.render_height || 6 })));
        const area = r => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0));
        const hit = parts.filter(x => inside(o.ll, x.p[0])).sort((a, b) => area(b.p[0]) - area(a.p[0]))[0];
        if (!hit) return;
        const found = [];
        // вместе с контуром красим и части здания, которые стоят внутри него: у них своя высота
        const mid = r => r.reduce((s, a) => [s[0] + a[0] / r.length, s[1] + a[1] / r.length], [0, 0]);
        parts.filter(x => x === hit || inside(mid(x.p[0]), hit.p[0])).forEach(x => {
          const c = mid(x.p[0]), big = x.p.map(ring => ring.map(p => [c[0] + (p[0] - c[0]) * 1.012, c[1] + (p[1] - c[1]) * 1.012]));
          found.push({ type: 'Feature', properties: { id: o.id, h: x.h + .4 }, geometry: { type: 'Polygon', coordinates: big } });
        });
        built.set(o.id, found); if (full) exact.add(o.id);
        map.getSource('built').setData({ type: 'FeatureCollection', features: [...built.values()].flat() });
      });
    }
    const need = items.filter(o => o.building).length;
    if (need) for (const ev of ['idle', 'moveend', 'sourcedata']) map.on(ev, e => { if (exact.size < need && map.getZoom() > 13.5 && (ev !== 'sourcedata' || e.sourceId === 'osm')) paintBuilt(); });

    let started = false, cur = 0, token = 0;
    // после прилёта камера медленно обходит объект; любое действие пользователя её останавливает
    function orbit(my) { if (my === token && !opt.still() && !document.hidden) map.easeTo({ bearing: map.getBearing() + 26, duration: 36000, easing: t => 1 - Math.pow(1 - t, 1.6), essential: false }); }
    function fly(to, ms) {
      const my = ++token; map.stop();
      if (opt.still()) { map.jumpTo(to); return; }
      map.flyTo(Object.assign({ duration: ms, curve: 1.5, essential: true }, to));
      if (to.zoom > 13) map.once('moveend', () => setTimeout(() => orbit(my), 500));
    }
    const mark = i => { marks.forEach((k, j) => k.n.classList.toggle('on', j === i)); gather(); };
    map.on('zoom', () => { if ((map.getZoom() < 7) !== box.classList.contains('wide')) gather(); });
    function go(i, first) {
      cur = i; mark(i); if (!started && !first) return;
      const o = items[i], from = map.getCenter(), km = from.distanceTo(new maplibregl.LngLat(o.ll[0], o.ll[1])) / 1000;
      fly({ center: o.ll, zoom: o.view[0] - (innerWidth < 860 ? .7 : 0), pitch: o.view[1], bearing: o.view[2], padding: opt.padding() }, first ? 8500 : Math.min(8000, 2600 + Math.log2(1 + km) * 850));
    }
    function all() {
      started = true;
      const b = new maplibregl.LngLatBounds(); items.forEach((o, i) => { if (ok(i)) b.extend(o.ll); });
      const c = map.cameraForBounds(b, { padding: innerWidth < 860 ? 50 : { top: 70, bottom: 70, left: 130, right: 60 }, maxZoom: 13 });
      // на глобусе подбор рамки слишком отдаляет камеру, для дальних точек считаем масштаб сами
      const p = opt.padding(), span = b.getEast() - b.getWest(), room = innerWidth - p.left - p.right;
      if (span > 15) fly({ center: [b.getCenter().lng, b.getCenter().lat + 2], zoom: Math.log2(room * .64 * 360 / 512 / span), pitch: 0, bearing: 0, padding: p }, 4200);
      else fly({ center: c.center, zoom: c.zoom - .2, pitch: 30, bearing: 0, padding: p }, 4200);
    }
    box.addEventListener('pointerdown', () => { token++; });
    // ширина окна изменилась: свободное место между списком и карточкой стало другим
    let width = innerWidth, wait = 0;
    addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; clearTimeout(wait); wait = setTimeout(() => { if (started) go(cur); }, 400); });
    return {
      map, go, all,
      start() { if (!started) { started = true; setTimeout(() => go(cur, true), 1100); } },
      show(fn) { ok = fn; gather(); map.setFilter('beams', ['in', ['get', 'id'], ['literal', items.filter((_, i) => ok(i)).map(o => o.id)]]); },
      resize() { map.resize(); }
    };
  }
  window.SRMap = { create };
})();
