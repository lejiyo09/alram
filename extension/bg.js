/* MOMENT 알람 도우미 — 백그라운드 서비스 워커
 * 크롬OS에서는 로그인 중 크롬이 항상 실행되므로, MOMENT 창을 닫아도
 * chrome.alarms가 정시에 이 워커를 깨운다 → 오프스크린 문서에서 소리 + 알림 표시.
 * 앱(PWA)이 화면에 보이는 상태라면 울림을 앱에 위임한다.
 */
'use strict';

const VERSION = chrome.runtime.getManifest().version;
const MISSED_GRACE = 90 * 1000;
const MISSED_MAX = 60 * 60 * 1000;
const TXT = {
  ko: { alarm: '알람', timer: '타이머', missed: '놓친 알람', stop: '정지', snooze: '{n}분 후 다시', late: '{n}분 늦게 확인됨', again: '다시 알림' },
  en: { alarm: 'Alarm', timer: 'Timer', missed: 'Missed alarm', stop: 'Stop', snooze: 'Snooze {n} min', late: 'noticed {n} min late', again: 'Snoozed' },
};

/* ---------- 상태 (chrome.storage.local: 워커가 꺼졌다 켜져도 유지) ---------- */
async function getState() {
  const d = await chrome.storage.local.get(['events', 'fired', 'handled', 'ringing', 'queue', 'snoozes', 'settings', 'appUrl']);
  return {
    events: d.events || {}, fired: d.fired || [], handled: d.handled || [], ringing: d.ringing || null,
    queue: d.queue || [], snoozes: d.snoozes || [], appUrl: d.appUrl || null,
    settings: { keepAwake: true, raiseWindow: true, ringMin: 10, snoozeMin: 5, volume: 0.8, lang: 'ko', ...(d.settings || {}) },
  };
}
const put = (o) => chrome.storage.local.set(o);

// 모든 처리를 한 줄로 세워 저장소 경쟁 상태를 막는다
let lock = Promise.resolve();
function serial(fn) { const p = lock.then(fn, fn); lock = p.catch((e) => console.error('[moment]', e)); return p; }

function pushLog(list, key, cap) {
  const now = Date.now();
  return [...list.filter((x) => x.key !== key && now - x.t < 7 * 864e5), { key, t: now }].slice(-cap);
}
function nextFire(rep, from) {
  for (let i = 0; i < 8; i++) {
    const c = new Date(from); c.setDate(c.getDate() + i); c.setHours(rep.h, rep.m, 0, 0);
    if (c.getTime() > from && (!rep.days.length || rep.days.includes(c.getDay()))) return c.getTime();
  }
  return null;
}
const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------- 앱(PWA)과의 연결 ---------- */
const ports = new Set();
function broadcast(m) { for (const r of ports) { try { r.port.postMessage(m); } catch {} } }

chrome.runtime.onConnectExternal.addListener((port) => {
  const rec = { port, visible: false };
  ports.add(rec);
  port.onDisconnect.addListener(() => ports.delete(rec));
  port.onMessage.addListener((m) => serial(() => onMsg(m, rec)));
});

async function onMsg(m, rec) {
  const st = await getState();
  switch (m.type) {
    case 'hello':
      await put({ appUrl: m.url });
      rec.port.postMessage({ type: 'hello', version: VERSION, fired: st.fired.map((f) => f.key), snoozes: st.snoozes, ringing: st.ringing });
      break;
    case 'state':
      rec.visible = !!m.visible;
      break;
    case 'sync': {
      const events = {};
      for (const e of m.events || []) events[e.key] = e;
      const settings = { ...st.settings, ...m.settings };
      await put({ events, settings });
      await reschedule(events);
      await applyPower(events, settings, !!st.ringing);
      break;
    }
    case 'handled': // 앱이 직접 울렸음 → 도우미는 울리지 않음
      await put({ handled: pushLog(st.handled, m.key, 100) });
      break;
    case 'stop':
      await put({ handled: pushLog(st.handled, m.key, 100) });
      if (st.ringing && (st.ringing.event.key === m.key || m.key === 'local')) await stopRing();
      else await put({ queue: st.queue.filter((q) => q.event.key !== m.key) });
      break;
    case 'play': // 앱의 자동재생이 막혔을 때 대신 소리만 재생
      await startRing(m.event, 0, { noNotify: true, noBroadcast: true, noRaise: true });
      break;
    case 'snoozeAck':
      await put({ snoozes: st.snoozes.filter((s) => !m.ids.includes(s.id)) });
      break;
  }
}

/* ---------- 예약 ---------- */
async function reschedule(events) {
  const now = Date.now();
  const existing = await chrome.alarms.getAll();
  const want = new Set(Object.values(events).filter((e) => e.at > now).map((e) => 'm:' + e.key));
  for (const a of existing) if (a.name.startsWith('m:') && !want.has(a.name)) await chrome.alarms.clear(a.name);
  const have = new Set(existing.map((a) => a.name));
  for (const e of Object.values(events)) if (e.at > now && !have.has('m:' + e.key)) await chrome.alarms.create('m:' + e.key, { when: e.at });
}

// 예약된 알람이 있으면 시스템 절전 방지, 울리는 중이면 화면도 켜 둠
async function applyPower(events, settings, ringing) {
  const future = Object.values(events).some((e) => e.at > Date.now());
  if (ringing) chrome.power.requestKeepAwake('display');
  else if (settings.keepAwake && future) chrome.power.requestKeepAwake('system');
  else chrome.power.releaseKeepAwake();
}

chrome.alarms.onAlarm.addListener((al) => serial(async () => {
  if (al.name === 'autostop') return stopRing();
  if (al.name.startsWith('m:')) return fire(al.name.slice(2));
}));

async function fire(key) {
  const st = await getState();
  const e = st.events[key];
  if (!e) return;
  const now = Date.now(), late = Math.max(0, now - e.at);
  delete st.events[key];
  // 반복 알람: 앱이 며칠 닫혀 있어도 도우미가 스스로 다음 회차를 예약
  if (e.rep) {
    const nx = nextFire(e.rep, Math.max(now, e.at));
    if (nx) { const ne = { ...e, at: nx, key: `a:${e.id}@${nx}` }; st.events[ne.key] = ne; await chrome.alarms.create('m:' + ne.key, { when: nx }); }
  }
  await put({ events: st.events });
  if (!st.handled.some((h) => h.key === key)) {
    const visible = [...ports].find((r) => r.visible);
    if (visible) {
      visible.port.postMessage({ type: 'ring', event: e, late });   // 보이는 앱이 직접 울림
    } else if (late < MISSED_MAX) {
      await put({ fired: pushLog(st.fired, key, 200) });
      await startRing(e, late);
    }
  }
  const after = await getState();
  await applyPower(after.events, after.settings, !!after.ringing);
}

/* ---------- 울림 ---------- */
let creating = null;
async function ensureOffscreen() {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (ctx.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['AUDIO_PLAYBACK'], justification: 'MOMENT 알람 소리 재생' })
      .finally(() => { creating = null; });
  }
  await creating;
}

async function startRing(e, late, opt = {}) {
  const st = await getState();
  if (st.ringing) { st.queue.push({ event: e, late, opt }); await put({ queue: st.queue }); return; }
  await put({ ringing: { event: e, late, opt, startedAt: Date.now() } });
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'play', sound: e.sound, volume: st.settings.volume, ramp: e.ramp || 0 });
  } catch (err) { console.warn('[moment] audio', err); }
  if (!opt.noNotify) showNotification(e, late, st.settings);
  if (!opt.noBroadcast) broadcast({ type: 'ring', event: e, late, external: true });
  if (!opt.noRaise && st.settings.raiseWindow) await raiseApp();
  await chrome.alarms.create('autostop', { when: Date.now() + st.settings.ringMin * 60000 });
  chrome.power.requestKeepAwake('display');
}

async function stopRing() {
  const st = await getState();
  const r = st.ringing;
  try { await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' }); } catch {}
  chrome.notifications.clear('ring');
  await chrome.alarms.clear('autostop');
  const next = st.queue.shift();
  await put({ ringing: null, queue: st.queue });
  if (!next) await restoreWindow();
  if (r) broadcast({ type: 'stopped', key: r.event.key });
  if (next) await startRing(next.event, next.late, next.opt);
  else await applyPower(st.events, st.settings, false);
}

function showNotification(e, late, settings) {
  const T = TXT[settings.lang] || TXT.ko;
  const kind = e.kind === 'timer' ? T.timer : late > MISSED_GRACE ? T.missed : T.alarm;
  const msg = [e.kind === 'snooze' ? T.again : '', e.label || '', late > MISSED_GRACE ? T.late.replace('{n}', Math.round(late / 60000)) : ''].filter(Boolean).join(' · ');
  const buttons = [{ title: T.stop }];
  if (e.kind !== 'timer') buttons.push({ title: T.snooze.replace('{n}', settings.snoozeMin) });
  chrome.notifications.create('ring', {
    type: 'basic', iconUrl: 'icons/icon-128.png', title: `MOMENT · ${kind} · ${e.title}`, message: msg || e.title,
    buttons, requireInteraction: true, priority: 2, silent: true,
  });
}

chrome.notifications.onButtonClicked.addListener((id, idx) => serial(async () => {
  if (id !== 'ring') return;
  const st = await getState();
  if (!st.ringing) return chrome.notifications.clear('ring');
  const e = st.ringing.event;
  if (idx === 1) {
    const at = Date.now() + st.settings.snoozeMin * 60000;
    const s = { id: uid(), at, title: e.title, label: e.label || '', sound: e.sound, ramp: e.ramp || 0 };
    const ev = { key: `s:${s.id}@${at}`, at, kind: 'snooze', title: s.title, label: s.label, sound: s.sound, ramp: s.ramp };
    st.events[ev.key] = ev;
    await put({ events: st.events, snoozes: [...st.snoozes, s] });
    await chrome.alarms.create('m:' + ev.key, { when: at });
    broadcast({ type: 'snoozed', snooze: s });
  }
  await put({ handled: pushLog(st.handled, e.key, 100) });
  await stopRing();
}));

chrome.notifications.onClicked.addListener((id) => serial(async () => {
  if (id !== 'ring') return;
  await openApp();
}));
chrome.action.onClicked.addListener(() => openApp());

async function openApp() {
  const tab = [...ports].map((r) => r.port.sender?.tab).find(Boolean);
  if (tab) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
    return;
  }
  const { appUrl } = await getState();
  if (appUrl) await chrome.tabs.create({ url: appUrl });
}

/* ---------- 울릴 때 MOMENT 창을 앞으로 (전체 화면) ---------- */
// 앱 창이 열려 있으면 그 창을 앞으로 꺼내 전체 화면으로, 닫혀 있으면 새 창으로 연다.
// 앱이 보이게 되면 앱이 흰색 깜빡임 등 울림 화면을 띄운다(소리는 도우미가 계속 재생).
async function raiseApp() {
  const tab = [...ports].map((r) => r.port.sender?.tab).find(Boolean);
  try {
    if (tab) {
      const w = await chrome.windows.get(tab.windowId);
      const { raised } = await chrome.storage.local.get('raised');
      if (!raised) await put({ raised: { windowId: w.id, prevState: w.state } });   // 끄면 원래 상태로 복원
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(w.id, { state: 'fullscreen', focused: true, drawAttention: true });
      return;
    }
    const { appUrl } = await getState();
    if (!appUrl) return;
    // 새로 연 창은 끈 뒤에도 그대로 둔다 → 검은 화면 알람시계로 계속 사용
    const w = await chrome.windows.create({ url: appUrl, type: 'popup', state: 'fullscreen', focused: true });
    await put({ raised: { windowId: w.id, prevState: null } });
  } catch (err) { console.warn('[moment] raise', err); }
}
async function restoreWindow() {
  const { raised } = await chrome.storage.local.get('raised');
  await put({ raised: null });
  if (raised?.prevState && raised.prevState !== 'fullscreen') {
    await chrome.windows.update(raised.windowId, { state: raised.prevState }).catch(() => {});
  }
}

/* ---------- 크롬 시작 / 확장 설치·업데이트 ---------- */
// 브라우저 재시작 시 chrome.alarms가 지워질 수 있으므로 저장된 일정으로 다시 예약하고,
// 꺼져 있던 동안 지난 알람은 "놓친 알람"으로 울린다.
async function restore() {
  await put({ ringing: null, queue: [], raised: null });
  const st = await getState();
  const now = Date.now();
  for (const key of Object.keys(st.events)) if (st.events[key].at <= now) await fire(key);
  const after = await getState();
  await reschedule(after.events);
  await applyPower(after.events, after.settings, !!after.ringing);
}
chrome.runtime.onStartup.addListener(() => serial(restore));
chrome.runtime.onInstalled.addListener(() => serial(restore));
