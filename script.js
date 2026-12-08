(() => {
const $ = id => document.getElementById(id);
const canvas = $('spaceCanvas'), ctx = canvas.getContext('2d');
const chart = $('historyCanvas'), chartCtx = chart.getContext('2d');
const mCanvas = $('mCanvas'), mCtx = mCanvas ? mCanvas.getContext('2d') : null;
const DURATION = 150;

const DEFAULT_CONFIG = {alt:188, velocity:7.78, fuel:54, battery:58, temp:95};
let config = {...DEFAULT_CONFIG};
let s, raf, last = 0, mult = 1, history = [], stars = [], angle = -.5;
let nextEvent = 12, eventLeft = 0, event = null, lastLog = -1;
let audioOn = true, audioCtx = null, eventActionDone = false, eventActionCount = 0;
let mobileEventTimeout = null;

const isMobile = () => window.innerWidth <= 900;

function tone(freq = 620, duration = .16, type = 'sine') {
  if (!audioOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(.12, audioCtx.currentTime + .015);
    g.gain.exponentialRampToValueAtTime(.0001, audioCtx.currentTime + duration);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + duration + .02);
  } catch (e) {}
}
function alarm() {
  tone(880, .18, 'square');
  setTimeout(() => tone(660, .22, 'square'), 180);
  setTimeout(() => tone(880, .25, 'square'), 410);
}
function time(t) {
  t = Math.floor(t);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
function log(msg, type = '') {
  const e = document.createElement('div'), t = document.createElement('time'), v = document.createElement('span');
  e.className = 'log-entry ' + type;
  t.textContent = time(s.elapsed);
  v.textContent = msg;
  e.append(t, v);
  $('logList').prepend(e);
  while ($('logList').children.length > 8) $('logList').lastChild.remove();
}

function reset() {
  cancelAnimationFrame(raf);
  s = {
    running:false, ended:false, elapsed:0,
    alt:config.alt, velocity:config.velocity,
    fuel:config.fuel, battery:config.battery,
    temp:config.temp, hull:100,
    panels:true, shield:false, flash:0
  };
  history = [{t:0, h:s.alt}];
  angle = -.5;
  nextEvent = 12; eventLeft = 0; event = null;
  eventActionDone = false; eventActionCount = 0; lastLog = -1;
  if (mobileEventTimeout) { clearTimeout(mobileEventTimeout); mobileEventTimeout = null; }

  // Desktop
  $('thrust').value = 38;
  $('thrustValue').textContent = '38';
  $('maneuver').value = 'raise';
  $('solarBtn').classList.add('active');
  $('shieldBtn').classList.remove('active');
  $('solarState').textContent = 'РАЗЛОЖЕНЫ · ЗАРЯД';
  $('shieldState').textContent = 'ВЫКЛЮЧЕНА';
  ['burnBtn','solarBtn','shieldBtn','repairBtn'].forEach(id => $(id).disabled = true);
  $('startBtn').disabled = false;
  $('startBtn').innerHTML = '<span>▶</span> НАЧАТЬ МИССИЮ';
  $('missionState').textContent = 'ОЖИДАНИЕ ЗАПУСКА';
  $('connection').textContent = 'СИСТЕМА АКТИВНА';
  $('eventTitle').textContent = 'ОПАСНОСТИ НЕ ОБНАРУЖЕНЫ';
  $('eventText').textContent = 'Сканирование космической погоды…';
  $('eventBox').classList.remove('danger');
  $('eventOverlay').classList.add('hidden');
  $('missionTime').textContent = '00:00 / 02:30';
  $('resultModal').classList.add('hidden');
  $('logList').innerHTML = '<div class="log-entry"><time>00:00</time><span>Ожидание запуска миссии…</span></div>';

  // Mobile
  if ($('mThrust')) {
    $('mThrust').value = 38;
    $('mThrustValue').textContent = '38%';
    $('mManeuver').value = 'raise';
    $('mSolarBtn').classList.add('active');
    $('mShieldBtn').classList.remove('active');
    ['mBurnBtn','mSolarBtn','mShieldBtn','mRepairBtn'].forEach(id => $(id).disabled = true);
    $('mEventPill').classList.add('hidden');
    $('mEventPill').classList.remove('done');
    $('mMissionState').textContent = 'ОЖИДАНИЕ';
    $('mMissionProgress').style.width = '0%';
    $('mTime').textContent = '00:00 / 02:30';
    ['mAltMetric','mTempMetric','mBatteryMetric','mFuelMetric','mHullMetric','mSpeedMetric'].forEach(id => {
      const el = $(id); if (el) el.classList.remove('warn','danger');
    });
  }
  updateUI();
  draw();
}

function syncSetupInputs() {
  if (!$('paramAltitude')) return;
  $('paramAltitude').value = config.alt;
  $('paramVelocity').value = config.velocity;
  $('paramFuel').value = config.fuel;
  $('paramBattery').value = config.battery;
}
function updateSetupRisk() {
  if (!$('setupRisk')) return;
  const alt = +$('paramAltitude').value, vel = +$('paramVelocity').value;
  const fuel = +$('paramFuel').value, bat = +$('paramBattery').value;
  let score = Math.abs(alt - 205) / 35 + Math.abs(vel - 7.78) / 0.17
            + Math.max(0, (60 - fuel) / 40) + Math.max(0, (70 - bat) / 50);
  const el = $('setupRisk');
  el.className = 'setup-risk';
  if (score < 0.5) { el.textContent = 'Сложность: низкая — хороший запас ресурсов'; el.classList.add('easy'); }
  else if (score > 1.4) { el.textContent = 'Сложность: высокая — ресурсов мало, действуй быстро'; el.classList.add('hard'); }
  else { el.textContent = 'Сложность: сбалансированная'; }
}
function showSetup() {
  cancelAnimationFrame(raf);
  if (s) s.running = false;
  document.body.classList.remove('in-game');
  $('appMain').classList.add('is-hidden');
  $('mobileGame').classList.add('hidden');
  $('setupScreen').classList.remove('is-hidden');
  $('resultModal').classList.add('hidden');
  $('eventOverlay').classList.add('hidden');
  syncSetupInputs(); updateSetupRisk();
}
function showGame() {
  document.body.classList.add('in-game');
  $('setupScreen').classList.add('is-hidden');
  if (isMobile()) {
    $('mobileGame').classList.remove('hidden');
    $('appMain').classList.add('is-hidden');
  } else {
    $('mobileGame').classList.add('hidden');
    $('appMain').classList.remove('is-hidden');
  }
  resizeAll();
  requestAnimationFrame(() => { resizeAll(); draw(); });
}
function startFromSetup(e) {
  e.preventDefault();
  const alt = Number($('paramAltitude').value), velocity = Number($('paramVelocity').value);
  const fuel = Number($('paramFuel').value), battery = Number($('paramBattery').value);
  const errors = [];
  if (!Number.isFinite(alt) || alt < 170 || alt > 240) errors.push('высота: 170–240 км.');
  if (!Number.isFinite(velocity) || velocity < 7.60 || velocity > 7.95) errors.push('скорость: 7,60–7,95 км/с.');
  if (!Number.isFinite(fuel) || fuel < 20 || fuel > 90) errors.push('топливо: 20–90%.');
  if (!Number.isFinite(battery) || battery < 20 || battery > 95) errors.push('батарея: 20–95%.');
  const err = $('setupError');
  if (errors.length) { err.textContent = 'Проверь параметры: ' + errors.join(' '); err.classList.remove('hidden'); return; }
  err.classList.add('hidden');
  config = {alt, velocity, fuel, battery, temp:95};
  showGame();
  reset();
  start();
}
function start() {
  if (s.running || s.ended) return;
  s.running = true;
  $('startBtn').disabled = true;
  $('startBtn').textContent = 'МИССИЯ ВЫПОЛНЯЕТСЯ';
  ['burnBtn','solarBtn','shieldBtn','repairBtn'].forEach(id => $(id).disabled = false);
  $('missionState').textContent = 'МИССИЯ ВЫПОЛНЯЕТСЯ';
  if ($('mBurnBtn')) {
    ['mBurnBtn','mSolarBtn','mShieldBtn'].forEach(id => $(id).disabled = false);
    $('mRepairBtn').disabled = true;
    $('mMissionState').textContent = 'МИССИЯ';
  }
  log('Запуск. Орбита нестабильна, запас ресурсов ограничен.', 'alert');
  last = performance.now();
  raf = requestAnimationFrame(loop);
}

function burn() {
  if (!s.running) return;
  let p = +$('thrust').value / 100, mode = $('maneuver').value, cost = 7 + p * 17;
  if (s.fuel < cost) { log('Недостаточно топлива для манёвра.', 'alert'); return; }
  if (mode === 'raise' && s.alt > 245) { log('Орбита уже выше безопасного коридора — разгон опасен.', 'alert'); return; }
  if (mode === 'brake' && s.alt < 175) { log('Торможение на низкой орбите может привести к сходу!', 'alert'); return; }
  s.fuel -= cost; s.flash = 1;
  if (mode === 'raise') {
    let gain = 8 + p * 39; s.alt += gain; s.velocity += p * .07; s.temp += 22 + p * 35;
    log(`Импульс разгона: +${gain.toFixed(0)} км, топливо −${cost.toFixed(0)}%.`, 'good');
  } else {
    let loss = 7 + p * 22; s.alt -= loss; s.velocity -= p * .05; s.temp += 45 + p * 75;
    log(`Тормозной импульс: −${loss.toFixed(0)} км. Корпус нагрелся!`, 'alert');
  }
  updateUI();
}
function panels() {
  if (!s.running) return;
  s.panels = !s.panels;
  if ((event === 'debris' || event === 'storm') && !s.panels) { eventActionDone = true; mobileEventDone(); }
  if (event === 'leak') { eventActionCount++; if (eventActionCount >= 2) { eventActionDone = true; mobileEventDone(); } }
  $('solarBtn').classList.toggle('active', s.panels);
  if ($('mSolarBtn')) $('mSolarBtn').classList.toggle('active', s.panels);
  $('solarState').textContent = s.panels ? 'РАЗЛОЖЕНЫ · ЗАРЯД' : 'СЛОЖЕНЫ · НЕТ ЗАРЯДА';
  log(s.panels ? 'Панели разложены: началась зарядка.' : 'Панели сложены: зарядка отключена.', s.panels ? 'good' : 'alert');
}
function shield() {
  if (!s.running) return;
  if (!s.shield && s.battery < 8) { log('Батарея слишком разряжена для теплозащиты!', 'alert'); return; }
  s.shield = !s.shield;
  if (event === 'flare' && s.shield) { eventActionDone = true; mobileEventDone(); }
  $('shieldBtn').classList.toggle('active', s.shield);
  if ($('mShieldBtn')) $('mShieldBtn').classList.toggle('active', s.shield);
  $('shieldState').textContent = s.shield ? 'ВКЛЮЧЕНА · ВЫСОКИЙ РАСХОД' : 'ВЫКЛЮЧЕНА';
  log(s.shield ? 'Теплозащита включена. Энергия быстро расходуется.' : 'Теплозащита отключена. Следи за температурой.', s.shield ? 'good' : 'alert');
}
function repair() {
  if (!s.running) return;
  if (s.fuel < 15 || s.battery < 20) { log('Для ремонта нужно минимум 15% топлива и 20% энергии.', 'alert'); return; }
  if (s.hull > 75) { log('Ремонт пока не требуется. Целостность выше 75%.', 'alert'); return; }
  s.fuel -= 15; s.battery -= 20; s.hull = Math.min(100, s.hull + 35);
  log('Аварийный ремонт выполнен: +35% целостности.', 'good');
  updateUI();
}

function mobileEventDone() {
  if (!isMobile()) return;
  const pill = $('mEventPill');
  if (!pill || pill.classList.contains('hidden') || pill.classList.contains('done')) return;
  pill.classList.add('done');
  $('mEventTitle').textContent = 'ДЕЙСТВИЕ ПРИНЯТО';
  $('mEventAction').textContent = 'Опасность отражается';
  if (mobileEventTimeout) clearTimeout(mobileEventTimeout);
  mobileEventTimeout = setTimeout(() => {
    pill.classList.add('hidden');
    pill.classList.remove('done');
    mobileEventTimeout = null;
  }, 1500);
}

function eventStart() {
  const pool = [
    {id:'storm', title:'СОЛНЕЧНАЯ БУРЯ', text:'Электроника перегружается, заряд почти не поступает.', action:'СЛОЖИ СОЛНЕЧНЫЕ ПАНЕЛИ', symbol:'☀', duration:10, msg:'Солнечная буря накрыла спутник.'},
    {id:'debris', title:'ОБЛАКО МИКРОЧАСТИЦ', text:'Поток обломков приближается к спутнику!', action:'НЕМЕДЛЕННО СЛОЖИ ПАНЕЛИ', symbol:'☄', duration:8, msg:'Обнаружено облако микрочастиц!'},
    {id:'flare', title:'ТЕРМИЧЕСКИЙ ВЫБРОС', text:'Температура корпуса стремительно растёт!', action:'ВКЛЮЧИ ТЕПЛОЗАЩИТУ', symbol:'♨', duration:9, msg:'Термический выброс направлен на спутник.'},
    {id:'leak', title:'УТЕЧКА ЭНЕРГИИ', text:'Повреждён контур питания — батарея быстро разряжается.', action:'ПЕРЕКЛЮЧИ ПАНЕЛИ ДВАЖДЫ', symbol:'⚡', duration:9, msg:'Обнаружена утечка в энергетическом контуре.'}
  ];
  let e = pool[Math.floor(Math.random() * pool.length)];
  event = e.id; eventLeft = e.duration; eventActionDone = false; eventActionCount = 0;

  $('eventTitle').textContent = e.title;
  $('eventText').textContent = e.text;
  $('eventBox').classList.add('danger');

  if (isMobile()) {
    $('eventOverlay').classList.add('hidden');
    const pill = $('mEventPill');
    pill.classList.remove('hidden', 'done');
    $('mEventIcon').textContent = e.symbol;
    $('mEventTitle').textContent = e.title;
    $('mEventAction').textContent = e.action;
    $('mEventCountdown').textContent = e.duration;
  } else {
    $('mEventPill').classList.add('hidden');
    $('alertTitle').textContent = e.title;
    $('alertDescription').textContent = e.text;
    $('alertAction').textContent = e.action;
    $('alertSymbol').textContent = e.symbol;
    $('eventCountdown').textContent = e.duration;
    $('eventOverlay').classList.remove('hidden');
  }
  alarm();
  log(e.msg, 'alert');
}

function end(win, reason) {
  if (s.ended) return;
  s.running = false; s.ended = true;
  $('missionState').textContent = win ? 'МИССИЯ ВЫПОЛНЕНА' : 'МИССИЯ ПРОВАЛЕНА';
  $('connection').textContent = win ? 'СИГНАЛ СТАБИЛЕН' : 'СИГНАЛ ПОТЕРЯН';
  ['burnBtn','solarBtn','shieldBtn','repairBtn'].forEach(id => $(id).disabled = true);
  $('startBtn').disabled = false;
  $('startBtn').innerHTML = '<span>↻</span> НОВАЯ МИССИЯ';
  $('resultEyebrow').textContent = win ? 'МИССИЯ ЗАВЕРШЕНА' : 'КРИТИЧЕСКОЕ СОБЫТИЕ';
  $('resultTitle').textContent = win ? 'СПУТНИК СПАСЁН' : 'СПУТНИК ПОТЕРЯН';
  $('resultText').textContent = reason;
  $('resultTime').textContent = time(s.elapsed);
  $('resultAltitude').textContent = s.alt.toFixed(0) + ' км';
  $('resultFuel').textContent = Math.round(s.fuel) + '%';
  $('againBtn').textContent = '↻ НОВАЯ ПОПЫТКА';
  log(reason, win ? 'good' : 'alert');
  $('eventOverlay').classList.add('hidden');
  if ($('mEventPill')) {
    $('mEventPill').classList.add('hidden');
    $('mEventPill').classList.remove('done');
  }
  if (mobileEventTimeout) { clearTimeout(mobileEventTimeout); mobileEventTimeout = null; }
  if ($('mBurnBtn')) {
    ['mBurnBtn','mSolarBtn','mShieldBtn','mRepairBtn'].forEach(id => $(id).disabled = true);
    $('mMissionState').textContent = win ? 'ВЫПОЛНЕНА' : 'ПРОВАЛЕНА';
  }
  $('resultModal').classList.remove('hidden');
}

function update(dt) {
  s.elapsed += dt;
  let density = Math.exp(-(s.alt - 118) / 37);
  let storm = event === 'storm' && eventLeft > 0;
  let debris = event === 'debris' && eventLeft > 0;
  let flare = event === 'flare' && eventLeft > 0;
  let leak = event === 'leak' && eventLeft > 0;

  let drag = (.12 + 3.2 * Math.pow(density, 1.55)) * (debris ? 1.55 : 1);
  s.alt -= drag * dt;

  let target = 65 + 1120 * Math.pow(density, 1.28) + (flare ? 420 : 0);
  let thermalRate = s.temp < target ? .95 : 1.05;
  let rate = (target - s.temp) * Math.min(1, dt * thermalRate);
  s.temp += rate * (s.temp > target ? 1.25 : (s.shield ? .16 : 1.0));

  let charge = s.panels ? (storm ? .02 : 1.65) : 0;
  let drain = .28 + (s.shield ? 1.75 : 0) + (leak ? 1.65 : 0) + (s.hull < 50 ? .35 : 0);
  s.battery = Math.max(0, Math.min(100, s.battery + (charge - drain) * dt));

  if (s.battery <= 0 && s.shield) {
    s.shield = false;
    $('shieldBtn').classList.remove('active');
    if ($('mShieldBtn')) $('mShieldBtn').classList.remove('active');
    $('shieldState').textContent = 'ОТКЛЮЧЕНА · НЕТ ЭНЕРГИИ';
    log('Батарея села — теплозащита аварийно отключена!', 'alert');
  }
  if (debris && s.panels) { s.hull -= 2.7 * dt; s.battery -= .65 * dt; }
  if (flare && !s.shield) s.hull -= 1.35 * dt;
  if (storm && s.panels) { s.battery -= .55 * dt; s.hull -= .22 * dt; }
  if (leak) s.battery -= .95 * dt;
  if (s.temp > 360) s.hull -= ((s.temp - 360) / 290) * .95 * dt;

  s.hull = Math.max(0, s.hull);
  s.flash = Math.max(0, s.flash - dt * 1.6);
  angle += dt * .16;

  if (eventLeft > 0) {
    eventLeft -= dt;
    const cd = Math.max(0, Math.ceil(eventLeft));
    $('eventCountdown').textContent = cd;
    if ($('mEventCountdown')) $('mEventCountdown').textContent = cd;
    if (eventLeft <= 0) {
      if (!eventActionDone) {
        if (event === 'debris') s.hull -= 24;
        if (event === 'storm') s.hull -= 8;
        if (event === 'flare') s.hull -= 18;
        if (event === 'leak') s.battery -= 18;
        log('Не успел отреагировать! Событие нанесло критический урон.', 'alert');
        tone(150, .5, 'sawtooth');
      }
      event = null;
      $('eventOverlay').classList.add('hidden');
      if ($('mEventPill')) {
        $('mEventPill').classList.add('hidden');
        $('mEventPill').classList.remove('done');
      }
      if (mobileEventTimeout) { clearTimeout(mobileEventTimeout); mobileEventTimeout = null; }
      $('eventBox').classList.remove('danger');
      $('eventTitle').textContent = 'ОПАСНОСТЬ МИНОВАЛА';
      $('eventText').textContent = 'Проверяй телеметрию: последствия могли остаться.';
      log('Опасное явление миновало.', 'good');
    }
  }
  if (s.elapsed >= nextEvent) { eventStart(); nextEvent += 12 + Math.random() * 9; }

  let sec = Math.floor(s.elapsed);
  if (sec % 2 === 0 && sec !== lastLog) {
    history.push({t:s.elapsed, h:s.alt});
    if (history.length > 100) history.shift();
    lastLog = sec;
  }

  if (s.alt <= 105) return end(false, 'Спутник вошёл в плотные слои атмосферы и разрушился.');
  if (s.temp >= 650) return end(false, 'Критический перегрев: температура превысила 650 °C.');
  if (s.hull <= 0) return end(false, 'Корпус разрушен из-за накопленных повреждений.');
  if (s.battery <= 0 && s.temp > 330) return end(false, 'Батарея разряжена, теплозащита недоступна — спутник перегрелся.');
  if (s.fuel <= 0 && s.alt < 175) return end(false, 'Топливо закончилось, а орбита уже неустойчива.');
  if (s.elapsed >= DURATION) {
    let win = s.alt >= 170 && s.alt <= 240 && s.temp < 500 && s.battery >= 15 && s.hull >= 65 && s.fuel >= 5;
    return end(win, win ? 'Ты удержал орбиту, сохранил корпус, энергию и запас топлива.' : 'Условия победы не выполнены: для победы нужны безопасная высота, холодный корпус, заряд и целый спутник.');
  }
  updateUI();
}

function loop(now) {
  if (!s.running) return;
  let dt = Math.min(.05, (now - last) / 1000) * mult;
  last = now;
  update(dt);
  draw();
  if (s.running) raf = requestAnimationFrame(loop);
}

function setMetricState(id, level) {
  const el = $(id);
  if (!el) return;
  el.classList.toggle('warn', level === 'warn');
  el.classList.toggle('danger', level === 'danger');
}
function updateUI() {
  // Desktop
  $('altitude').innerHTML = s.alt.toFixed(1) + ' <small>км</small>';
  $('mapAltitude').textContent = s.alt.toFixed(1) + ' км';
  $('speed').innerHTML = s.velocity.toFixed(2) + ' <small>км/с</small>';
  $('temperature').innerHTML = Math.round(s.temp) + ' <small>°C</small>';
  $('fuel').innerHTML = Math.round(s.fuel) + ' <small>%</small>';
  $('battery').innerHTML = Math.round(s.battery) + ' <small>%</small>';
  $('integrity').innerHTML = Math.round(s.hull) + ' <small>%</small>';
  $('altMeter').style.width = Math.max(0, Math.min(100, (s.alt - 100) / 300 * 100)) + '%';
  $('heatMeter').style.width = Math.min(100, s.temp / 650 * 100) + '%';
  $('fuelMeter').style.width = s.fuel + '%';
  $('batteryMeter').style.width = s.battery + '%';
  $('integrityMeter').style.width = s.hull + '%';
  $('repairBtn').disabled = !s.running || s.hull > 82 || s.fuel < 15 || s.battery < 20;
  $('solarState').textContent = !s.panels ? 'СЛОЖЕНЫ · ЗАРЯДКА ОТКЛЮЧЕНА' : (event === 'storm' ? 'БУРЯ · +0,05%/С' : 'ЗАРЯДКА +0,79%/С');
  $('missionTime').textContent = time(s.elapsed) + ' / 02:30';
  $('missionProgress').style.width = Math.min(100, s.elapsed / DURATION * 100) + '%';
  $('trend').textContent = s.alt > 240 ? 'СЛИШКОМ ВЫСОКАЯ' : s.alt < 170 ? 'КРИТИЧЕСКИ СНИЖАЕТСЯ' : 'В ДИАПАЗОНЕ ЦЕЛИ';
  $('mapStatus').textContent = s.alt < 135 ? 'КРИТИЧЕСКАЯ ВЫСОТА' : s.alt < 170 ? 'ОРБИТА НЕСТАБИЛЬНА' : s.alt > 240 ? 'ОРБИТА СЛИШКОМ ВЫСОКАЯ' : 'КОНТРОЛЬ ОРБИТЫ';

  // Mobile
  if ($('mAltitude')) {
    $('mAltitude').innerHTML = s.alt.toFixed(1) + '<small>км</small>';
    $('mTemp').innerHTML = Math.round(s.temp) + '<small>°C</small>';
    $('mBattery').innerHTML = Math.round(s.battery) + '<small>%</small>';
    $('mFuel').innerHTML = Math.round(s.fuel) + '<small>%</small>';
    $('mHull').innerHTML = Math.round(s.hull) + '<small>%</small>';
    $('mSpeed').textContent = s.velocity.toFixed(2);
    $('mTime').textContent = time(s.elapsed) + ' / 02:30';
    $('mMissionProgress').style.width = Math.min(100, s.elapsed / DURATION * 100) + '%';
    $('mMissionState').textContent = s.running ? 'МИССИЯ' : (s.ended ? 'ЗАВЕРШЕНА' : 'ОЖИДАНИЕ');

    $('mBurnBtn').disabled = !s.running;
    $('mSolarBtn').disabled = !s.running;
    $('mShieldBtn').disabled = !s.running;
    $('mRepairBtn').disabled = !s.running || s.hull > 82 || s.fuel < 15 || s.battery < 20;
    $('mSolarBtn').classList.toggle('active', s.panels);
    $('mShieldBtn').classList.toggle('active', s.shield);

    setMetricState('mAltMetric', s.alt < 170 || s.alt > 240 ? 'danger' : (s.alt < 180 || s.alt > 235 ? 'warn' : null));
    setMetricState('mTempMetric', s.temp > 500 ? 'danger' : (s.temp > 350 ? 'warn' : null));
    setMetricState('mBatteryMetric', s.battery < 15 ? 'danger' : (s.battery < 30 ? 'warn' : null));
    setMetricState('mFuelMetric', s.fuel < 10 ? 'danger' : (s.fuel < 20 ? 'warn' : null));
    setMetricState('mHullMetric', s.hull < 40 ? 'danger' : (s.hull < 65 ? 'warn' : null));
    setMetricState('mSpeedMetric', null);
  }
}

function resize(c) {
  let r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  c.width = Math.max(1, r.width * d);
  c.height = Math.max(1, r.height * d);
  c.getContext('2d').setTransform(d, 0, 0, d, 0, 0);
}
function resizeAll() {
  if (canvas && canvas.clientWidth) resize(canvas);
  if (chart && chart.clientWidth) resize(chart);
  if (mCanvas && mCanvas.clientWidth) resize(mCanvas);
}

function drawSpace(c, x, w, h) {
  x.clearRect(0, 0, w, h);
  if (!stars.length) stars = Array.from({length:95}, () => ({
    x: Math.random(), y: Math.random(), r: Math.random() * 1.3 + .3, a: Math.random() * .55 + .2
  }));
  stars.forEach(a => {
    x.globalAlpha = a.a;
    x.fillStyle = '#d9edff';
    x.beginPath(); x.arc(a.x * w, a.y * h, a.r, 0, Math.PI * 2); x.fill();
  });
  x.globalAlpha = 1;

  let cx = w * .5, cy = h * .94;
  let er = Math.min(w * .28, h * .61);
  let or = er + Math.max(24, Math.min(90, (s.alt - 100) * .24));

  let halo = x.createRadialGradient(cx, cy, er * .85, cx, cy, er + 28);
  halo.addColorStop(0, 'rgba(61,155,255,0)');
  halo.addColorStop(.82, 'rgba(57,156,255,.15)');
  halo.addColorStop(1, 'rgba(77,226,224,0)');
  x.fillStyle = halo; x.beginPath(); x.arc(cx, cy, er + 30, 0, Math.PI * 2); x.fill();

  let earth = x.createRadialGradient(cx - er * .35, cy - er * .45, er * .08, cx, cy, er * 1.2);
  earth.addColorStop(0, '#2c78a7');
  earth.addColorStop(.45, '#17436d');
  earth.addColorStop(1, '#081b35');
  x.fillStyle = earth; x.beginPath(); x.arc(cx, cy, er, Math.PI, Math.PI * 2); x.fill();

  x.save();
  x.strokeStyle = 'rgba(77,226,224,.55)';
  x.setLineDash([5, 6]);
  x.beginPath(); x.ellipse(cx, cy, or, or * .34, 0, Math.PI, Math.PI * 2); x.stroke();
  x.restore();

  let sx = cx + Math.cos(angle) * or;
  let sy = cy + Math.sin(angle) * or * .34;
  x.save();
  x.translate(sx, sy);
  x.rotate(angle + .7);
  x.fillStyle = '#ffbd78';
  x.shadowColor = '#ffbd78';
  x.shadowBlur = 15;
  x.fillRect(-5, -4, 10, 8);
  x.shadowBlur = 0;
  x.fillStyle = '#b8d7f4';
  x.fillRect(-14, -3, 8, 6);
  x.fillRect(6, -3, 8, 6);
  x.restore();
}
function drawChart() {
  let w = chart.clientWidth, h = chart.clientHeight;
  if (!w || !h) return;
  chartCtx.clearRect(0, 0, w, h);
  let pad = {l:30, r:8, t:12, b:20};
  let cw = w - pad.l - pad.r, ch = h - pad.t - pad.b;
  chartCtx.font = '9px DM Mono,monospace';
  chartCtx.fillStyle = '#6f86a4';
  chartCtx.strokeStyle = 'rgba(143,177,218,.12)';
  [100, 200, 300, 400].forEach(v => {
    let y = pad.t + (400 - v) / 300 * ch;
    chartCtx.beginPath(); chartCtx.moveTo(pad.l, y); chartCtx.lineTo(w - pad.r, y); chartCtx.stroke();
    chartCtx.fillText(String(v), 2, y + 3);
  });
  if (history.length < 2) return;
  chartCtx.beginPath();
  history.forEach((p, i) => {
    let x = pad.l + p.t / DURATION * cw;
    let y = pad.t + (400 - Math.max(100, Math.min(400, p.h))) / 300 * ch;
    i ? chartCtx.lineTo(x, y) : chartCtx.moveTo(x, y);
  });
  chartCtx.strokeStyle = '#4de2e0';
  chartCtx.lineWidth = 2;
  chartCtx.stroke();
}
function draw() {
  if (canvas && canvas.clientWidth > 0) drawSpace(canvas, ctx, canvas.clientWidth, canvas.clientHeight);
  if (mCanvas && mCanvas.clientWidth > 0) drawSpace(mCanvas, mCtx, mCanvas.clientWidth, mCanvas.clientHeight);
  if (chart && chart.clientWidth > 0) drawChart();
}

/* ==== Обработчики ==== */
$('alertAck').addEventListener('click', () => $('eventOverlay').classList.add('hidden'));
$('rulesBtn').addEventListener('click', () => $('rulesModal').classList.remove('hidden'));
$('setupRulesBtn').addEventListener('click', () => $('rulesModal').classList.remove('hidden'));
$('rulesClose').addEventListener('click', () => $('rulesModal').classList.add('hidden'));
$('rulesGotIt').addEventListener('click', () => $('rulesModal').classList.add('hidden'));
$('soundBtn').addEventListener('click', () => {
  audioOn = !audioOn;
  $('soundBtn').textContent = audioOn ? '♫ ЗВУК: ВКЛ' : '♫ ЗВУК: ВЫКЛ';
  $('soundBtn').setAttribute('aria-pressed', String(audioOn));
  if ($('mSoundBtn')) $('mSoundBtn').textContent = audioOn ? '♫' : '🔇';
  if (audioOn) tone(520, .12);
});
$('thrust').addEventListener('input', e => {
  $('thrustValue').textContent = e.target.value;
  if ($('mThrust')) { $('mThrust').value = e.target.value; $('mThrustValue').textContent = e.target.value + '%'; }
});
$('maneuver').addEventListener('change', e => {
  $('burnSub').textContent = e.target.value === 'raise' ? 'ПОДНЯТЬ ОРБИТУ · РАСХОД ТОПЛИВА' : 'СНИЗИТЬ ОРБИТУ · ПОВЫСИТЬ НАГРЕВ';
  if ($('mManeuver')) $('mManeuver').value = e.target.value;
});
$('burnBtn').addEventListener('click', burn);
$('solarBtn').addEventListener('click', panels);
$('shieldBtn').addEventListener('click', shield);
$('repairBtn').addEventListener('click', repair);
$('startBtn').addEventListener('click', () => { if (s.ended) { reset(); showSetup(); } else start(); });
$('resetBtn').addEventListener('click', () => { reset(); showSetup(); });
$('againBtn').addEventListener('click', () => { reset(); showSetup(); });
document.querySelectorAll('.speed-btn').forEach(b => b.addEventListener('click', () => {
  mult = +b.dataset.speed;
  document.querySelectorAll('.speed-btn').forEach(x => x.classList.toggle('active', x === b));
}));
$('setupForm').addEventListener('submit', startFromSetup);
['paramAltitude','paramVelocity','paramFuel','paramBattery'].forEach(id => {
  const el = $(id); if (el) el.addEventListener('input', updateSetupRisk);
});

/* ==== Мобильные обработчики ==== */
if ($('mBurnBtn')) {
  $('mBurnBtn').addEventListener('click', burn);
  $('mSolarBtn').addEventListener('click', panels);
  $('mShieldBtn').addEventListener('click', shield);
  $('mRepairBtn').addEventListener('click', repair);
  $('mRulesBtn').addEventListener('click', () => $('rulesModal').classList.remove('hidden'));
  $('mSoundBtn').addEventListener('click', () => $('soundBtn').click());
  $('mRestartBtn').addEventListener('click', () => { reset(); showSetup(); });
  $('mThrust').addEventListener('input', e => {
    $('thrust').value = e.target.value;
    $('thrustValue').textContent = e.target.value;
    $('mThrustValue').textContent = e.target.value + '%';
  });
  $('mManeuver').addEventListener('change', e => { $('maneuver').value = e.target.value; });
}

/* ==== Resize / init ==== */
window.addEventListener('resize', () => {
  if (s && (s.running || s.ended)) showGame();
  resizeAll();
  draw();
});
window.addEventListener('orientationchange', () => setTimeout(() => { resizeAll(); draw(); }, 100));

resizeAll();
reset();
syncSetupInputs();
updateSetupRisk();
})();