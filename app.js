/* MOMENT — 크롬북용 검은 화면 시계/알람 PWA
 * 원칙 1: 모든 시간은 절대 시각(타임스탬프)으로 저장 → 멈췄다 돌아와도 정확.
 * 원칙 2: "알람 도우미" 확장 프로그램이 연결되면, 앱이 숨겨져 있거나 닫혀 있을 때의
 *         울림은 확장이 맡는다(chrome.alarms + 오프스크린 오디오 + 알림).
 *         앱이 보이는 상태라면 앱이 직접 울린다. 같은 알람은 key로 중복 제거한다.
 */
'use strict';

const VERSION = '1.3.0';
const KEY = 'moment.v1';
const EXT_ID = 'jkebkencnhabpmagokehkmooehgdjhla'; // extension/manifest.json의 key로 고정된 ID
const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const { t } = I18N;
const MISSED_GRACE = 90 * 1000;       // 이보다 늦게 확인되면 "놓친 알람"
const MISSED_MAX = 60 * 60 * 1000;    // 1시간 넘게 지난 알람은 울리지 않고 안내만

/* ================= 저장소 ================= */
const defaults = () => ({
  settings: { idleSec: 10, wakeLock: true, idleClock: false, volume: 0.8, ringMin: 10, snoozeMin: 5, timerSound: 'chime', lang: 'auto', keepAwake: true, ringStyle: 'flash', raiseWindow: true },
  alarms: [],      // {id,h,m,days:[0-6],label,enabled,next,sound,ramp}
  snoozes: [],     // {id,at,title,label,sound,ramp}
  timer: { duration: 300000, endAt: null, remaining: null },
  sw: { startAt: null, acc: 0, laps: [] },
  tab: 'clock',
});
function merge(a, b) {
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  for (const k in b) { if (isObj(a[k]) && isObj(b[k])) merge(a[k], b[k]); else a[k] = b[k]; }
  return a;
}
function load() {
  try { return merge(defaults(), JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return defaults(); }
}
let S = load();
for (const a of S.alarms) { a.sound ??= 'beep'; a.ramp ??= 0; }   // v1.0 데이터 이전
let syncQueued = false;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  if (!syncQueued) { syncQueued = true; queueMicrotask(() => { syncQueued = false; Bridge.sync(); }); }
}

/* ================= 유틸 ================= */
function fmtDur(ms, withCs = false) {
  ms = Math.max(0, ms);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  const base = h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return withCs ? `${base}.${pad(Math.floor(ms / 10) % 100)}` : base;
}
function fmtUntil(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000));
  if (min < 60) return t('until.min', { n: min });
  const h = Math.floor(min / 60), m = min % 60;
  return m ? t('until.hm', { h, m }) : t('until.h', { h });
}
const hm = (h, m) => `${pad(h)}:${pad(m)}`;
const uid = () => Math.random().toString(36).slice(2, 10);
const soundName = (id) => (MomentSounds.SOUNDS[id] || MomentSounds.SOUNDS.beep)[I18N.lang];
let toastTimer;
function toast(msg, ms = 3000, action) {
  $('#toast-msg').textContent = msg;
  const btn = $('#toast-action');
  btn.hidden = !action;
  if (action) { btn.textContent = action.label; btn.onclick = () => { action.run(); $('#toast').hidden = true; }; }
  $('#toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => ($('#toast').hidden = true), ms);
}
const isTyping = () => { const el = document.activeElement; return el && (el.tagName === 'INPUT' && !['checkbox', 'range'].includes(el.type) || el.tagName === 'SELECT'); };

/* ================= 소리 ================= */
const Sound = {
  ctx: null, player: null, previewTimer: null,
  unlock() {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    if (!this.ctx) { this.ctx = new C(); this.player = new MomentSounds.Player(this.ctx); this.ctx.onstatechange = () => { renderSoundStatus(); Ring.onSoundReady(); }; }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  get ready() { return !!this.ctx && this.ctx.state === 'running'; },
  get playing() { return !!this.player?.playing; },
  start(id, ramp = 0) { this.unlock(); if (!this.ready) return false; clearTimeout(this.previewTimer); this.player.start(id, S.settings.volume, ramp); return true; },
  stop() { clearTimeout(this.previewTimer); this.player?.stop(); },
  preview(id) {
    if (Ring.active) return;
    this.unlock();
    const go = () => { this.player.start(id, S.settings.volume); this.previewTimer = setTimeout(() => this.player.stop(), 3500); };
    if (this.ready) go(); else this.ctx?.resume().then(go).catch(() => {});
  },
};
function renderSoundStatus() {
  $('#sound-status').textContent = !(window.AudioContext || window.webkitAudioContext) ? t('sound.unsupported') : Sound.ready ? t('sound.ready') : t('sound.blocked');
}

/* ================= 화면 유지 (Screen Wake Lock) ================= */
const Wake = {
  sentinel: null,
  supported: 'wakeLock' in navigator,
  async apply() {
    if (S.settings.wakeLock && this.supported && !this.sentinel && document.visibilityState === 'visible') {
      try {
        this.sentinel = await navigator.wakeLock.request('screen');
        this.sentinel.addEventListener('release', () => { this.sentinel = null; renderWake(); });
      } catch (e) { console.warn('[wake]', e.name, e.message); }
    } else if (!S.settings.wakeLock && this.sentinel) {
      try { await this.sentinel.release(); } catch {}
      this.sentinel = null;
    }
    renderWake();
  },
};
function renderWake() {
  const on = !!Wake.sentinel, b = $('#wake-badge');
  b.textContent = S.settings.wakeLock ? (on ? t('badge.on') : t('badge.wait')) : '';
  b.classList.toggle('on', on);
  $('#wake-status').textContent = !Wake.supported ? t('wake.unsupported') : on ? t('wake.active') : S.settings.wakeLock ? t('wake.waiting') : t('wake.off');
}

/* ================= 알림 (Notification, 도우미가 없을 때의 보조 수단) ================= */
async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opt = { body, tag: 'moment-ring', renotify: true, requireInteraction: true, icon: 'icons/icon-192.png' };
    if (reg) await reg.showNotification(title, opt); else new Notification(title, opt);
  } catch (e) { console.warn('[notify]', e); }
}
function renderNotif() {
  const p = 'Notification' in window ? Notification.permission : 'unsupported';
  $('#notif-status').textContent = t('notif.' + p);
  $('#btn-notif').disabled = p !== 'default';
}

/* ================= 알람 도우미 확장 프로그램 연결 ================= */
const Bridge = {
  port: null, ok: false, ver: null, fired: new Set(), retry: 2000, hb: null,
  settled: false,   // 첫 연결 시도 결과가 나오기 전에는 지난 알람을 앱이 직접 울리지 않음 (이중 울림 방지)
  settle() { if (!this.settled) { this.settled = true; tick(); } },
  get available() { return !!(window.chrome && chrome.runtime && chrome.runtime.connect); },
  connect() {
    if (!this.available) { this.settle(); renderBridge(); return; }
    if (this.port) return;
    setTimeout(() => this.settle(), 1500);
    let p;
    try { p = chrome.runtime.connect(EXT_ID); } catch { this.settle(); renderBridge(); return; }
    this.port = p;
    p.onMessage.addListener((m) => this.onMsg(m));
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      const wasOk = this.ok;
      this.port = null; this.ok = false; clearInterval(this.hb); renderBridge(); this.settle();
      this.retry = wasOk ? 1000 : Math.min(this.retry * 2, 60000);
      setTimeout(() => this.connect(), this.retry);
    });
    this.post({ type: 'hello', version: VERSION, url: location.href.split('#')[0] });
  },
  post(m) { try { this.port?.postMessage(m); } catch {} },
  state() { this.post({ type: 'state', visible: document.visibilityState === 'visible' }); },
  sync() {
    if (!this.ok) return;
    this.post({ type: 'sync', events: buildEvents(), settings: { keepAwake: S.settings.keepAwake, raiseWindow: S.settings.raiseWindow, ringMin: S.settings.ringMin, snoozeMin: S.settings.snoozeMin, volume: S.settings.volume, lang: I18N.lang } });
  },
  onMsg(m) {
    switch (m.type) {
      case 'hello':
        this.ok = true; this.ver = m.version; this.retry = 2000;
        (m.fired || []).forEach((k) => this.fired.add(k));
        for (const s of m.snoozes || []) if (!S.snoozes.some((x) => x.id === s.id)) S.snoozes.push(s);
        if (m.snoozes?.length) this.post({ type: 'snoozeAck', ids: m.snoozes.map((s) => s.id) });
        clearInterval(this.hb); this.hb = setInterval(() => this.state(), 20000);
        this.state(); save(); renderBridge();
        if (m.ringing && !m.ringing.opt?.noBroadcast) Ring.start({ ...fromEvent(m.ringing.event, Date.now() - m.ringing.event.at), external: true });
        this.settled = true; tick();
        break;
      case 'ring': // 확장이 울리기 시작했거나(external) 보이는 앱에 울림을 위임
        this.fired.add(m.event.key);
        Ring.start({ ...fromEvent(m.event, m.late || 0), external: !!m.external });
        tick();
        break;
      case 'stopped': Ring.remoteStopped(m.key); break;
      case 'snoozed':
        if (!S.snoozes.some((x) => x.id === m.snooze.id)) S.snoozes.push(m.snooze);
        this.post({ type: 'snoozeAck', ids: [m.snooze.id] });
        save(); renderClock();
        break;
    }
  },
};
function renderBridge() {
  $('#ext-status').textContent = Bridge.ok ? t('ext.on', { v: Bridge.ver }) : t('ext.off');
  $('#ext-badge').hidden = !Bridge.ok;
}
// 앱 상태 → 확장이 예약할 이벤트 목록
function buildEvents() {
  const ev = [];
  for (const a of S.alarms) if (a.enabled && a.next) ev.push({ key: `a:${a.id}@${a.next}`, at: a.next, kind: 'alarm', id: a.id, title: hm(a.h, a.m), label: a.label, sound: a.sound, ramp: a.ramp, rep: a.days.length ? { h: a.h, m: a.m, days: a.days } : null });
  if (S.timer.endAt) ev.push({ key: `t@${S.timer.endAt}`, at: S.timer.endAt, kind: 'timer', title: t('ring.timeUp'), label: t('ring.timerSub', { d: fmtDur(S.timer.duration) }), sound: S.settings.timerSound, ramp: 0 });
  for (const s of S.snoozes) ev.push({ key: `s:${s.id}@${s.at}`, at: s.at, kind: 'snooze', title: s.title, label: s.label, sound: s.sound, ramp: s.ramp });
  return ev;
}
function fromEvent(e, late) {
  const missed = e.kind !== 'timer' && late > MISSED_GRACE;
  const subParts = [e.kind === 'snooze' ? t('ring.again') : '', e.label || '', late > MISSED_GRACE ? t('ring.late', { n: Math.round(late / 60000) }) : ''].filter(Boolean);
  return { key: e.key, kind: e.kind === 'timer' ? 'timer' : 'alarm', title: e.title, label: e.label, sub: subParts.join(' · '), missed, sound: e.sound, ramp: e.ramp };
}

/* ================= 울림 ================= */
const Ring = {
  active: null, queue: [], autoStop: null, seen: new Set(),
  start(info) {
    if (info.key) {
      if (this.seen.has(info.key)) return;   // 같은 알람이 앱·도우미 양쪽에서 들어와도 한 번만
      this.seen.add(info.key);
      if (this.seen.size > 200) this.seen.delete(this.seen.values().next().value);
    }
    if (this.active) this.queue.push(info); else this.show(info);
  },
  show(info) {
    this.active = info;
    $('#ring-kind').textContent = info.kind === 'timer' ? t('ring.timer') : info.missed ? t('ring.missed') : t('ring.alarm');
    $('#ring-title').textContent = info.title;
    $('#ring-sub').textContent = info.sub || '';
    $('#ring-snooze').hidden = info.kind === 'timer';
    $('#ring-snooze').textContent = t('ring.snoozeBtn', { n: S.settings.snoozeMin });
    const style = S.settings.ringStyle === 'flash' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'steady' : S.settings.ringStyle;
    $('#ring').className = `style-${style}`;   // flash: 흰색 깜빡임 · steady: 계속 흰색 · dark: 어두운 화면
    $('#ring').hidden = false;
    document.body.classList.add('awake');
    clearTimeout(idleTimer);
    document.title = `⏰ ${info.title} — MOMENT`;
    if (!info.external && !info.preview) this.playLocal();
    this.autoStop = setTimeout(() => this.stop(), S.settings.ringMin * 60000);
  },
  // 앱에서 소리를 낸다. 자동재생이 막혔으면 → 도우미에게 대신 재생 요청, 없으면 클릭 안내
  playLocal() {
    const a = this.active; if (!a || a.external) return;
    if (Sound.start(a.sound || 'beep', a.ramp || 0)) { $('#ring-blocked').hidden = true; a.remoteSound = false; return; }
    if (Bridge.ok) { a.remoteSound = true; Bridge.post({ type: 'play', key: a.key || 'local', event: { key: a.key || 'local', title: a.title, label: a.sub, sound: a.sound, ramp: a.ramp, kind: a.kind } }); }
    else { $('#ring-blocked').hidden = false; notify(`MOMENT · ${$('#ring-kind').textContent}`, `${a.title} ${a.sub || ''}`.trim()); }
  },
  onSoundReady() {
    const a = this.active;
    if (a && !a.external && !a.remoteSound && Sound.ready && !Sound.playing) this.playLocal();
  },
  finish() {
    Sound.stop(); clearTimeout(this.autoStop);
    this.active = null; $('#ring').hidden = true; $('#ring-blocked').hidden = true; document.title = 'MOMENT';
    navigator.serviceWorker?.getRegistration().then((r) => r?.getNotifications({ tag: 'moment-ring' })).then((ns) => ns?.forEach((n) => n.close())).catch(() => {});
    const next = this.queue.shift();
    if (next) this.show(next); else { render(); bump(); }
  },
  stop() {
    const a = this.active; if (!a) return;
    if (a.preview) return this.finish();
    Bridge.post({ type: 'stop', key: a.key || 'local' });   // 도우미 쪽 소리·알림도 함께 정지
    this.finish();
  },
  remoteStopped(key) {
    this.queue = this.queue.filter((q) => q.key !== key);
    if (this.active && this.active.key === key) this.finish();
  },
  // 설정의 "미리 보기": 소리 없이 화면만 표시
  preview() {
    if (this.active) return;
    const d = new Date();
    this.show({ kind: 'alarm', title: hm(d.getHours(), d.getMinutes()), sub: t('ring.preview'), preview: true });
  },
  snooze() {
    const a = this.active; if (!a) return;
    if (a.preview) return this.finish();
    const at = Date.now() + S.settings.snoozeMin * 60000;
    S.snoozes.push({ id: uid(), at, title: a.title, label: a.label || '', sound: a.sound, ramp: a.ramp });
    save(); toast(t('toast.snoozed', { n: S.settings.snoozeMin }));
    this.stop();
  },
};

/* ================= 알람 ================= */
function nextFire(a, from = Date.now()) {
  for (let i = 0; i < 8; i++) {
    const c = new Date(from); c.setDate(c.getDate() + i); c.setHours(a.h, a.m, 0, 0);
    if (c.getTime() > from && (!a.days.length || a.days.includes(c.getDay()))) return c.getTime();
  }
  return null;
}
// 이 앱이 지금 직접 울려도 되는가? (도우미가 있고 앱이 숨겨져 있으면 도우미에게 맡김)
const canRingHere = () => !Bridge.ok || document.visibilityState === 'visible';
function due(key, at, now, ringFn) {
  // 반환값: true = 처리 완료(다음 일정으로 넘김), false = 아직 보류
  if (Bridge.fired.has(key)) return true;           // 도우미가 이미 울림
  if (!Bridge.settled) return false;                // 도우미 연결 확인 중
  if (!canRingHere()) return false;                 // 도우미가 울릴 차례
  if (now - at < MISSED_MAX) { ringFn(now - at); Bridge.post({ type: 'handled', key }); return true; }
  return 'skipped';
}
function checkAlarms(now) {
  let changed = false, skipped = 0;
  for (const a of S.alarms) {
    if (!a.enabled || !a.next || now < a.next) continue;
    const key = `a:${a.id}@${a.next}`;
    const r = due(key, a.next, now, (late) => Ring.start({ key, ...fromEvent({ key, kind: 'alarm', title: hm(a.h, a.m), label: a.label, sound: a.sound, ramp: a.ramp }, late) }));
    if (!r) continue;
    if (r === 'skipped') skipped++;
    if (a.days.length) a.next = nextFire(a, now); else { a.enabled = false; a.next = null; }
    changed = true;
  }
  for (const s of [...S.snoozes]) {
    if (now < s.at) continue;
    const key = `s:${s.id}@${s.at}`;
    const r = due(key, s.at, now, (late) => Ring.start({ key, ...fromEvent({ key, kind: 'snooze', title: s.title, label: s.label, sound: s.sound, ramp: s.ramp }, late) }));
    if (!r) continue;
    S.snoozes = S.snoozes.filter((x) => x.id !== s.id);
    changed = true;
  }
  if (skipped) toast(t('toast.skipped', { n: skipped }), 5000);
  if (changed) { save(); renderAlarms(); }
}
function upcoming(now = Date.now()) {
  return [
    ...S.alarms.filter((a) => a.enabled && a.next).map((a) => ({ at: a.next, label: `${hm(a.h, a.m)}${a.label ? ' ' + a.label : ''}` })),
    ...S.snoozes.map((s) => ({ at: s.at, label: `${t('ring.again')} ${s.title}` })),
  ].filter((x) => x.at > now).sort((x, y) => x.at - y.at)[0];
}
function daysText(days) {
  const D = I18N.days(), set = [...days].sort().join();
  if (days.length === 7) return t('alarm.daily');
  if (set === '1,2,3,4,5') return t('alarm.weekdays');
  if (set === '0,6') return t('alarm.weekend');
  return days.length ? [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => D[d]).join(' ') : t('alarm.once');
}

let editingId = null;
function renderAlarms() {
  const ul = $('#alarm-list'); ul.textContent = '';
  const sorted = [...S.alarms].sort((x, y) => x.h * 60 + x.m - (y.h * 60 + y.m));
  for (const a of sorted) {
    const li = document.createElement('li');
    li.className = 'alarm-item' + (a.enabled ? '' : ' off') + (a.id === editingId ? ' editing' : '');
    li.title = t('alarm.tapToEdit');
    const when = document.createElement('div'); when.className = 'when'; when.textContent = hm(a.h, a.m);
    const meta = document.createElement('div'); meta.className = 'meta';
    const b = document.createElement('b'); b.textContent = a.label || t('alarm.default');
    const snd = document.createElement('span'); snd.className = 'sound'; snd.textContent = ` · ♪ ${soundName(a.sound)}${a.ramp ? ' ↗' : ''}`;
    meta.append(b, document.createTextNode(daysText(a.days) + (a.enabled && a.next ? ` · ${fmtUntil(a.next - Date.now())}` : '')), snd);
    const sw = document.createElement('input'); sw.type = 'checkbox'; sw.className = 'switch'; sw.checked = a.enabled;
    sw.setAttribute('aria-label', t('a11y.toggle'));
    sw.onclick = (e) => e.stopPropagation();
    sw.onchange = () => { a.enabled = sw.checked; a.next = a.enabled ? nextFire(a) : null; save(); renderAlarms(); if (a.enabled) toast(t('toast.willRing', { t: fmtUntil(a.next - Date.now()) })); };
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '🗑'; del.setAttribute('aria-label', t('a11y.delete'));
    del.onclick = (e) => {
      e.stopPropagation();
      const idx = S.alarms.findIndex((x) => x.id === a.id);
      const [removed] = S.alarms.splice(idx, 1);
      if (editingId === a.id) endEdit();
      save(); renderAlarms();
      toast(t('toast.deleted'), 5000, { label: t('toast.undo'), run: () => { S.alarms.splice(idx, 0, removed); if (removed.enabled) removed.next = nextFire(removed); save(); renderAlarms(); } });
    };
    li.onclick = () => beginEdit(a.id);
    li.append(when, meta, sw, del); ul.append(li);
  }
  $('#alarm-empty').hidden = S.alarms.length > 0;
}
function setFormDays(days) { document.querySelectorAll('#alarm-days button').forEach((b) => b.classList.toggle('on', days.includes(+b.dataset.d))); }
function beginEdit(id) {
  const a = S.alarms.find((x) => x.id === id); if (!a) return;
  editingId = id;
  $('#alarm-time').value = hm(a.h, a.m); $('#alarm-label').value = a.label || '';
  $('#alarm-sound').value = a.sound; $('#alarm-ramp').value = String(a.ramp);
  setFormDays(a.days);
  $('#alarm-form').classList.add('editing'); $('#alarm-form-title').hidden = false; $('#alarm-cancel').hidden = false;
  $('#alarm-submit').textContent = t('alarm.save');
  renderAlarms(); $('#alarm-time').focus();
}
function endEdit() {
  editingId = null;
  $('#alarm-label').value = ''; setFormDays([]);
  $('#alarm-form').classList.remove('editing'); $('#alarm-form-title').hidden = true; $('#alarm-cancel').hidden = true;
  $('#alarm-submit').textContent = t('alarm.add');
  renderAlarms();
}

/* ================= 타이머 ================= */
const timerState = () => (S.timer.endAt ? 'running' : S.timer.remaining != null ? 'paused' : 'idle');
function timerLeft(now = Date.now()) {
  const st = timerState();
  return st === 'running' ? S.timer.endAt - now : st === 'paused' ? S.timer.remaining : S.timer.duration;
}
function readTimerInputs() {
  const v = (id, max) => Math.min(max, Math.max(0, parseInt($(id).value, 10) || 0));
  return (v('#t-h', 23) * 3600 + v('#t-m', 59) * 60 + v('#t-s', 59)) * 1000;
}
function writeTimerInputs(ms) {
  const s = Math.round(ms / 1000);
  $('#t-h').value = Math.floor(s / 3600); $('#t-m').value = Math.floor(s / 60) % 60; $('#t-s').value = s % 60;
}
function checkTimer(now) {
  if (!S.timer.endAt || now < S.timer.endAt) return;
  const key = `t@${S.timer.endAt}`, endAt = S.timer.endAt;
  const r = due(key, endAt, now, (late) => Ring.start({ key, ...fromEvent({ key, kind: 'timer', title: t('ring.timeUp'), label: t('ring.timerSub', { d: fmtDur(S.timer.duration) }), sound: S.settings.timerSound, ramp: 0 }, late) }));
  if (!r) return;
  S.timer.endAt = null; S.timer.remaining = null; save(); renderTimer();
}
function timerToggle() {
  const st = timerState(), now = Date.now();
  if (st === 'idle') {
    const d = readTimerInputs(); if (!d) return toast(t('toast.enterTime'));
    S.timer.duration = d; S.timer.endAt = now + d;
  } else if (st === 'running') { S.timer.remaining = S.timer.endAt - now; S.timer.endAt = null; }
  else { S.timer.endAt = now + S.timer.remaining; S.timer.remaining = null; }
  save(); renderTimer();
}
function timerReset() { S.timer.endAt = null; S.timer.remaining = null; save(); renderTimer(); }
function renderTimer(now = Date.now()) {
  const st = timerState(), left = timerLeft(now);
  $('#timer-display').textContent = fmtDur(st === 'running' ? left + 999 : left);
  $('#timer-bar').style.width = st === 'idle' ? '0%' : `${(1 - left / S.timer.duration) * 100}%`;
  $('#timer-toggle').textContent = st === 'running' ? t('btn.pause') : st === 'paused' ? t('btn.resume') : t('btn.start');
  $('#timer-set').classList.toggle('locked', st !== 'idle');
  $('#timer-presets').style.visibility = st === 'idle' ? 'visible' : 'hidden';
}

/* ================= 스톱워치 ================= */
const swElapsed = (now = Date.now()) => S.sw.acc + (S.sw.startAt ? now - S.sw.startAt : 0);
function swToggle() {
  const now = Date.now();
  if (S.sw.startAt) { S.sw.acc += now - S.sw.startAt; S.sw.startAt = null; } else S.sw.startAt = now;
  save(); renderSw();
}
function swLapOrReset(forceReset = false) {
  if (S.sw.startAt && !forceReset) S.sw.laps.push(swElapsed());
  else if (!S.sw.startAt) { S.sw.acc = 0; S.sw.laps = []; }
  save(); renderSw(); renderLaps();
}
function renderSw(now = Date.now()) {
  $('#sw-display').textContent = fmtDur(swElapsed(now), true);
  const running = !!S.sw.startAt;
  $('#sw-toggle').textContent = running ? t('btn.stop') : swElapsed() ? t('btn.resume') : t('btn.start');
  $('#sw-lap').textContent = running ? t('btn.lap') : t('btn.reset');
}
function renderLaps() {
  const ol = $('#sw-laps'); ol.textContent = '';
  S.sw.laps.forEach((v, i) => {
    const li = document.createElement('li');
    [t('sw.lap', { n: i + 1 }), '+' + fmtDur(v - (S.sw.laps[i - 1] || 0), true), fmtDur(v, true)].forEach((x) => { const s = document.createElement('span'); s.textContent = x; li.append(s); });
    ol.prepend(li);
  });
}

/* ================= 시계 ================= */
function renderClock(now = new Date()) {
  $('#clock-time').textContent = hm(now.getHours(), now.getMinutes());
  $('#clock-sec').textContent = pad(now.getSeconds());
  $('#clock-date').textContent = now.toLocaleDateString(I18N.lang === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  const up = upcoming(now.getTime()), parts = [];
  if (up) parts.push(`⏰ ${up.label} · ${fmtUntil(up.at - now.getTime())}`);
  if (timerState() === 'running') parts.push(`⏳ ${fmtDur(timerLeft() + 999)}`);
  $('#clock-next').textContent = parts.join('   ');
}
let idleClockPos = -1;
function renderIdleClock(now = new Date()) {
  const el = $('#idle-clock');
  el.hidden = !S.settings.idleClock;
  if (el.hidden) return;
  el.textContent = hm(now.getHours(), now.getMinutes());
  const minute = Math.floor(now.getTime() / 60000);
  if (minute !== idleClockPos) { idleClockPos = minute; el.style.left = `${30 + Math.random() * 40}%`; el.style.top = `${30 + Math.random() * 40}%`; }
}

/* ================= 화면 전환 / 무조작 복귀 ================= */
let idleTimer = null;
const isAwake = () => document.body.classList.contains('awake');
function wake() {
  Sound.unlock(); Wake.apply();
  document.body.classList.add('awake');
  $('#panel').setAttribute('aria-hidden', 'false');
  render(); bump(); startFrame();
}
function sleep() {
  if (Ring.active) return;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  document.body.classList.remove('awake');
  $('#panel').setAttribute('aria-hidden', 'true');
  clearTimeout(idleTimer); renderIdleClock();
}
function bump() {
  clearTimeout(idleTimer);
  if (S.settings.idleSec > 0 && !Ring.active) idleTimer = setTimeout(sleep, S.settings.idleSec * 1000);
}
const TABS = ['clock', 'alarm', 'timer', 'stopwatch', 'settings'];
function setTab(tab) {
  S.tab = tab; save();
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === tab));
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  render();
}

/* ================= 렌더 ================= */
function fillSelects() {
  const sounds = MomentSounds.ids.map((id) => [id, soundName(id)]);
  document.querySelectorAll('.sound-select').forEach((sel) => {
    const v = sel.value; sel.textContent = '';
    for (const [id, name] of sounds) sel.append(new Option(name, id));
    if (v) sel.value = v;
  });
  $('#set-timersound').value = S.settings.timerSound;
  if (!$('#alarm-sound').value) $('#alarm-sound').value = 'beep';
  const idle = $('#set-idle'); idle.textContent = '';
  [[5, t('set.sec', { n: 5 })], [10, t('set.sec', { n: 10 })], [30, t('set.sec', { n: 30 })], [60, t('set.minute')], [0, t('set.never')]].forEach(([v, l]) => idle.append(new Option(l, v)));
  idle.value = String(S.settings.idleSec);
  [...$('#set-snooze').options].forEach((o) => (o.textContent = t('timer.min', { n: o.value })));
  $('#set-snooze').value = String(S.settings.snoozeMin);
  const days = $('#alarm-days'), on = [...days.querySelectorAll('.on')].map((b) => +b.dataset.d);
  days.textContent = '';
  [1, 2, 3, 4, 5, 6, 0].forEach((d) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.d = d; b.textContent = I18N.days()[d]; b.classList.toggle('on', on.includes(d)); days.append(b); });
  const pr = $('#timer-presets'); pr.textContent = '';
  [1, 3, 5, 10, 15, 30].forEach((n) => { const b = document.createElement('button'); b.dataset.min = n; b.textContent = t('timer.min', { n }); pr.append(b); });
}
function applyLang() {
  I18N.setLang(S.settings.lang);
  I18N.apply(); fillSelects();
  $('#alarm-submit').textContent = editingId ? t('alarm.save') : t('alarm.add');
  renderAlarms(); renderLaps(); render(); renderBridge();
}
function render() {
  const now = Date.now();
  renderClock(new Date(now)); renderTimer(now); renderSw(now); renderWake(); renderNotif(); renderSoundStatus();
}
let frame = 0;
function startFrame() {
  if (frame) return;
  const loop = () => {
    if (!isAwake() || document.hidden) { frame = 0; return; }
    const now = Date.now();
    if (S.tab === 'stopwatch') renderSw(now);
    else if (S.tab === 'timer') renderTimer(now);
    else if (S.tab === 'clock') renderClock(new Date(now));
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
}
let lastMinute = 0;
function tick() {
  const now = Date.now();
  checkAlarms(now); checkTimer(now);
  if (!isAwake()) renderIdleClock(new Date(now));
  const min = Math.floor(now / 60000);
  if (min !== lastMinute) { lastMinute = min; if (isAwake() && S.tab === 'alarm') renderAlarms(); }
}

/* ================= 키보드 (크롬북) ================= */
function onKey(e) {
  if (e.ctrlKey || e.altKey || e.metaKey || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
  Sound.unlock();
  if (Ring.active) {
    if (['Enter', 'Escape', ' '].includes(e.key)) { e.preventDefault(); Ring.stop(); }
    else if (e.key.toLowerCase() === 's' && !$('#ring-snooze').hidden) { e.preventDefault(); Ring.snooze(); }
    return;
  }
  if (!isAwake()) { e.preventDefault(); wake(); return; }
  bump();
  if (e.key === 'Escape') { if (editingId) endEdit(); else sleep(); return; }
  if (isTyping()) return;
  if (/^[1-5]$/.test(e.key)) { setTab(TABS[+e.key - 1]); return; }
  const k = e.key.toLowerCase();
  if (S.tab === 'stopwatch') {
    if (e.key === ' ') { e.preventDefault(); swToggle(); }
    else if (k === 'l' && S.sw.startAt) swLapOrReset();
    else if (k === 'r' && !S.sw.startAt) swLapOrReset(true);
  } else if (S.tab === 'timer') {
    if (e.key === ' ') { e.preventDefault(); timerToggle(); }
    else if (k === 'r') timerReset();
  }
}

/* ================= 이벤트 바인딩 ================= */
function bind() {
  $('#idle').addEventListener('click', wake);
  $('#btn-sleep').addEventListener('click', sleep);
  document.addEventListener('keydown', onKey);
  // 어디든 첫 클릭 → 오디오 잠금 해제 (울림 중 클릭 시 즉시 소리 재생)
  document.addEventListener('pointerdown', () => { Sound.unlock(); Ring.onSoundReady(); }, { capture: true });
  ['pointerdown', 'input', 'wheel'].forEach((ev) => $('#panel').addEventListener(ev, bump, { capture: true, passive: true }));
  $('#panel').addEventListener('scroll', bump, { capture: true, passive: true });
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });

  // 알람
  $('#alarm-days').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) b.classList.toggle('on'); });
  $('#alarm-preview').onclick = () => Sound.preview($('#alarm-sound').value);
  $('#alarm-cancel').onclick = endEdit;
  $('#alarm-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const [h, m] = $('#alarm-time').value.split(':').map(Number);
    if (Number.isNaN(h)) return;
    const fields = {
      h, m, label: $('#alarm-label').value.trim(), enabled: true,
      days: [...document.querySelectorAll('#alarm-days .on')].map((b) => +b.dataset.d),
      sound: $('#alarm-sound').value, ramp: +$('#alarm-ramp').value,
    };
    let a = editingId && S.alarms.find((x) => x.id === editingId);
    if (a) Object.assign(a, fields); else { a = { id: uid(), ...fields }; S.alarms.push(a); }
    a.next = nextFire(a);
    const wasEdit = !!editingId;
    save(); endEdit();
    toast(wasEdit ? `${t('toast.edited')} · ${t('toast.willRing', { t: fmtUntil(a.next - Date.now()) })}` : t('toast.willRing', { t: fmtUntil(a.next - Date.now()) }));
  });

  // 타이머
  $('#timer-presets').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.timer.duration = +b.dataset.min * 60000; writeTimerInputs(S.timer.duration); save(); renderTimer();
  });
  ['#t-h', '#t-m', '#t-s'].forEach((id) => $(id).addEventListener('change', () => { S.timer.duration = readTimerInputs() || S.timer.duration; save(); renderTimer(); }));
  $('#timer-toggle').onclick = timerToggle;
  $('#timer-reset').onclick = timerReset;

  // 스톱워치
  $('#sw-toggle').onclick = swToggle;
  $('#sw-lap').onclick = () => swLapOrReset();

  // 설정
  $('#set-idle').onchange = (e) => { S.settings.idleSec = +e.target.value; save(); bump(); };
  $('#set-wake').checked = S.settings.wakeLock;
  $('#set-wake').onchange = (e) => { S.settings.wakeLock = e.target.checked; save(); Wake.apply(); };
  $('#set-keepawake').checked = S.settings.keepAwake;
  $('#set-keepawake').onchange = (e) => { S.settings.keepAwake = e.target.checked; save(); };
  $('#set-raise').checked = S.settings.raiseWindow;
  $('#set-raise').onchange = (e) => { S.settings.raiseWindow = e.target.checked; save(); };
  $('#set-idleclock').checked = S.settings.idleClock;
  $('#set-idleclock').onchange = (e) => { S.settings.idleClock = e.target.checked; save(); idleClockPos = -1; };
  $('#set-volume').value = S.settings.volume;
  $('#set-volume').oninput = (e) => { S.settings.volume = +e.target.value; };
  $('#set-volume').onchange = () => save();
  $('#set-snooze').onchange = (e) => { S.settings.snoozeMin = +e.target.value; save(); };
  $('#set-timersound').onchange = (e) => { S.settings.timerSound = e.target.value; save(); };
  $('#set-ringstyle').value = S.settings.ringStyle;
  $('#set-ringstyle').onchange = (e) => { S.settings.ringStyle = e.target.value; save(); };
  $('#ringstyle-preview').onclick = () => Ring.preview();
  $('#timer-preview').onclick = () => Sound.preview($('#set-timersound').value);
  $('#set-lang').value = S.settings.lang;
  $('#set-lang').onchange = (e) => { S.settings.lang = e.target.value; save(); applyLang(); };
  $('#btn-notif').onclick = async () => { if ('Notification' in window) await Notification.requestPermission(); renderNotif(); };
  $('#btn-test').onclick = () => Sound.preview(S.settings.timerSound);
  $('#btn-fs').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // 울림
  $('#ring-stop').onclick = () => Ring.stop();
  $('#ring-snooze').onclick = () => Ring.snooze();

  // 앱 복귀: 화면유지 재획득 + 놓친 이벤트 즉시 검사 + 도우미에 상태 알림
  document.addEventListener('visibilitychange', () => {
    Bridge.state();
    if (document.visibilityState === 'visible') { Wake.apply(); tick(); if (isAwake()) { render(); startFrame(); } }
  });
  window.addEventListener('pageshow', tick);
  window.addEventListener('focus', tick);
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'focus') tick(); });
}

/* ================= 시작 ================= */
function init() {
  $('#ver').textContent = `MOMENT v${VERSION}`;
  for (const a of S.alarms) if (a.enabled && !a.next) a.next = nextFire(a);
  writeTimerInputs(S.timer.duration);
  bind(); applyLang(); setTab(S.tab || 'clock');
  Sound.unlock();          // 설치된 PWA는 크롬 자동재생 정책상 클릭 없이도 소리 허용됨
  Bridge.connect();
  tick(); renderIdleClock();
  setInterval(tick, 250);
  Wake.apply();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('[sw]', e));
}
init();
