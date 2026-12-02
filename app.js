// AgroVigía · página pública. Funciona desde GitHub Pages (config.js) o desde el equipo local.
const LOCAL = ['127.0.0.1', 'localhost'].includes(location.hostname);
const CFG = (window.AGRO_CONFIG?.apiBase || '').trim();
const OVERRIDE = new URLSearchParams(location.search).get('api');
let API = (LOCAL && OVERRIDE) ? OVERRIDE.replace(/\/$/, '')
  : (LOCAL && location.port === '5000') ? ''
  : (CFG && !CFG.includes('REEMPLAZA')) ? CFG.replace(/\/$/, '') : (LOCAL ? 'http://127.0.0.1:5000' : null);

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = v => v == null ? '—' : v;
const when = v => { if (!v) return '—'; const d = new Date(v); return isNaN(d) ? '—' : d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }); };
const ago = v => { const d = (Date.now() - new Date(v)) / 864e5; return !v || isNaN(d) ? '' : d < 1 ? 'hoy' : d < 2 ? 'ayer' : `hace ${Math.floor(d)} días`; };
const TOKEN = 'solapToken', CONV = 'solapConv', DAYN = ['Hoy', 'Mañana', 'Pasado'];
const token = () => localStorage.getItem(TOKEN);
let ME = null, DATA = null, DEMO = null, map, layer, baseLayers, markers = {}, selected = null, chartKey = 'humedad_suelo', firstFit = true, REG = null, regPuesto = null;

function toast(text, bad) { const t = $('#toast'); t.textContent = text; t.className = 'on' + (bad ? ' err' : ''); clearTimeout(t._h); t._h = setTimeout(() => t.className = '', 4000); }
async function api(path, opts = {}) {
  if (API === null) throw Error('El sistema está fuera de línea en este momento. Intenta de nuevo en unos minutos.');
  let r;
  try { r = await fetch(API + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(token() ? { Authorization: 'Bearer ' + token() } : {}) } }); }
  catch (_) { throw Error('El sistema está fuera de línea en este momento. Intenta de nuevo en unos minutos.'); }
  const j = await r.json().catch(() => ({ error: 'El servidor no respondió correctamente.' }));
  if (r.status === 401 && token() && !path.startsWith('/api/auth/login')) logout(true);
  if (!r.ok) throw Error(j.error || `Error ${r.status}`);
  return j;
}
const rainIcon = p => p >= 60 ? 'rain' : p >= 30 ? 'cloudsun' : 'sun';
const rainCls = p => p >= 70 ? 'hi' : p >= 40 ? 'mid' : '';
const initials = n => String(n || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

// ------------------------------------------------------------ mapa
function initMap() {
  if (!window.L) return;
  map = L.map('map', { zoomControl: true, tap: true, attributionControl: false }).setView([17.77, -92.6], 12);
  baseLayers = {
    calles: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }),
    satelite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' })
  };
  baseLayers.calles.addTo(map);
  layer = L.featureGroup().addTo(map);
}
const markerIcon = p => L.divIcon({ className: '', html: `<div class="mk ${esc(p.recomendacion.nivel)}"><span>${esc(p.codigo.replace(/\D/g, '').slice(-2))}</span></div>`, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30] });
function popup(p) {
  const f = p.pronostico?.dias;
  return `<b>${esc(p.codigo)} · ${esc(p.nombre)}</b><br><span class="muted">${esc(p.cultivo || 'Parcela')} · ${esc(p.hectareas)} ha${p.productor ? ' · ' + esc(p.productor) : ''}</span>
  <div class="pop-row"><span>${icon('droplet')}${esc(val(p.humedad_suelo))}%</span><span>${icon('thermo')}${esc(val(p.temperatura))} °C</span><span>${icon('rain')}${esc(val(p.lluvia_mm))} mm</span><span>${icon('sprout')}${esc(val(p.ndvi))}</span></div>
  ${f ? `<div class="pop-row"><span>${icon(rainIcon(f[0].prob_lluvia))}Hoy ${f[0].prob_lluvia}%</span><span>Mañana ${f[1].prob_lluvia}%</span></div>` : ''}
  <span class="badge ${esc(p.recomendacion.nivel)}">Riesgo ${esc(p.recomendacion.nivel)}</span>`;
}
function drawMap(rows) {
  if (!map) return;
  for (const p of rows) {
    if (p.latitud == null || p.longitud == null) continue;
    const ll = [Number(p.latitud), Number(p.longitud)];
    if (markers[p.codigo]) markers[p.codigo].setLatLng(ll).setIcon(markerIcon(p)).setPopupContent(popup(p));
    else markers[p.codigo] = L.marker(ll, { icon: markerIcon(p) }).bindPopup(popup(p)).on('click', () => openDetail(p.codigo, false)).addTo(layer);
  }
  const keep = new Set(rows.map(p => p.codigo));
  for (const c of Object.keys(markers)) if (!keep.has(c)) { layer.removeLayer(markers[c]); delete markers[c]; firstFit = true; }
  if (firstFit && layer.getLayers().length) { map.fitBounds(layer.getBounds(), { padding: [40, 40], maxZoom: 14 }); firstFit = false; }
}
$('#fitMap').onclick = () => layer?.getLayers().length && map.fitBounds(layer.getBounds(), { padding: [40, 40], maxZoom: 14 });
$('#layerBtn').onclick = () => { const sat = map.hasLayer(baseLayers.satelite); map.removeLayer(sat ? baseLayers.satelite : baseLayers.calles); (sat ? baseLayers.calles : baseLayers.satelite).addTo(map); $('#layerBtn span').textContent = sat ? 'Satélite' : 'Calles'; };
$('#expandMap').onclick = async () => {
  const c = $('#mapCard');
  try { if (document.fullscreenElement) { await document.exitFullscreen(); screen.orientation?.unlock?.(); } else { await c.requestFullscreen(); try { await screen.orientation?.lock?.('landscape'); } catch (_) { } } }
  catch (_) { c.classList.toggle('expanded'); }
  setTimeout(() => map?.invalidateSize(), 250);
};
document.addEventListener('fullscreenchange', () => setTimeout(() => map?.invalidateSize(), 200));
addEventListener('orientationchange', () => setTimeout(() => map?.invalidateSize(), 300));

// ------------------------------------------------------------ datos
function fcChips(p) {
  const f = p.pronostico; if (!f) return '';
  return `<span class="fcl">${f.dias.slice(0, 3).map((d, i) => `<span class="chip-fc ${rainCls(d.prob_lluvia)}">${icon(rainIcon(d.prob_lluvia))}${DAYN[i]} ${d.prob_lluvia}%</span>`).join('')}</span>`;
}
function render(d) {
  const s = d.estadisticas;
  $('#parcelCount').textContent = s.parcelas; $('#areaCount').textContent = Number(s.hectareas).toFixed(1);
  // Visitante sin cuenta: solo totales de la portada; los datos de parcelas son para cuentas aprobadas.
  if (d.alcance === 'publico') { $('#sensorCount').textContent = s.sensores; $('#readCountKpi').textContent = s.lecturas; return; }
  DATA = d;
  $('#sensorCount').textContent = s.sensores; $('#alertCount').textContent = s.alertas_pendientes;
  $('#lastReading').textContent = `${when(s.ultima_lectura)} (${ago(s.ultima_lectura)})`;
  $('#updatedAt').textContent = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $('#readingCount').textContent = `${s.lecturas} lecturas registradas`;
  $('#parcelList').innerHTML = d.parcelas.map(p => `<button class="parcel ${selected === p.codigo ? 'on' : ''}" data-code="${esc(p.codigo)}">
      <span><span class="name">${esc(p.codigo)} · ${esc(p.nombre)}</span><br><small>${esc(p.cultivo || 'Cultivo sin especificar')} · ${esc(p.hectareas)} ha${p.productor ? ' · ' + esc(p.productor) : ''}</small></span>
      <span class="badge ${esc(p.recomendacion.nivel)}">${esc(p.recomendacion.nivel)}</span>
      <span class="vals"><span>${icon('droplet')}${esc(val(p.humedad_suelo))}%</span><span>${icon('thermo')}${esc(val(p.temperatura))} °C</span><span>${icon('rain')}${esc(val(p.lluvia_mm))} mm</span><span>${icon('sprout')}NDVI ${esc(val(p.ndvi))}</span></span>
      ${fcChips(p)}<span class="recl">${esc(p.recomendacion.texto)} · <i>lectura ${esc(ago(p.fecha))}</i></span></button>`).join('') || '<p class="muted">No hay parcelas registradas.</p>';
  $('#fcTable').innerHTML = `<div class="fc-row head"><span>Parcela</span><span>Hoy</span><span>Mañana</span><span>Pasado</span><span class="a">Recomendación por clima</span></div>` +
    d.parcelas.map(p => { const f = p.pronostico?.dias; return `<div class="fc-row"><span class="p"><b>${esc(p.codigo)} · ${esc(p.nombre)}</b><small>${esc(p.cultivo || '')}</small></span>${f ? f.slice(0, 3).map(x => `<span class="c ${rainCls(x.prob_lluvia)}">${icon(rainIcon(x.prob_lluvia))}${x.prob_lluvia}%<small>${Math.round(x.tmin)}–${Math.round(x.tmax)}°</small></span>`).join('') : '<span class="c muted">—</span><span></span><span></span>'}<span class="a">${esc(p.recomendacion_clima || 'Pronóstico no disponible')}</span></div>`; }).join('');
  $('#readingRows').innerHTML = d.parcelas.map(p => `<tr><td><b>${esc(p.codigo)}</b> ${esc(p.nombre)}</td><td>${esc(when(p.fecha))}</td><td>${esc(val(p.humedad_suelo))}%</td><td>${esc(val(p.temperatura))}°</td><td>${esc(val(p.lluvia_mm))} mm</td><td>${esc(val(p.ndvi))}</td><td><span class="badge ${esc(p.recomendacion.nivel)}">${esc(p.recomendacion.nivel)}</span></td></tr>`).join('');
  const canAttend = ME && ME.permisos.includes('alertas');
  $('#alertList').innerHTML = d.alertas.map(a => `<div class="alert ${a.atendida ? 'done' : ''}"><span class="a-ic ${esc(a.nivel)}">${icon('alert')}</span><span class="t">${esc(a.codigo)} · ${esc(a.parcela)} <span class="badge ${esc(a.nivel)}">${esc(a.nivel)}</span>${a.atendida ? '<span class="badge">Atendida</span>' : ''}</span>
    <span><span class="m">${esc(a.mensaje)}</span><br><span class="muted sm">${esc(when(a.creada_en))}</span>${canAttend && !a.atendida ? ` <button class="btn sm" data-attend="${Number(a.id)}">${icon('check')}Marcar atendida</button>` : ''}</span></div>`).join('') || '<p class="muted">Sin alertas registradas.</p>';
  const sel = $('#chatParcel'), cur = (ME?.parcela) || sel.value || 'TODAS';
  sel.innerHTML = (d.alcance && !['todas', 'demo'].includes(d.alcance) ? '' : '<option value="TODAS">Todas las parcelas</option>') + d.parcelas.map(p => `<option value="${esc(p.codigo)}">${esc(p.codigo)} · ${esc(p.nombre)}</option>`).join('');
  sel.value = cur; if (!sel.value && sel.options.length) sel.selectedIndex = 0;
  drawMap(d.parcelas);
  if (selected) fillDetail();
}
function setStatus(kind, text) { const s = $('#liveStatus'); s.className = 'status ' + kind; s.querySelector('.txt').textContent = text; }
// Para visitantes solo se guardan los totales de la portada (sin datos de parcelas).
// Nunca se almacena la vista de una cuenta en la caché de visitantes.
const LAST_PUBLIC = 'agvPortadaV2';
try { localStorage.removeItem('agvDatosPublicosV1'); } catch (_) { }
let OFFLINE = false;
async function refresh() {
  try {
    const d = await api('/api/resumen');
    render(d); setStatus('live', 'En línea'); $('#demoBanner').hidden = true;
    if (OFFLINE) { toast('El sistema volvió a estar en línea.'); if (!ME) api('/api/auth/me').then(x => setUser(x.usuario)).catch(() => { }); }
    OFFLINE = false;
    if (!token()) { try { localStorage.setItem(LAST_PUBLIC, JSON.stringify({ t: new Date().toISOString(), d })); } catch (_) { } }
  } catch (e) {
    let saved = null;
    if (!token()) { try { saved = JSON.parse(localStorage.getItem(LAST_PUBLIC) || 'null'); } catch (_) { } }
    OFFLINE = true;
    setStatus('off', 'Fuera de línea');
    $('#demoBanner').hidden = false;
    $('#demoBanner').innerHTML = `${icon('info')}<span><b>Sistema fuera de línea por el momento.</b> ${saved ? `Se muestran los totales guardados (${esc(when(saved.t))}). ` : ''}Se actualizará solo en cuanto el sistema vuelva a estar activo.</span>`;
    if (saved && (!DATA || DATA._old)) render({ ...saved.d, _old: true });
  }
}
document.addEventListener('click', async e => {
  const p = e.target.closest('.parcel[data-code]'); if (p) openDetail(p.dataset.code, true);
  const a = e.target.closest('[data-attend]'); if (a) { try { await api(`/api/alertas/${a.dataset.attend}/atender`, { method: 'POST', body: '{}' }); toast('Alerta marcada como atendida'); refresh(); } catch (err) { toast(err.message, true); } }
  if (e.target.closest('[data-open-auth]')) { toggleChat(false); openAuth(); }
  if (e.target.closest('[data-open-register]')) openAuth('register');
  const c = e.target.closest('.chip[data-q]'); if (c) { if (/todas|general|compara|alertas|cada|sensores|días/i.test(c.dataset.q)) $('#chatParcel').value = 'TODAS'; $('#chatQuestion').value = c.dataset.q; send(); }
});

// ------------------------------------------------------------ detalle
async function openDetail(code, fly) {
  selected = code; document.querySelectorAll('.parcel').forEach(b => b.classList.toggle('on', b.dataset.code === code));
  if (!DATA?.parcelas.find(x => x.codigo === code)) return;
  if (fly && map && markers[code]) { map.flyTo(markers[code].getLatLng(), 16, { duration: .6 }); setTimeout(() => markers[code].openPopup(), 650); }
  $('#detail').hidden = false; fillDetail();
  try { $('#detail')._hist = (await api(`/api/parcelas/${encodeURIComponent(code)}/historial`)).lecturas; }
  catch (_) { $('#detail')._hist = []; }
  drawChart();
  if (fly) $('#detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function fillDetail() {
  const p = DATA.parcelas.find(x => x.codigo === selected); if (!p) return;
  $('#dKicker').textContent = `${p.codigo} · ${p.municipio || 'Macuspana'}`;
  $('#dTitle').textContent = p.nombre;
  $('#dSub').textContent = `${p.cultivo || 'Cultivo sin especificar'} · ${p.hectareas} ha${p.productor ? ' · ' + p.productor : ''} · última lectura ${when(p.fecha)} (${ago(p.fecha)})`;
  const g = [['droplet', 'Humedad del suelo', p.humedad_suelo, '%', 100], ['thermo', 'Temperatura', p.temperatura, '°C', 45], ['rain', 'Lluvia', p.lluvia_mm, 'mm', 120], ['sprout', 'NDVI (vigor)', p.ndvi, '', 1]];
  $('#dGauges').innerHTML = g.map(([ic, n, v, u, max]) => `<div class="gauge"><span class="gh">${icon(ic)}${n}</span><b>${esc(val(v))}<small> ${u}</small></b><div class="bar"><i style="width:${v == null ? 0 : Math.max(0, Math.min(100, v / max * 100))}%"></i></div></div>`).join('');
  const f = p.pronostico;
  $('#dForecast').innerHTML = f ? `<div class="fc-cards">${f.dias.slice(0, 3).map((d, i) => `<div class="fc ${rainCls(d.prob_lluvia)}"><span class="d">${DAYN[i]}</span><span class="v">${icon(rainIcon(d.prob_lluvia))}${d.prob_lluvia}%</span><small>${d.lluvia_mm} mm · ${Math.round(d.tmin)}–${Math.round(d.tmax)} °C</small></div>`).join('')}</div><p class="muted sm">Ahora: ${val(f.actual.temperatura)} °C · humedad del aire ${val(f.actual.humedad_aire)} % · Fuente: Open-Meteo</p>` : '<p class="muted sm">Pronóstico no disponible (el servidor no tiene Internet).</p>';
  $('#dRec').className = 'rec ' + p.recomendacion.nivel;
  $('#dRec').innerHTML = `<span><b>Sensores (${esc(p.recomendacion.nivel)}):</b> ${esc(p.recomendacion.texto)}</span>` + (p.recomendacion_clima ? `<span><b>Clima:</b> ${esc(p.recomendacion_clima)}</span>` : '');
  $('#dTeam').innerHTML = p.productor ? `${icon('user')} <b>Productor / responsable:</b> ${esc(p.productor)}` : '';
}
function drawChart() {
  const h = $('#detail')._hist || [], pts = h.map(r => ({ t: r.fecha, v: r[chartKey] == null ? null : Number(r[chartKey]) })).filter(x => x.v != null);
  const svg = $('#chart');
  if (pts.length < 2) { svg.innerHTML = '<text x="300" y="105" text-anchor="middle" fill="#8b9a93" font-size="14">Sin historial suficiente</text>'; $('#chartInfo').textContent = ''; return; }
  const vs = pts.map(x => x.v), mn = Math.min(...vs), mx = Math.max(...vs), rg = (mx - mn) || 1;
  const xy = pts.map((x, i) => [i / (pts.length - 1) * 580 + 10, 185 - (x.v - mn) / rg * 160]);
  const line = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const grid = [0, 1, 2, 3].map(i => `<line x1="10" x2="590" y1="${25 + i * 53.3}" y2="${25 + i * 53.3}" stroke="#e8eee9" vector-effect="non-scaling-stroke"/>`).join('');
  svg.innerHTML = `<defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2fbf86" stop-opacity=".28"/><stop offset="1" stop-color="#2fbf86" stop-opacity="0"/></linearGradient></defs>${grid}<polyline points="10,190 ${line} 590,190" fill="url(#cg)"/><polyline points="${line}" fill="none" stroke="#14845c" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/><circle cx="${xy.at(-1)[0]}" cy="${xy.at(-1)[1]}" r="4.5" fill="#14845c"/>`;
  $('#chartInfo').textContent = `${pts.length} lecturas · mín ${mn.toFixed(2)} · máx ${mx.toFixed(2)} · última ${vs.at(-1).toFixed(2)} (${when(pts.at(-1).t)})`;
}
$('#chartTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; chartKey = b.dataset.k; document.querySelectorAll('#chartTabs button').forEach(x => x.classList.toggle('on', x === b)); drawChart(); };
$('#dClose').onclick = () => { $('#detail').hidden = true; selected = null; document.querySelectorAll('.parcel').forEach(b => b.classList.remove('on')); };

// ------------------------------------------------------------ cuentas y registro
function openAuth(tab = 'login') { if (ME) { $('#teamCard').scrollIntoView({ behavior: 'smooth' }); return; } setTab(tab); authMsg(''); $('#authDialog').showModal(); }
function setTab(tab) { document.querySelectorAll('#authTabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab)); $('#loginForm').hidden = tab !== 'login'; $('#registerForm').hidden = tab !== 'register'; if (tab === 'register') startRegister(); }
$('#authTabs').onclick = e => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab); authMsg(''); } };
$('#accountBtn').onclick = () => openAuth();
function authMsg(t, ok) { const m = $('#authMessage'); m.textContent = t; m.className = 'auth-msg ' + (ok ? 'ok' : 'err'); }
const PUESTO_IC = { ayudante_campo: 'tractor', ayudante_agronomo: 'sprout', productor: 'home', estudiante: 'graduation' };
// Qué verá y qué podrá hacer cada puesto cuando el administrador lo apruebe (mismas reglas que my_parcel en App/app.py)
const PUESTO_VE = {
  ayudante_campo: ['La parcela de tu encargado: sensores, gráficas, pronóstico y alertas', 'Capturar lecturas, marcar alertas atendidas y preguntarle a Vigía sobre esa parcela'],
  productor: ['Solo tu parcela: cómo está, si va a llover y qué conviene hacer', 'Consultar y preguntarle a Vigía; no modificas datos'],
  estudiante: ['Todas las parcelas en solo lectura, sin nombres de productores', 'Aprender con Vigía cómo se interpretan los datos; no modificas nada'],
  ayudante_agronomo: ['La parcela que te asignen, con enfoque agronómico', 'Revisar alertas y recomendaciones con Vigía'],
};
function showStep(n) { document.querySelectorAll('.reg-step').forEach(s => s.hidden = s.dataset.step !== String(n)); }
async function startRegister() {
  showStep(1);
  if (!REG) { try { REG = await api('/api/registro/opciones'); } catch (e) { $('#puestoList').innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; } }
  $('#puestoList').innerHTML = REG.puestos.map(p => `<button type="button" class="puesto" data-p="${esc(p.codigo)}"><span class="o-ic">${icon(PUESTO_IC[p.codigo] || 'user')}</span><span><b>${esc(p.nombre)}</b><small>${esc(p.descripcion)}</small>${PUESTO_VE[p.codigo] ? `<span class="ve"><b>Verás:</b> ${esc(PUESTO_VE[p.codigo][0])}</span><span class="ve"><b>Podrás:</b> ${esc(PUESTO_VE[p.codigo][1])}</span>` : `<span class="r">Acceso: ${esc(p.rol_nombre)}</span>`}</span></button>`).join('') +
    '<p class="muted sm reg-note">¿Eres encargado de parcela, agrónomo o técnico principal del proyecto? Tu cuenta la crea el administrador; pídesela directamente.</p>';
}
$('#puestoList').onclick = e => {
  const b = e.target.closest('.puesto'); if (!b) return;
  regPuesto = REG.puestos.find(p => p.codigo === b.dataset.p);
  const sups = REG.supervisores.filter(s => regPuesto.supervisa_puestos.includes(s.puesto_codigo));
  $('#supBox').hidden = !sups.length; $('#parBox').hidden = !(regPuesto.requiere_parcela && !sups.length);
  $('#step2Title').textContent = sups.length ? '¿A quién apoyas?' : regPuesto.requiere_parcela ? '¿En qué parcela trabajas?' : 'Cuéntanos sobre ti';
  $('#rSup').innerHTML = sups.map(s => `<option value="${s.id}" data-par="${esc(s.parcela || '')}">${esc(s.nombre)} — ${esc(s.puesto)}${s.parcela ? ` (${esc(s.parcela)} · ${esc(s.parcela_nombre)})` : ''}</option>`).join('');
  $('#rPar').innerHTML = REG.parcelas.map(p => `<option value="${esc(p.codigo)}">${esc(p.codigo)} · ${esc(p.nombre)}</option>`).join('');
  syncParBox(); showStep(2);
};
// Si la persona a la que apoya no tiene parcela (p. ej. el técnico principal), se pregunta la parcela
function syncParBox() { const s = $('#rSup').selectedOptions[0]; $('#parBox').hidden = !(regPuesto.requiere_parcela && (!s || $('#supBox').hidden || !s.dataset.par)); }
$('#rSup').onchange = syncParBox;
document.querySelectorAll('[data-back]').forEach(b => b.onclick = () => showStep(b.dataset.back));
$('#toStep3').onclick = () => {
  if ($('#rMotivo').value.trim().length < 10) return authMsg('Explica brevemente por qué necesitas la cuenta (mínimo 10 caracteres).');
  authMsg('');
  const sup = !$('#supBox').hidden ? $('#rSup').selectedOptions[0]?.textContent : null, par = !$('#parBox').hidden ? $('#rPar').selectedOptions[0]?.textContent : null;
  $('#regSummary').innerHTML = `<b>Puesto:</b> ${esc(regPuesto.nombre)}${sup ? `<br><b>Apoyas a:</b> ${esc(sup)}` : ''}${par ? `<br><b>Parcela:</b> ${esc(par)}` : ''}${PUESTO_VE[regPuesto.codigo] ? `<br><b>Al aprobarse verás:</b> ${esc(PUESTO_VE[regPuesto.codigo][0])}` : ''}<br><b>Tu solicitud la aprueba el administrador.</b>`;
  showStep(3);
};
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  try { const x = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ usuario: $('#lUser').value, contrasena: $('#lPass').value }) }); await rememberLogin($('#lUser').value, $('#lPass').value, x.usuario.nombre); localStorage.setItem(TOKEN, x.token); setUser(x.usuario); refresh(); $('#authDialog').close(); e.target.reset(); toast(`Bienvenido, ${x.usuario.nombre}`); }
  catch (err) { authMsg(err.message); }
};
$('#registerForm').onsubmit = async e => {
  e.preventDefault();
  if ($('#rPass').value.length < 8) return authMsg('La contraseña debe tener al menos 8 caracteres.');
  if ($('#rPass').value !== $('#rPass2').value) return authMsg('Las contraseñas no coinciden.');
  try {
    const x = await api('/api/auth/registro', { method: 'POST', body: JSON.stringify({ nombre: $('#rName').value, usuario: $('#rUser').value, contrasena: $('#rPass').value, puesto: regPuesto.codigo, supervisor: $('#supBox').hidden ? null : $('#rSup').value, parcela: $('#parBox').hidden ? null : $('#rPar').value, motivo: $('#rMotivo').value }) });
    await rememberLogin($('#rUser').value, $('#rPass').value, $('#rName').value);
    $('#lUser').value = $('#rUser').value; e.target.reset(); setTab('login'); authMsg(x.mensaje, true);
  } catch (err) { authMsg(err.message); }
};
// Pide al navegador guardar usuario y contraseña (Chrome, Edge, Brave y Android lo ofrecen)
async function rememberLogin(id, password, name) {
  try { if (window.PasswordCredential && id && password) await navigator.credentials.store(new PasswordCredential({ id, password, name })); } catch (_) { }
}
function logout(expired) { localStorage.removeItem(TOKEN); sessionStorage.removeItem(CONV); ME = null; setUser(null); refresh(); if (expired) toast('Tu sesión terminó; vuelve a entrar.', true); }
$('#logout').onclick = () => { logout(); toast('Sesión cerrada'); };

function setUser(u) {
  ME = u;
  document.body.classList.toggle('member', !!u); document.body.classList.toggle('guest', !u);
  // Invitado a la presentación: además de las parcelas, ve la explicación del proyecto (video, cómo funciona, a quién ayuda)
  document.body.classList.toggle('visita', u?.puesto_codigo === 'invitado');
  $('#heroTitle').textContent = u ? `Hola, ${u.nombre.split(' ')[0]}.` : 'AgroVigía';
  const par = (u && (u.parcela || (u.alcance && !['todas', 'demo', 'ninguna'].includes(u.alcance) ? u.alcance : ''))) || '';
  const parTxt = par ? `${par}${u.parcela_nombre ? ' · ' + u.parcela_nombre : ''}` : '';
  // Mensaje de inicio de cada puesto: qué ve y qué le toca hacer
  const LEADS = {
    admin_general: 'Vista completa de las 4 parcelas: sensores, pronóstico, alertas y actividad del equipo. Las solicitudes de cuenta te esperan en «Mi espacio».',
    agronomo_principal: 'Ves todas las parcelas. Tu trabajo: interpretar humedad, lluvia y vigor (NDVI) para decidir riego, drenaje y sanidad, y atender las alertas.',
    tecnico_principal: 'Ves todas las parcelas. Tu trabajo: mantener los sensores al día, capturar lecturas y planear las visitas de campo según el clima.',
    responsable_parcela: `Eres responsable de la parcela ${parTxt}. Revisa sus sensores, captura las lecturas, atiende sus alertas y pregúntale a Vigía qué conviene hacer.`,
    ayudante_campo: `Apoyas${u?.supervisor ? ' a ' + u.supervisor : ' al encargado'} en la parcela ${parTxt}: visitas, lecturas y revisión de sensores. Vigía te orienta sobre esa parcela.`,
    ayudante_agronomo: `Apoyas al agrónomo${parTxt ? ' en la parcela ' + parTxt : ''}: revisa alertas y recomendaciones con Vigía.`,
    productor: `Aquí ves cómo está tu parcela ${parTxt}: si va a llover, cómo está la humedad y qué conviene hacer. Pregúntale a Vigía con tus propias palabras.`,
    estudiante: 'Bienvenido al recorrido de AgroVigía: ves las parcelas en solo lectura, sin nombres de productores. Pregúntale a Vigía cómo se interpreta cada dato.',
    invitado: 'Gracias por acompañarnos. Aquí conoces AgroVigía por dentro: el video, cómo funciona, cómo se integran sus partes y a quién ayuda; más abajo, las 4 parcelas con sus datos en solo lectura. Pregúntale a Vigía lo que quieras saber del proyecto.',
  };
  const lead = !u ? 'Monitoreo inteligente de parcelas en Macuspana, Tabasco: sensores de humedad, temperatura, lluvia y vigor de las plantas, pronóstico del clima, alertas a tiempo y un asistente que orienta a cada productor.'
    : u.alcance === 'ninguna' ? 'Tu cuenta todavía no tiene una parcela asignada. Pide al administrador que te asigne una para ver sus datos.'
    : LEADS[u.puesto_codigo] || (u.alcance === 'todas' ? 'Vista completa de todas las parcelas: sensores, pronóstico y alertas.' : `Aquí está la información de tu parcela ${parTxt}: sensores, gráficas, pronóstico y alertas.`);
  $('#heroLead').textContent = lead;
  if (u) setTimeout(() => map?.invalidateSize(), 150);
  if (!u) { DATA = null; selected = null; $('#detail').hidden = true; for (const c of Object.keys(markers)) { layer?.removeLayer(markers[c]); delete markers[c]; } firstFit = true; toggleChat(false); }
  $('#accountBtn').innerHTML = u ? `${icon('user')}<span>${esc(u.nombre.split(' ')[0])}</span>` : `${icon('user')}<span>Entrar</span>`;
  $('#guestBox').hidden = !!u; $('#rolePanel').hidden = !u; $('#chatLocked').hidden = !!u; $('#chatArea').hidden = !u;
  if (!u) { $('#chatMessages').innerHTML = ''; $('#roleActions').innerHTML = ''; if (DATA) render(DATA); return; }
  $('#meAvatar').textContent = initials(u.nombre); $('#staffName').textContent = u.nombre; $('#staffUser').textContent = '@' + u.username;
  $('#meTags').innerHTML = [[ 'shield', u.rol_nombre ], [ 'user', u.puesto ], [ 'pin', u.parcela ? `${u.parcela} · ${u.parcela_nombre}` : null ], [ 'users', u.supervisor ? `Apoya a ${u.supervisor}` : null ]].filter(x => x[1]).map(([i, t]) => `<span class="tag">${icon(i)}${esc(t)}</span>`).join('');
  const acts = $('#roleActions'), f = u.enfoque; acts.innerHTML = '';
  if (f) {
    acts.insertAdjacentHTML('beforeend', `<div class="tool"><h3>${icon('compass')}Tu enfoque: ${esc(f.titulo)}</h3><p>${esc(f.enfoque)}</p></div>`);
    $('#focusBox').innerHTML = `<button type="button" class="fh fold" id="foldBtn">${icon('sparkles')}Sugerencias<span class="fold-ic">${icon('chevron')}</span></button><div class="fold-body"><p>${esc(f.enfoque)}${u.parcela ? ` Tu parcela: <b>${esc(u.parcela)} · ${esc(u.parcela_nombre)}</b>.` : ''}</p><div class="chips">${f.sugerencias.map(s => `<button class="chip" data-q="${esc(s)}">${icon('sparkles')}${esc(s)}</button>`).join('')}</div></div>`;
  }
  if (u.permisos.includes('lecturas')) {
    acts.insertAdjacentHTML('beforeend', `<div class="tool"><h3>${icon('clipboard')}Registrar lectura de sensor</h3><form id="readForm" class="form"><label class="full">Sensor<select name="sensor_id" id="sensorSel"></select></label><label>Humedad %<input name="humedad_suelo" type="number" step="0.01" min="0" max="100" required></label><label>Temperatura °C<input name="temperatura" type="number" step="0.01" min="-20" max="70" required></label><label>Lluvia mm<input name="lluvia_mm" type="number" step="0.01" min="0" max="500" required></label><label>NDVI<input name="ndvi" type="number" step="0.001" min="-1" max="1" required></label><button class="btn primary full">${icon('check')}Guardar en PostgreSQL</button></form></div>`);
    api('/api/sensores').then(x => { $('#sensorSel').innerHTML = x.sensores.map(s => `<option value="${s.id}" ${s.parcela === u.parcela ? 'selected' : ''}>${esc(s.parcela)} · ${esc(s.parcela_nombre)} — ${esc(s.codigo)}</option>`).join(''); }).catch(err => toast(err.message, true));
    $('#readForm').onsubmit = async e => { e.preventDefault(); try { const r = await api('/api/lecturas', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); toast(`Lectura guardada · riesgo ${r.nivel}${r.alerta_id ? ' · alerta creada' : ''}`); e.target.querySelectorAll('input').forEach(i => i.value = ''); refresh(); } catch (err) { toast(err.message, true); } };
  }
  if (u.permisos.includes('alertas')) acts.insertAdjacentHTML('beforeend', `<div class="tool"><h3>${icon('bell')}Alertas</h3><p>Puedes marcar alertas como atendidas en «Alertas recientes».</p></div>`);
  if (u.rol === 'admin') { acts.insertAdjacentHTML('afterbegin', `<div class="tool"><h3>${icon('userplus')}Solicitudes de cuenta</h3><div id="webReq"><p class="muted sm">Cargando…</p></div></div>`); loadRequests(); }
  $('#chatParcel').value = u.parcela || 'TODAS'; if (!$('#chatParcel').value && $('#chatParcel').options.length) $('#chatParcel').selectedIndex = 0;
  if (DATA) render(DATA);
  emptyChat(); loadHistoryList(); loadTeam();
}
async function loadRequests() {
  const box = $('#webReq'); if (!box) return;
  try {
    const x = await api('/api/admin/solicitudes');
    const roles = Object.entries(x.roles);
    box.innerHTML = x.solicitudes.length ? x.solicitudes.map(s => `<div class="myteam" style="margin:8px 0 0"><div><b>${esc(s.nombre)}</b> <span class="muted sm">@${esc(s.username)} · ${esc(when(s.creado_en))}</span></div>
      <div class="me-tags" style="margin:0">${s.puesto ? `<span class="tag">${icon('user')}${esc(s.puesto)}</span>` : ''}${s.parcela ? `<span class="tag">${icon('pin')}${esc(s.parcela)}</span>` : ''}${s.supervisor ? `<span class="tag">${icon('users')}Apoya a ${esc(s.supervisor)}</span>` : ''}</div>
      ${s.motivo_registro ? `<p class="sm" style="margin:0">“${esc(s.motivo_registro)}”</p>` : ''}
      <div class="chat-top"><select id="wr${s.id}">${roles.map(([k, v]) => `<option value="${k}" ${k === s.rol ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select><button class="btn sm primary" data-wr="${s.id}" data-a="aprobar">${icon('check')}Aprobar</button><button class="btn sm danger" data-wr="${s.id}" data-a="rechazar">${icon('x')}Rechazar</button></div></div>`).join('') : '<p class="muted sm">No hay solicitudes pendientes.</p>';
  } catch (e) { box.innerHTML = `<p class="muted sm">${esc(e.message)}</p>`; }
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-wr]'); if (!b) return;
  try { await api('/api/admin/solicitudes/' + b.dataset.wr, { method: 'POST', body: JSON.stringify({ accion: b.dataset.a, rol: $('#wr' + b.dataset.wr)?.value }) }); toast(b.dataset.a === 'aprobar' ? 'Cuenta aprobada' : 'Solicitud rechazada'); loadRequests(); }
  catch (err) { toast(err.message, true); }
});
async function loadTeam() {
  const box = $('#myTeam'); box.innerHTML = '';
  try {
    const t = await api('/api/mi-equipo'); if (!t.parcela) return;
    const p = DATA?.parcelas.find(x => x.codigo === t.parcela.codigo);
    const person = m => `<span class="mt-p"><span class="avatar">${esc(initials(m.nombre))}</span><span><b>${esc(m.nombre)}</b><small>${esc(m.puesto || '')}</small></span></span>`;
    box.innerHTML = `<div class="myteam"><h3>${icon('pin')}Tu parcela: ${esc(t.parcela.codigo)} · ${esc(t.parcela.nombre)}</h3>
      ${p ? `<div class="vals"><span>${icon('droplet')}${esc(val(p.humedad_suelo))}%</span><span>${icon('thermo')}${esc(val(p.temperatura))} °C</span><span>${icon('rain')}${esc(val(p.lluvia_mm))} mm</span><span>${icon('sprout')}NDVI ${esc(val(p.ndvi))}</span><span class="badge ${esc(p.recomendacion.nivel)}">${esc(p.recomendacion.nivel)}</span></div>${fcChips(p)}<p class="muted sm" style="margin:0">${esc(p.recomendacion.texto)}</p>` : ''}
      ${t.responsable ? `<div><span class="kicker">Responsable</span><div class="mt-people">${person(t.responsable)}</div></div>` : ''}
      ${t.equipo.length ? `<div><span class="kicker">Equipo de la parcela</span><div class="mt-people">${t.equipo.map(person).join('')}</div></div>` : ''}
      ${t.alertas ? `<p class="sm" style="margin:0">${icon('bell')} ${t.alertas} alerta(s) pendiente(s) en tu parcela.</p>` : ''}
      <button class="btn sm" data-detail="${esc(t.parcela.codigo)}">${icon('chart')}Ver detalle completo</button></div>`;
  } catch (_) { }
}

// ------------------------------------------------------------ asistente
function md(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  let html = '', list = false;
  for (const raw of String(text).split('\n')) {
    const line = raw.trimEnd(), li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (li) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) html += `<h4>${inline(h[1])}</h4>`;
    else if (/^\s*(---+|\|?\s*:?-{3,})/.test(line)) continue;
    else if (line.startsWith('|')) html += `<p>${line.split('|').filter(Boolean).map(c => inline(c.trim())).join(' · ')}</p>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  return html + (list ? '</ul>' : '');
}
function setFold(open) { $('#focusBox').classList.toggle('closed', !open); }
function bubble(text, who, meta) {
  setFold(false);
  $('#chatMessages .empty-chat')?.remove();
  const d = document.createElement('div'); d.className = 'bubble ' + who;
  if (who === 'assistant') d.innerHTML = md(text); else d.textContent = text;
  $('#chatMessages').appendChild(d); d.scrollIntoView({ block: 'end', behavior: 'smooth' }); return d;
}
function emptyChat() { setFold(true); $('#chatMessages').innerHTML = `<div class="empty-chat">${icon('bot')}<br>Pregunta por una parcela o pide un <b>reporte de todas</b>. Respondo con los datos de sensores y el pronóstico de cada parcela.</div>`; }
async function loadHistoryList() { try { const x = await api('/api/ia/historial'); $('#historySelect').innerHTML = '<option value="">Anteriores…</option>' + x.conversaciones.map(c => `<option value="${esc(c.public_id)}">${esc(when(c.actualizada_en))} · ${esc(c.parcela || 'Todas')} · ${esc((c.titulo || '').slice(0, 40))}</option>`).join(''); } catch (_) { } }
$('#historySelect').onchange = async e => {
  if (!e.target.value) return;
  try { const x = await api('/api/ia/historial/' + e.target.value); $('#chatMessages').innerHTML = ''; $('#chatParcel').value = x.parcela || 'TODAS'; for (const m of x.mensajes) bubble(m.contenido, m.emisor === 'user' ? 'user' : 'assistant', m.emisor === 'user' ? '' : m.proveedor); sessionStorage.setItem(CONV, e.target.value); }
  catch (err) { toast(err.message, true); }
};
$('#chatParcel').onchange = () => { sessionStorage.removeItem(CONV); emptyChat(); $('#historySelect').value = ''; };
$('#newChat').onclick = () => { sessionStorage.removeItem(CONV); emptyChat(); $('#historySelect').value = ''; $('#chatQuestion').focus(); };
async function send() {
  const q = $('#chatQuestion').value.trim(), parcela = $('#chatParcel').value; if (!q) return;
  bubble(q, 'user'); $('#chatQuestion').value = ''; $('#sendQuestion').disabled = true;
  const wait = document.createElement('div'); wait.className = 'bubble assistant'; wait.innerHTML = '<span class="typing-dots"><i></i><i></i><i></i></span>'; $('#chatMessages').appendChild(wait); wait.scrollIntoView({ block: 'end' });
  try { const x = await api('/api/ia/chat', { method: 'POST', body: JSON.stringify({ pregunta: q, parcela, conversacion_id: sessionStorage.getItem(CONV) }) }); wait.remove(); sessionStorage.setItem(CONV, x.conversacion_id); bubble(x.respuesta, 'assistant', x.proveedor); loadHistoryList(); }
  catch (err) { wait.remove(); bubble(err.message, 'assistant', 'Aviso'); }
  finally { $('#sendQuestion').disabled = false; }
}
$('#sendQuestion').onclick = send;
$('#chatQuestion').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

document.addEventListener('click', e => { if (e.target.closest('#foldBtn')) setFold($('#focusBox').classList.contains('closed')); });
// ------------------------------------------------------------ burbuja del asistente
function toggleChat(open) { const o = open ?? $('#chatPanel').hidden; $('#chatPanel').hidden = !o; $('#fab').classList.toggle('open', o); if (o && ME) setTimeout(() => $('#chatQuestion').focus(), 50); }
$('#fab').onclick = () => toggleChat();
$('#cpClose').onclick = () => toggleChat(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#chatPanel').hidden) toggleChat(false); });
document.addEventListener('click', e => { const d = e.target.closest('[data-detail]'); if (d) openDetail(d.dataset.detail, true); });

// ------------------------------------------------------------ inicio
// En GitHub Pages, la dirección del sistema central se publica en tunel.json cada vez que se enciende
async function resolveApi() {
  if (LOCAL && (OVERRIDE || location.port === '5000')) return;
  try {
    const t = await fetch('tunel.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null);
    if (t) API = t.apiBase ? t.apiBase.replace(/\/$/, '') : null;
  } catch (_) { }
}
paintIcons();
initMap(); setUser(null);
(async () => {
  await resolveApi(); await refresh();
  setInterval(refresh, 5000);
  setInterval(async () => { if (OFFLINE) { await resolveApi(); } }, 30000);
  if (token()) api('/api/auth/me').then(x => { setUser(x.usuario); refresh(); }).catch(() => { });
})();
