'use strict';
/* TikTok LIVE Games — Control dashboard client. */
const socket = io();
const $ = (id) => document.getElementById(id);
let lastState = null;

const base = location.origin;
// Evo stage names + Stick class names (mirrors of the server constants).
const EVO_STAGE_NAMES = ['Slime', 'Goblin', 'Orc', 'Demon', 'Demon Lord', 'Legendary'];
const STICK_CLASS_NAMES = ['လက်သီး', 'ဓား', 'သေနတ်'];
$('urlMain').textContent = `${base}/overlay`;
// v26 Studio Preview — live overlay in a 9:16 iframe, silent (preview=1 disables announcer + music in overlay.js).
$('previewFrame').src = `${base}/overlay?preview=1`;
$('btnPreviewReload').onclick = () => { $('previewFrame').src = `${base}/overlay?preview=1`; };
$('urlHall').textContent = `${base}/overlay?game=hall`;
$('urlBar').textContent = `${base}/overlay?game=bar`;
$('urlClub').textContent = `${base}/overlay?game=club`;
$('urlProtest').textContent = `${base}/overlay?game=protest`;
$('urlFestival').textContent = `${base}/overlay?game=festival`;
$('urlPrinter').textContent = `${base}/overlay?game=printer`;
$('urlTug').textContent = `${base}/overlay?game=tugofwar`;
$('urlQuiz').textContent = `${base}/overlay?game=quiz`;
$('urlPen').textContent = `${base}/overlay?game=penalty`;
$('urlRace').textContent = `${base}/overlay?game=race`;
$('urlDebate').textContent = `${base}/overlay?game=debate`;
$('urlUno').textContent = `${base}/overlay?game=uno`;
$('urlYama').textContent = `${base}/overlay?game=yama`;
$('urlSquid').textContent = `${base}/overlay?game=squid`;
$('urlChairs').textContent = `${base}/overlay?game=chairs`;
$('urlSlap').textContent = `${base}/overlay?game=slap`;
$('urlDance').textContent = `${base}/overlay?game=dance`;
$('urlMarble').textContent = `${base}/overlay?game=marble`;
$('urlEvo').textContent = `${base}/overlay?game=evo`;
$('urlStick').textContent = `${base}/overlay?game=stick`;
$('urlBattle').textContent = `${base}/overlay?game=battle`;
$('urlHorse').textContent = `${base}/overlay?game=horse`;
$('urlTower').textContent = `${base}/overlay?game=tower`;
$('urlFootball').textContent = `${base}/overlay?game=football`;
$('urlSnake').textContent = `${base}/overlay?game=snake`;
$('urlMath').textContent = `${base}/overlay?game=math`;
$('urlStairs').textContent = `${base}/overlay?game=stairs`;
$('urlTightrope').textContent = `${base}/overlay?game=tightrope`;
$('urlBlob').textContent = `${base}/overlay?game=blob`;
$('urlPimple').textContent = `${base}/overlay?game=pimple`;
$('urlTank').textContent = `${base}/overlay?game=tank`;
$('urlBoss').textContent = `${base}/overlay?game=boss`;
$('urlFlight').textContent = `${base}/overlay?game=flight`;
$('urlGamelist').textContent = `${base}/overlay?game=gamelist`;

function copyText(t, msgEl) {
  const done = () => { if (msgEl) msgEl.textContent = '✅ ကူးယူပြီးပါပြီ'; setTimeout(() => { if (msgEl) msgEl.textContent = ''; }, 2500); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(done).catch(() => fallbackCopy(t, done));
  else fallbackCopy(t, done);
}
function fallbackCopy(t, done) {
  const ta = document.createElement('textarea');
  ta.value = t; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { /* ignore */ }
  document.body.removeChild(ta);
}

$('btnCopyMain').onclick = () => copyText($('urlMain').textContent, $('copyMsg'));
if ($('btnCopyHeaderUrl')) $('btnCopyHeaderUrl').onclick = () => {
  copyText($('urlMain').textContent, $('copyMsg'));
  const btn = $('btnCopyHeaderUrl');
  const orig = btn.textContent;
  btn.textContent = '✅ Copied!';
  setTimeout(() => { btn.textContent = orig; }, 2000);
};
if ($('btnTogglePreview')) $('btnTogglePreview').onclick = () => {
  const dock = $('previewDock');
  if (dock && dock.classList) dock.classList.toggle('hidden');
};
if ($('welcomeGreetToggle')) $('welcomeGreetToggle').onchange = (e) => socket.emit('control', { action: 'setWelcomeGreet', enabled: e.target.checked });
if ($('commentReaderToggle')) $('commentReaderToggle').onchange = (e) => socket.emit('control', { action: 'setCommentReader', enabled: e.target.checked });
if ($('sfxToggle')) $('sfxToggle').onchange = (e) => socket.emit('control', { action: 'setSfxEnabled', enabled: e.target.checked });
if ($('templeAudioToggle')) $('templeAudioToggle').onchange = (e) => socket.emit('control', { action: 'setTempleAudio', enabled: e.target.checked });
if ($('templeAudioVol')) $('templeAudioVol').oninput = (e) => {
  const v = Number(e.target.value) || 0;
  if ($('templeAudioVolLabel')) $('templeAudioVolLabel').textContent = `${v}%`;
  socket.emit('control', { action: 'setTempleAudio', volume: v });
};
if ($('btnTempleAudioSave')) $('btnTempleAudioSave').onclick = () => {
  const url = ($('templeAudioUrl')?.value || '').trim();
  const vol = Number($('templeAudioVol')?.value ?? 65);
  socket.emit('control', { action: 'setTempleAudio', url, volume: vol, enabled: !!$('templeAudioToggle')?.checked });
  if ($('templeAudioMsg')) {
    $('templeAudioMsg').textContent = '✅ တရားသံ ဆက်တင် သိမ်းပြီးပါပြီ';
    setTimeout(() => { if ($('templeAudioMsg')) $('templeAudioMsg').textContent = ''; }, 2500);
  }
};
if ($('templeAudioFile')) $('templeAudioFile').onchange = async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  if ($('templeAudioMsg')) $('templeAudioMsg').textContent = '⏳ Upload တင်နေပါတယ်…';
  try {
    const res = await fetch('/api/upload-temple-audio', {
      method: 'POST',
      headers: { 'x-filename': encodeURIComponent(file.name), 'Content-Type': file.type || 'audio/mpeg' },
      body: file,
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { ok: false, error: `HTTP ${res.status}` }; }
    if ($('templeAudioMsg')) {
      $('templeAudioMsg').textContent = data.ok ? `✅ ${data.filename} ထည့်ပြီးပါပြီ (Loop ON)` : `❌ ${data.error || `HTTP ${res.status}`}`;
    }
  } catch (err) {
    if ($('templeAudioMsg')) $('templeAudioMsg').textContent = `❌ Upload မအောင်မြင်ပါ (${err?.message || 'network'})`;
  }
};
if ($('btnTestJoin')) $('btnTestJoin').onclick = () => socket.emit('control', { action: 'testJoin', nickname: 'Aung Aung' });
if ($('sfxGrid')) $('sfxGrid').onclick = (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('.sfx-pad') : null;
  if (btn && btn.dataset && btn.dataset.sfx) socket.emit('control', { action: 'playSfx', sfx: btn.dataset.sfx });
};
if ($('rightTabs')) $('rightTabs').onclick = (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('.tab-btn') : null;
  if (!btn || !btn.dataset || !btn.dataset.tab) return;
  const tab = btn.dataset.tab;
  Array.from($('rightTabs').children || []).forEach((b) => b.classList.toggle('active', b === btn));
  ['sfx', 'test', 'urls'].forEach((t) => {
    const p = $('pane-' + t);
    if (p && p.classList) p.classList.toggle('active', t === tab);
  });
};
let activeCatalogFilter = 'all';
function applyCatalogFilter() {
  const q = ($('gameSearch')?.value || '').trim().toLowerCase();
  document.querySelectorAll('button.game').forEach((b) => {
    const cat = b.dataset.cat || 'all';
    const label = (b.textContent || '').toLowerCase();
    const matchCat = activeCatalogFilter === 'all' || cat === activeCatalogFilter;
    const matchQ = !q || label.includes(q) || (b.dataset.game || '').toLowerCase().includes(q);
    b.classList.toggle('hidden-card', !(matchCat && matchQ));
  });
}
if ($('catalogFilters')) $('catalogFilters').onclick = (e) => {
  const pill = e.target && e.target.closest ? e.target.closest('.filter-pill') : null;
  if (!pill || !pill.dataset || !pill.dataset.filter) return;
  activeCatalogFilter = pill.dataset.filter;
  Array.from($('catalogFilters').children || []).forEach((el) => el.classList.toggle('active', el === pill));
  applyCatalogFilter();
};
if ($('gameSearch')) $('gameSearch').oninput = applyCatalogFilter;
$('btnConnect').onclick = () => socket.emit('control', { action: 'connect', username: $('username').value.trim() });
$('btnDisconnect').onclick = () => socket.emit('control', { action: 'disconnect' });
$('btnStart').onclick = () => socket.emit('control', { action: 'startRound' });
$('btnStop').onclick = () => socket.emit('control', { action: 'stopRound' });
$('btnReset').onclick = () => { if (confirm('Score အားလုံး ရှင်းပစ်မလား?')) socket.emit('control', { action: 'reset' }); };

$('btnHype').onclick = () => socket.emit('control', { action: 'startHype' });
// Debate — player/team mode + 5 leagues, loaded from /api/debate.
let debateOpts = null;
async function loadDebate() {
  try {
    const res = await fetch('/api/debate');
    debateOpts = await res.json();
    fillDebateSelects();
  } catch { /* dashboard still works without debate options */ }
}
function debateList() {
  if (!debateOpts) return [];
  const db = lastState?.debate;
  if (!db || db.mode === 'player') return debateOpts.players || [];
  return (debateOpts.leagues[db.league] || debateOpts.leagues.premier || {}).teams || [];
}
function fillDebateSelects() {
  const list = debateList();
  for (const id of ['debateASelect', 'debateBSelect']) {
    const sel = $(id);
    const cur = sel.value;
    sel.innerHTML = '';
    list.forEach((o) => {
      const el = document.createElement('option');
      el.value = o.id;
      el.textContent = o.label || o.name;
      sel.appendChild(el);
    });
    if (cur && list.some((o) => o.id === cur)) sel.value = cur;
  }
}
loadDebate();
function debateCfgFromInputs() {
  return {
    mode: lastState?.debate?.mode || 'player',
    league: lastState?.debate?.league || 'premier',
    sideA: { preset: $('debateASelect').value, name: $('debateAName').value.trim(), photo: $('debateAPhoto').value.trim() },
    sideB: { preset: $('debateBSelect').value, name: $('debateBName').value.trim(), photo: $('debateBPhoto').value.trim() },
    title: $('debateTitle').value.trim(),
    minutes: parseFloat($('debateMinutes').value) || 60,
  };
}
$('btnSetDebate').onclick = () => {
  socket.emit('control', { action: 'setDebate', debate: debateCfgFromInputs() });
};
// Side picks apply immediately — no snap-back from the 500ms state sync:
// picking a side IS the save (same as the mode/league buttons).
$('debateASelect').onchange = () => socket.emit('control', { action: 'setDebate', debate: { sideA: { preset: $('debateASelect').value } } });
$('debateBSelect').onchange = () => socket.emit('control', { action: 'setDebate', debate: { sideB: { preset: $('debateBSelect').value } } });
document.querySelectorAll('button.debate-mode').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setDebate', debate: { mode: b.dataset.mode } });
});
document.querySelectorAll('button.debate-league').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setDebate', debate: { league: b.dataset.league } });
});
// Squid Game — mode switch (stops a running round, like the race type).
document.querySelectorAll('button.squid-mode').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setSquidMode', mode: b.dataset.mode });
});
// Yama — host verdict override + judgement window length.
$('btnJudgeHeaven').onclick = () => socket.emit('control', { action: 'judgeYama', verdict: 'heaven' });
$('btnJudgeHell').onclick = () => socket.emit('control', { action: 'judgeYama', verdict: 'hell' });
$('btnSetYama').onclick = () => socket.emit('control', { action: 'setYama', yama: { judgeSecs: parseFloat($('yamaJudgeSecs').value) || 15 } });
$('btnSetTowerTeams').onclick = () => {
  socket.emit('control', { action: 'setTowerTeams', names: { a: $('towerNameA').value, b: $('towerNameB').value } });
  $('towerMsg').textContent = '✅ သိမ်းပြီးပါပြီ';
  setTimeout(() => { $('towerMsg').textContent = ''; }, 2500);
};
// UNO — room + invite inside the Live Games server (not a separate app).
$('btnCreateUno').onclick = () => socket.emit('control', { action: 'createUnoRoom' });
$('btnAddUnoBot').onclick = () => socket.emit('control', { action: 'addUnoBot' });
$('btnStartUno').onclick = () => socket.emit('control', { action: 'startUno' });
$('btnEndUno').onclick = () => { if (confirm('UNO အခန်း ပိတ်ပစ်မလား?')) socket.emit('control', { action: 'endUno' }); };
function unoFlash(msg) {
  $('unoMsg').textContent = msg;
  setTimeout(() => { $('unoMsg').textContent = ''; }, 4000);
}
$('announcerToggle').onchange = (e) => socket.emit('control', { action: 'setAnnouncer', enabled: e.target.checked });
$('voiceSelect').onchange = (e) => socket.emit('control', { action: 'setAnnouncerVoice', voiceId: e.target.value });
$('btnTestVoice').onclick = () => {
  socket.emit('control', { action: 'testAnnouncer' });
  $('voiceMsg').textContent = '🔊 စမ်းနေပါပြီ — overlay မှာ အသံကြားရရင် ရပါပြီ';
  setTimeout(() => { $('voiceMsg').textContent = ''; }, 4000);
};
$('simToggle').onchange = (e) => socket.emit('control', { action: 'toggleSim', on: e.target.checked });
$('btnTestChat').onclick = () => {
  const t = $('testText').value.trim();
  if (t) { socket.emit('control', { action: 'testChat', text: t }); $('testText').value = ''; }
};
$('testText').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnTestChat').click(); });
$('btnTestLike').onclick = () => socket.emit('control', { action: 'testLike', count: 5 });
$('btnTestGift').onclick = () => socket.emit('control', { action: 'testGift', giftName: 'Rose 🌹' });
document.querySelectorAll('button.game').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setGame', game: b.dataset.game });
});
document.querySelectorAll('button.cat[data-category]').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setQuizCategory', category: b.dataset.category });
});
document.querySelectorAll('button.race-type').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setRaceType', type: b.dataset.type });
});
document.querySelectorAll('button.ratio').forEach((b) => {
  b.onclick = () => socket.emit('control', { action: 'setRatio', ratio: b.dataset.ratio });
});
$('musicVolume').oninput = () => { $('musicVolumeLabel').textContent = `${$('musicVolume').value}%`; };
$('btnMusicApply').onclick = () => {
  socket.emit('control', { action: 'setMusic',
    enabled: $('musicToggle').checked,
    loop: $('musicLoop').value,
    customUrl: $('musicUrl').value.trim(),
    volume: parseInt($('musicVolume').value, 10) || 0,
    source: $('musicSource').value,
    tracks: [0, 1, 2, 3, 4].map((i) => $(`musicTrack${i}`).value.trim()),
    playlistLoop: $('musicPlaylistLoop').checked });
  $('musicMsg').textContent = '✅ သိမ်းပြီးပါပြီ';
  setTimeout(() => { $('musicMsg').textContent = ''; }, 2500);
};
$('btnAddQ').onclick = () => {
  const q = $('qText').value.trim();
  const options = [$('qA').value.trim(), $('qB').value.trim(), $('qC').value.trim(), $('qD').value.trim()].filter(Boolean);
  if (!q || options.length < 2) { $('qMsg').textContent = '❌ မေးခွန်းနဲ့ ရွေးစရာ အနည်းဆုံး ၂ ခု လိုပါတယ်'; return; }
  socket.emit('control', { action: 'addQuestion', question: { q, options, correct: parseInt($('qCorrect').value, 10) } });
};

socket.on('controlResult', (r) => {
  if (r.action === 'connect' && !r.ok) $('connError').innerHTML = `<div class="err">${escapeHtml(r.error || 'Connect မအောင်မြင်ပါ')}</div>`;
  if (r.action === 'connect' && r.ok) $('connError').innerHTML = '';
  if (r.action === 'addQuestion') {
    $('qMsg').textContent = r.ok ? `✅ ထည့်ပြီးပါပြီ (စုစုပေါင်း ${r.total} ခု)` : `❌ ${r.error}`;
    if (r.ok) { $('qText').value = ''; ['qA', 'qB', 'qC', 'qD'].forEach((id) => { $(id).value = ''; }); }
  }
  if (r.action === 'setDebate') {
    $('debateMsg').textContent = r.ok ? '✅ Debate သိမ်းပြီးပါပြီ' : `❌ ${r.error || 'မအောင်မြင်ပါ'}`;
    setTimeout(() => { $('debateMsg').textContent = ''; }, 2500);
  }
  if (r.action === 'setYama') {
    $('yamaMsg').textContent = r.ok ? '✅ သိမ်းပြီးပါပြီ' : `❌ ${r.error || 'မအောင်မြင်ပါ'}`;
    setTimeout(() => { $('yamaMsg').textContent = ''; }, 2500);
  }
  if (r.action === 'judgeYama') {
    $('yamaMsg').textContent = r.ok ? `✅ စီရင်ပြီးပါပြီ — ${r.verdict === 'heaven' ? '☁️ နတ်ပြည်' : '🔥 ငရဲ'}` : '❌ အခု စီရင်လို့ မရပါ (စီရင်ခံနေသူ မရှိပါ)';
    setTimeout(() => { $('yamaMsg').textContent = ''; }, 2500);
  }
  if (r.action === 'setRatio') {
    $('ratioMsg').textContent = r.ok ? `✅ Ratio ${r.ratio} သိမ်းပြီးပါပြီ` : '❌ မအောင်မြင်ပါ';
    setTimeout(() => { $('ratioMsg').textContent = ''; }, 2500);
  }
  if (r.action === 'createUnoRoom') unoFlash(r.ok ? `✅ အခန်း ဖွင့်ပြီးပါပြီ — code: ${r.code}` : `❌ ${r.error}`);
  if (r.action === 'addUnoBot') unoFlash(r.ok ? `✅ Bot ထည့်ပြီးပါပြီ (${r.name})` : `❌ ${r.error}`);
  if (r.action === 'startUno') unoFlash(r.ok ? '✅ UNO ပွဲစပါပြီ!' : `❌ ${r.error}`);
});

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

socket.on('state', (s) => {
  lastState = s;
  const c = s.connection;
  const badge = $('statusBadge');
  badge.textContent = c.status === 'live' ? '● LIVE' : c.status === 'sim' ? '🤖 SIM' : c.status === 'connecting' ? 'ချိတ်နေတယ်…' : 'Offline';
  badge.className = 'badge ' + (c.status === 'live' ? 'live' : c.status === 'sim' ? 'sim' : 'off');
  $('headerInfo').textContent = c.username ? `@${c.username}` : '';
  $('connStatus').textContent = c.status === 'live' ? '✅ LIVE ချိတ်ထားတယ်' : c.status === 'sim' ? '🤖 Sim mode' : c.status === 'connecting' ? 'ချိတ်နေတယ်…' : 'Offline';
  $('viewerCount').textContent = c.viewerCount || 0;
  $('roomId').textContent = c.roomId || '—';
  // Overlay viewport readout — the Link source's real size, as the overlay
  // page reports it. It is checked against the dashboard-picked ratio:
  // 9:16 -> 1080×1920, 16:9 -> 1920×1080. Anything else = the Link source's
  // Custom resolution is wrong (delete + re-add it with the target size).
  const ov = s.overlayViewport;
  const exp = s.ratio === '16:9' ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 };
  $('overlayViewport').textContent = ov
    ? (ov.w === exp.w && ov.h === exp.h
      ? `Overlay size: ✅ ${ov.w}×${ov.h}`
      : `Overlay size: ⚠️ ${ov.w}×${ov.h} — Link source ရဲ့ Custom resolution ကို ${exp.w}×${exp.h} ပေးပါ`)
    : 'Overlay size: — (overlay မဖွင့်ရသေးပါ)';
  if (!$('username').value && c.username) $('username').value = '@' + c.username;
  if (c.error) $('connError').innerHTML = `<div class="err">${escapeHtml(c.error)}</div>`;
  else if (c.status !== 'live') $('connError').innerHTML = '';

  document.querySelectorAll('button.game').forEach((b) => {
    const g = b.dataset.game;
    const active = g === 'hall' || g === 'bar' || g === 'club' || g === 'protest' ? s.scene === g : (s.scene === 'game' && s.game === g);
    b.classList.toggle('active', active);
  });
  document.querySelectorAll('button.cat[data-category]').forEach((b) => b.classList.toggle('active', b.dataset.category === s.quiz.category));
  document.querySelectorAll('button.race-type').forEach((b) => b.classList.toggle('active', b.dataset.type === s.race?.type));
  // Debate — mode/league buttons + side pickers (refill when mode/league changes)
  document.querySelectorAll('button.debate-mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.debate?.mode));
  document.querySelectorAll('button.debate-league').forEach((b) => b.classList.toggle('active', b.dataset.league === s.debate?.league));
  if (s.debate && (s.debate.mode !== fillDebateSelects._mode || s.debate.league !== fillDebateSelects._league)) {
    fillDebateSelects._mode = s.debate.mode; fillDebateSelects._league = s.debate.league;
    fillDebateSelects();
  }
  if (s.debate) {
    // Focus guard: while a side dropdown is open (focused), the 500ms state
    // sync must not overwrite the pick — that snap-back made teams
    // unselectable. (The onchange handler already applies the pick at once.)
    if ($('debateASelect').options.length) {
      if (document.activeElement !== $('debateASelect')) $('debateASelect').value = s.debate.sideA.preset;
      if (document.activeElement !== $('debateBSelect')) $('debateBSelect').value = s.debate.sideB.preset;
    }
    if (document.activeElement !== $('debateAName')) $('debateAName').value = s.debate.sideA.customName || '';
    if (document.activeElement !== $('debateAPhoto')) $('debateAPhoto').value = s.debate.sideA.customPhoto || '';
    if (document.activeElement !== $('debateBName')) $('debateBName').value = s.debate.sideB.customName || '';
    if (document.activeElement !== $('debateBPhoto')) $('debateBPhoto').value = s.debate.sideB.customPhoto || '';
    if (document.activeElement !== $('debateTitle')) $('debateTitle').value = s.debate.title || '';
    if (document.activeElement !== $('debateMinutes')) $('debateMinutes').value = s.debate.minutes || 60;
    $('debateVotes').textContent = `${s.debate.sideA.name} ${s.debate.votes.a} မဲ  :  ${s.debate.votes.b} မဲ ${s.debate.sideB.name}` +
      (s.debate.winner ? `  •  🏆 ${(s.debate.winner === 'a' ? s.debate.sideA : s.debate.sideB).name} နိုင်ပါပြီ!`
        : s.debate.phase === 'voting' ? '  •  မဲပေးနေကြပါပြီ' : '');
  }
  // Yama card — queue / current soul / votes / totals (live).
  if (s.yama) {
    const ym = s.yama;
    $('yamaQueue').textContent = `${ym.queue?.length ?? 0} ယောက်` + (ym.queue?.length ? ` — ${ym.queue.slice(0, 5).map((q) => q.nickname).join(', ')}${ym.queue.length > 5 ? ' …' : ''}` : '');
    $('yamaCurrent').textContent = ym.current?.nickname || '—';
    $('yamaVotes').textContent = `${ym.votes?.heaven ?? 0} : ${ym.votes?.hell ?? 0}  •  လာဘ် ${ym.bribes ?? 0}`;
    $('yamaScore').textContent = `☁️ ${ym.heavenScore ?? 0}  •  🔥 ${ym.hellScore ?? 0}` + (ym.verdict ? `  •  ${ym.verdict === 'heaven' ? '☁️ နတ်ပြည်' : '🔥 ငရဲ'}` : '');
    if (document.activeElement !== $('yamaJudgeSecs')) $('yamaJudgeSecs').value = ym.judgeSecs || 15;
  }
  // Squid card — mode / players / light / winner (live).
  if (s.squid) {
    const sq = s.squid;
    const alive = (sq.players || []).filter((p) => !p.out);
    $('squidMode').textContent = sq.mode === 'glass' ? '🪟 မှန်တံတား' : '🔴🟢 မီးနီ မီးစိမ်း';
    $('squidPlayers').textContent = `${alive.length} ယောက် ကျန် • ထွက်သူ ${(sq.players?.length || 0) - alive.length} ယောက်` + (alive.length ? ` — ${alive.slice(0, 5).map((p) => `${p.nickname} (${p.pos})`).join(', ')}${alive.length > 5 ? ' …' : ''}` : '');
    $('squidLight').textContent = sq.mode === 'glass' ? '—' : (sq.light === 'green' ? '🟢 မီးစိမ်း' : '🔴 မီးနီ');
    $('squidWinner').textContent = sq.winner ? (sq.players.find((p) => p.uid === sq.winner)?.nickname || sq.winner) : '—';
    document.querySelectorAll('button.squid-mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === sq.mode));
  }
  // Chairs card — phase / players / chairs / winner (live).
  if (s.chairs) {
    const ch = s.chairs;
    const alive = (ch.players || []).filter((p) => !p.out);
    const phaseMy = ch.phase === 'music' ? '🎵 သီချင်းဖွင့်နေတယ်' : ch.phase === 'sit' ? '🪑 ထိုင်ခုံ လုနေတယ်' : ch.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
    $('chairsPhase').textContent = `${phaseMy} • အချီ ${ch.round ?? 0}`;
    $('chairsPlayers').textContent = `${alive.length} ယောက် ကျန် • ထွက်သူ ${(ch.players?.length || 0) - alive.length} ယောက်` + (alive.length ? ` — ${alive.slice(0, 5).map((p) => `${p.nickname} (${p.sat ?? 0})`).join(', ')}${alive.length > 5 ? ' …' : ''}` : '');
    $('chairsCount').textContent = `${ch.chairs ?? 0} လုံး`;
    $('chairsWinner').textContent = ch.winner ? (ch.players.find((p) => p.uid === ch.winner)?.nickname || ch.winner) : '—';
  }
  // Slap card — champion / challenger / HP / queue / winner (live).
  if (s.slap) {
    const sl = s.slap;
    $('slapChampion').textContent = sl.champion ? `${sl.champion.nickname}${sl.champion.streak ? ` 👑 ${sl.champion.streak} ပွဲဆက်` : ''}` : '—';
    $('slapChallenger').textContent = sl.challenger?.nickname || '—';
    $('slapHp').textContent = `${sl.hp?.champ ?? 100}  :  ${sl.hp?.chall ?? 100}`;
    $('slapQueue').textContent = `${sl.queue?.length ?? 0} ယောက်` + (sl.queue?.length ? ` — ${sl.queue.slice(0, 5).map((q) => q.nickname).join(', ')}${sl.queue.length > 5 ? ' …' : ''}` : '');
    $('slapWinner').textContent = sl.winner?.nickname || '—';
  }
  // Dance card — dancers / hype / DROP / spotlight (live).
  if (s.dance) {
    const dn = s.dance;
    $('danceDancers').textContent = `${dn.dancers?.length ?? 0} ယောက်` + (dn.dancers?.length ? ` — ${dn.dancers.slice(0, 5).map((d) => d.nickname).join(', ')}${dn.dancers.length > 5 ? ' …' : ''}` : '');
    $('danceHype').textContent = `${dn.hype ?? 0}/100` + (dn.drop ? ' • 🎉 DROP!' : '');
    $('danceSpotlight').textContent = dn.spotlightUid ? (dn.dancers.find((d) => d.uid === dn.spotlightUid)?.nickname || dn.spotlightUid) : '—';
    $('dancePhase').textContent = dn.phase === 'party' ? '🕺 ပါတီပွဲ လည်ပတ်နေတယ်' : dn.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  // Marble card — racers / leader / winner (live).
  if (s.marble) {
    const mb = s.marble;
    const sorted = (mb.racers || []).slice().sort((a, b) => b.pos - a.pos);
    $('marbleRacers').textContent = `${mb.racers?.length ?? 0} လုံး` + (sorted.length ? ` — ${sorted.slice(0, 5).map((r) => `${r.nickname} (${Math.floor(r.pos)}%)`).join(', ')}${sorted.length > 5 ? ' …' : ''}` : '');
    $('marbleLeader').textContent = sorted.length ? `${sorted[0].nickname} (${Math.floor(sorted[0].pos)}%)` : '—';
    $('marbleWinner').textContent = mb.winner ? (mb.racers.find((r) => r.uid === mb.winner)?.nickname || mb.winner) : '—';
    $('marblePhase').textContent = mb.phase === 'racing' ? '🔴 ပြိုင်နေတယ်' : mb.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)';
  }
  // Evo card — monsters / top stage / winner (live).
  if (s.evo) {
    const ev = s.evo;
    const ranked = (ev.monsters || []).slice().sort((a, b) => (b.stage - a.stage) || (b.xp - a.xp));
    $('evoMonsters').textContent = `${ev.monsters?.length ?? 0} ကောင်` + (ranked.length ? ` — ${ranked.slice(0, 5).map((m) => `${m.nickname} (${EVO_STAGE_NAMES[m.stage]} • ${m.xp})`).join(', ')}${ranked.length > 5 ? ' …' : ''}` : '');
    $('evoLeader').textContent = ranked.length ? `${ranked[0].nickname} (${EVO_STAGE_NAMES[ranked[0].stage]} • ${ranked[0].xp} XP)` : '—';
    $('evoWinner').textContent = ev.winner ? (ev.monsters.find((m) => m.uid === ev.winner)?.nickname || ev.winner) : '—';
    $('evoPhase').textContent = ev.phase === 'arena' ? '👾 ကွင်း လည်ပတ်နေတယ်' : ev.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  // Stick card — champion / challenger / HP / classes / queue / winner (live).
  if (s.stick) {
    const st = s.stick;
    $('stickChampion').textContent = st.champion ? `${st.champion.nickname}${st.champion.streak ? ` 👑 ${st.champion.streak} ပွဲဆက်` : ''}` : '—';
    $('stickChallenger').textContent = st.challenger?.nickname || '—';
    $('stickHp').textContent = `${st.champion?.hp ?? 100}  :  ${st.challenger?.hp ?? 100}`;
    $('stickClasses').textContent = `${STICK_CLASS_NAMES[st.champion?.cls || 0]}  :  ${STICK_CLASS_NAMES[st.challenger?.cls || 0]}`;
    $('stickQueue').textContent = `${st.queue?.length ?? 0} ယောက်` + (st.queue?.length ? ` — ${st.queue.slice(0, 5).map((q) => q.nickname).join(', ')}${st.queue.length > 5 ? ' …' : ''}` : '');
    $('stickWinner').textContent = st.winner?.nickname || '—';
  }
  // Battle card — teams / kills / winner (live).
  if (s.battle) {
    const bt = s.battle;
    const aAlive = (bt.teamA || []).filter((f) => !f.dead).length;
    const bAlive = (bt.teamB || []).filter((f) => !f.dead).length;
    $('battleTeams').textContent = `🔴 A ${bt.teamA?.length ?? 0} ယောက် (${aAlive} ကျန်)  :  🔵 B ${bt.teamB?.length ?? 0} ယောက် (${bAlive} ကျန်)`;
    $('battleKills').textContent = `${bt.kills?.a ?? 0}  :  ${bt.kills?.b ?? 0}`;
    $('battleWinner').textContent = bt.winner ? `အသင်း ${bt.winner === 'a' ? 'A 🔴' : 'B 🔵'}` : '—';
    $('battlePhase').textContent = bt.phase === 'brawl' ? '💥 တိုက်ပွဲ ဖြစ်နေတယ်' : bt.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  // v24 cards — horse / tower / football / snake / math / stairs /
  // tightrope / blob / pimple (live).
  if (s.horse) {
    const hs = s.horse;
    const sorted = (hs.lanes || []).slice().sort((a, b) => b.pos - a.pos);
    $('horseLanes').textContent = (hs.lanes || []).map((l) => `${l.flag} ${l.name} ${Math.floor(l.pos)}% (${l.backers || 0})`).join('  •  ');
    $('horseLeader').textContent = sorted.length && sorted[0].pos > 0 ? `${sorted[0].flag} ${sorted[0].name} (${Math.floor(sorted[0].pos)}%)` : '—';
    $('horseWinner').textContent = hs.winner !== null && hs.winner !== undefined ? `${hs.lanes[hs.winner]?.flag || ''} ${hs.lanes[hs.winner]?.name || ''}` : '—';
    $('horsePhase').textContent = hs.phase === 'countdown' ? '🏇 မြင်း ရွေးနေတယ် (countdown)' : hs.phase === 'racing' ? '🏇 ပြိုင်နေတယ်' : hs.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.tower) {
    const tw = s.tower;
    if (document.activeElement !== $('towerNameA')) $('towerNameA').value = tw.names?.a || '';
    if (document.activeElement !== $('towerNameB')) $('towerNameB').value = tw.names?.b || '';
    $('towerPos').textContent = `${tw.names?.a || 'A'} ${Math.round(tw.pos ?? 50)}  :  ${100 - Math.round(tw.pos ?? 50)} ${tw.names?.b || 'B'}`;
    $('towerWinner').textContent = tw.winner ? tw.names?.[tw.winner] || '' : '—';
    $('towerPhase').textContent = tw.phase === 'fighting' ? '🗼 တိုက်ပွဲ ဖြစ်နေတယ်' : tw.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.football) {
    const fb = s.football;
    $('footballGoals').textContent = `${fb.goals?.a ?? 0}  :  ${fb.goals?.b ?? 0}`;
    $('footballPos').textContent = `ဘောလုံး ${Math.round(fb.pos ?? 50)}% (အပေါ် = A ဂိုး)`;
    $('footballWinner').textContent = fb.winner ? `အသင်း ${fb.winner === 'a' ? 'A' : 'B'}` : '—';
    $('footballPhase').textContent = fb.phase === 'playing' ? '⚽ ကစားနေတယ်' : fb.phase === 'goal' ? '⚽ ဂိုးးး!' : fb.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.snake) {
    const sn = s.snake;
    const top = Object.values(sn.fed || {}).sort((a, b) => b.n - a.n)[0];
    $('snakeScore').textContent = `${sn.score ?? 0} လုံး`;
    $('snakeLength').textContent = `${(sn.body || []).length} ကွက်`;
    $('snakeTopFeeder').textContent = top ? `${top.nickname} (${top.n})` : '—';
    $('snakeWinner').textContent = sn.winner ? (sn.fed?.[sn.winner]?.nickname || sn.winner) : '—';
    $('snakePhase').textContent = sn.phase === 'playing' ? '🐍 လှုပ်ရှားနေတယ်' : sn.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.math) {
    const mt = s.math;
    const top = Object.values(mt.scores || {}).sort((a, b) => b.points - a.points)[0];
    $('mathQuestion').textContent = mt.q ? `မေးခွန်း ${(mt.qIndex ?? 0) + 1}/10 — ${mt.q.a} ${mt.q.op} ${mt.q.b} = ?` : '—';
    $('mathTop').textContent = top ? `${top.nickname} (${top.points})` : '—';
    $('mathWinner').textContent = mt.winner ? (mt.scores?.[mt.winner]?.nickname || mt.winner) : '—';
    $('mathPhase').textContent = mt.phase === 'answering' ? '🧮 ဖြေနေတယ်' : mt.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.stairs) {
    const st = s.stairs;
    const top = Object.values(st.ups || {}).sort((a, b) => b.ups - a.ups)[0];
    $('stairsHeight').textContent = `${st.height ?? 0}/1000 လှေကား`;
    $('stairsTop').textContent = top ? `${top.nickname} (${top.ups})` : '—';
    $('stairsWinner').textContent = st.winner ? (st.ups?.[st.winner]?.nickname || st.winner) : '—';
    $('stairsPhase').textContent = st.phase === 'climbing' ? '🪜 တက်နေတယ်' : st.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.tightrope) {
    const tr = s.tightrope;
    const top = Object.values(tr.steadied || {}).sort((a, b) => b.n - a.n)[0];
    $('tightropeProgress').textContent = `${tr.progress ?? 0}%`;
    $('tightropeBalance').textContent = `${tr.balance ?? 0} (${(tr.balance ?? 0) > 0 ? 'ညာဘက် ယိမ်း' : (tr.balance ?? 0) < 0 ? 'ဘယ်ဘက် ယိမ်း' : 'တည့်'})`;
    $('tightropeTop').textContent = top ? `${top.nickname} (${top.n})` : '—';
    $('tightropeWinner').textContent = tr.winner ? (tr.steadied?.[tr.winner]?.nickname || tr.winner) : '—';
    $('tightropePhase').textContent = tr.phase === 'walking' ? '🪢 လျှောက်နေတယ်' : tr.phase === 'finished' ? (tr.crossed ? '🏁 ဖြတ်နိုင်ပြီ' : '🏁 ပြုတ်ကျသွားပြီ') : 'စောင့်နေတယ်';
  }
  if (s.blob) {
    const bl = s.blob;
    const alive = (bl.blobs || []).filter((b) => b.hp > 0);
    $('blobBlobs').textContent = `${bl.blobs?.length ?? 0} ကောင်` + (bl.blobs?.length ? ` — ${bl.blobs.slice(0, 5).map((b) => `${b.nickname} (${b.hp})`).join(', ')}${bl.blobs.length > 5 ? ' …' : ''}` : '');
    $('blobAlive').textContent = `${alive.length} ကောင် ကျန်တယ်`;
    $('blobWinner').textContent = bl.winner ? (bl.blobs.find((b) => b.uid === bl.winner)?.nickname || bl.winner) : '—';
    $('blobPhase').textContent = bl.phase === 'brawl' ? '🫧 တိုက်ပွဲ ဖြစ်နေတယ်' : bl.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)';
  }
  if (s.pimple) {
    const pm = s.pimple;
    const top = Object.entries(pm.pops || {}).sort((a, b) => b[1].pops - a[1].pops)[0];
    $('pimpleCount').textContent = `${(pm.pimples || []).length} လုံး`;
    $('pimpleTop').textContent = top ? `${top[1].nickname} (${top[1].pops})` : '—';
    $('pimpleWinner').textContent = pm.winner ? (pm.pops?.[pm.winner]?.nickname || pm.winner) : '—';
    $('pimplePhase').textContent = pm.phase === 'popping' ? '🫧 ဖောက်နေတယ်' : pm.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.tank) {
    const tk = s.tank;
    const alive = (tk.tanks || []).filter((t) => t.hp > 0);
    const top = (tk.top5 || [])[0];
    $('tankTanks').textContent = `${tk.tanks?.length ?? 0} စီး` + (tk.tanks?.length ? ` — ${tk.tanks.slice(0, 5).map((t) => `${t.nickname} (${t.hp})`).join(', ')}${tk.tanks.length > 5 ? ' …' : ''}` : '');
    $('tankAlive').textContent = `${alive.length} စီး ကျန်တယ်`;
    $('tankTop').textContent = top ? `${top.nickname} (💀 ${top.kills})` : '—';
    $('tankWinner').textContent = tk.winner ? (tk.tanks.find((t) => t.uid === tk.winner)?.nickname || tk.winner) : '—';
    $('tankPhase').textContent = tk.phase === 'fighting' ? '🛡️ တိုက်ပွဲ ဖြစ်နေတယ်' : tk.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)';
  }
  if (s.boss) {
    const bs = s.boss;
    const top = (bs.top5 || [])[0];
    $('bossLevel').textContent = `Lv.${bs.level ?? 1}`;
    $('bossHp').textContent = `${bs.hp ?? 0} / ${bs.maxHp ?? 0}`;
    $('bossTop').textContent = top ? `${top.nickname} (🔥 ${top.dmg})` : '—';
    $('bossMvp').textContent = bs.mvp ? ((bs.top5 || []).find((e) => e.uid === bs.mvp)?.nickname || bs.mvp) : '—';
    $('bossPhase').textContent = bs.phase === 'fighting' ? '⚔️ တိုက်ပွဲ ဖြစ်နေတယ်' : bs.phase === 'celebrating' ? '💥 ဘီလူး ကျသွားပြီ!' : bs.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
  }
  if (s.flight) {
    const fl = s.flight;
    $('flightDest').textContent = `${fl.destMy || 'ဘာလီ'} (${fl.flightNo || 'SL 921'} · Gate ${fl.gate || 'A6'})`;
    $('flightBoarded').textContent = `${(fl.boarded || []).length} / 50`;
    $('flightQueue').textContent = `${(fl.queue || []).length} ယောက်`;
    $('flightFlights').textContent = `${fl.flightsDone ?? 0} စင်း`;
    $('flightPhase').textContent = fl.phase === 'boarding' ? '🛫 တန်းစီ တက်နေတယ်' : fl.phase === 'finalcall' ? '📣 FINAL CALL' : fl.phase === 'departed' ? '✈️ ထွက်သွားပြီ' : 'စောင့်နေတယ်';
  }
  const sceneNames = { hall: 'တရားပွဲ', bar: 'ဘား', club: 'ကလပ် + DJ', protest: 'ဆန္ဒပြ', festival: 'ဘုရားပွဲဈေး', printer: 'ပရင်တာ', gamelist: 'Game List', game: ({ tugofwar: 'ကြိုးဆွဲ', quiz: 'ဉာဏ်စမ်း', penalty: 'ပင်နယ်တီ', race: 'ပြိုင်ပွဲ', debate: 'စကားစစ်ထိုး', yama: 'ယမမင်း စီရင်ခန်း', uno: 'UNO', squid: 'Squid Game', chairs: 'ထိုင်ခုံလုပွဲ', slap: 'ပါးရိုက်ကွင်း', dance: 'ကခုန်ပွဲ', marble: 'မာဘယ်ပြိုင်ပွဲ', evo: 'မွန်းစတား', stick: 'တုတ်ဒိုင်း', battle: 'တိုက်ပွဲကွင်း', horse: 'မြင်းပြိုင်ပွဲ', tower: 'မျှော်စင်တိုက်ပွဲ', football: 'ဘောလုံးတွန်းပွဲ', snake: 'မြွေ', math: 'သင်္ချာပြိုင်ပွဲ', stairs: 'လှေကားတက် ၁၀၀၀', tightrope: 'ကြိုးတန်းလမ်းလျှောက်', tank: 'တင့်ကားတိုက်ပွဲ', boss: 'ဘီလူးတိုက်ပွဲ', blob: 'ဘလော့ဗ်တိုက်ပွဲ', pimple: 'ဝက်ခြံဖောက်ပွဲ', flight: 'လေယာဉ်စီးခြင်း' })[s.game] };
  $('sceneInfo').textContent = s.scene === 'game' ? `ဂိမ်း — ${sceneNames.game}` : sceneNames[s.scene];
  // Ratio buttons + Studio target line + dynamic Preview aspect ratio follow the server state.
  document.querySelectorAll('button.ratio').forEach((b) => b.classList.toggle('active', b.dataset.ratio === (s.ratio || '9:16')));
  $('ratioTarget').textContent = s.ratio === '16:9' ? 'Studio Custom resolution: 1920×1080 (16:9) — stage က အလယ်မှာ pillarbox ဖြစ်မယ်' : 'Studio Custom resolution: 1080×1920 (9:16)';
  if ($('previewFrame') && $('previewFrame').classList) $('previewFrame').classList.toggle('landscape', s.ratio === '16:9');
  $('musicToggle').checked = !!s.music.enabled;
  $('musicLoop').value = s.music.loop;
  if (document.activeElement !== $('musicUrl')) $('musicUrl').value = s.music.customUrl || '';
  // Music: volume + source + playlist (live label follows the slider).
  $('musicVolume').value = s.music.volume ?? 50;
  $('musicVolumeLabel').textContent = `${s.music.volume ?? 50}%`;
  $('musicSource').value = s.music.source || 'loop';
  for (let i = 0; i < 5; i++) {
    if (document.activeElement !== $(`musicTrack${i}`)) $(`musicTrack${i}`).value = (s.music.tracks || [])[i] || '';
  }
  $('musicPlaylistLoop').checked = s.music.playlistLoop !== false;
  if (s.templeAudio) {
    if ($('templeAudioToggle')) $('templeAudioToggle').checked = !!s.templeAudio.enabled;
    if ($('templeAudioVol')) $('templeAudioVol').value = s.templeAudio.volume ?? 65;
    if ($('templeAudioVolLabel')) $('templeAudioVolLabel').textContent = `${s.templeAudio.volume ?? 65}%`;
    if ($('templeAudioUrl') && document.activeElement !== $('templeAudioUrl')) $('templeAudioUrl').value = s.templeAudio.url || '';
  }

  // Announcer (sync from server state)
  if (s.announcer) {
    $('announcerToggle').checked = !!s.announcer.enabled;
    if ($('welcomeGreetToggle')) $('welcomeGreetToggle').checked = s.announcer.welcomeGreet !== false;
    if ($('commentReaderToggle')) $('commentReaderToggle').checked = !!s.announcer.commentReader;
    if ($('sfxToggle')) $('sfxToggle').checked = s.announcer.sfxEnabled !== false;
    if (s.announcer.voiceId === 'nilar' || s.announcer.voiceId === 'thiha') $('voiceSelect').value = s.announcer.voiceId;
    const vm = $('voiceMode');
    if (s.announcer.voice) {
      const modeLabel = { synthesis: 'Edge built-in အသံ', 'edge-api': 'Server TTS + Clips', clips: 'ကြိုတင် အသံဖိုင် + Server TTS', none: 'အသံ မရပါ' }[s.announcer.voice.mode] || s.announcer.voice.mode;
      vm.textContent = '🎙️ ' + modeLabel + (s.announcer.voice.voice ? ' — ' + s.announcer.voice.voice : '');
    } else if (s.game === 'flight') {
    const fl = s.flight || {};
    const b = fl.boarded || [];
    html = `<div class="kv"><span>ခရီးစဉ်</span><b>${escapeHtml(fl.destMy || 'ဘာလီ')} (${escapeHtml(fl.flightNo || 'SL 921')} · Gate ${escapeHtml(fl.gate || 'A6')})</b></div>
      <div class="kv"><span>တက်ပြီးသား / တန်းစီ</span><b>${b.length}/50 • ${(fl.queue || []).length} ယောက်</b></div>` +
      (b.length ? '<table><tr><th>#</th><th>ခရီးသည်</th><th>Seat</th><th>Zone</th></tr>' +
        b.slice(-10).reverse().map((p, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(p.nickname)}</td><td>${escapeHtml(p.seat)}</td><td>${escapeHtml(p.zone)}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ခရီးသည် မရှိသေးပါ — "me" လို့ chat ရေးပါ</p>');
  } else {
      vm.textContent = 'အသံလမ်း စစ်နေပါတယ်… (overlay ဖွင့်ထားမှ ပေါ်ပါမယ်)';
    }
  }
  // Active Game Hero + Contextual Inspector
  const activeKey = s.scene === 'game' ? s.game : s.scene;
  const heroImgs = {
    hall: '/assets/temple-bg.jpg', protest: '/assets/protest-bg.jpg', festival: '/assets/festival-bg.jpg', printer: '/assets/printer-bg.jpg',
    debate: '/assets/debate-stage-bg.jpg', yama: '/assets/yama-stage-bg.jpg', squid: '/assets/squid-bg.jpg', chairs: '/assets/chairs-bg.jpg',
    slap: '/assets/slap-bg.jpg', dance: '/assets/dance-bg.jpg', marble: '/assets/marble-bg.jpg', evo: '/assets/evo-bg.jpg',
    stick: '/assets/stick-bg.jpg', battle: '/assets/battle-bg.jpg', horse: '/assets/horse-bg.jpg', tower: '/assets/tower-bg.jpg',
    football: '/assets/football-bg.jpg', penalty: '/assets/football-bg.jpg', snake: '/assets/snake-bg.jpg', math: '/assets/math-bg.jpg',
    stairs: '/assets/stairs-bg.jpg', tightrope: '/assets/tightrope-bg.jpg', blob: '/assets/blob-bg.jpg', pimple: '/assets/pimple-bg.jpg',
    tank: '/assets/tank-bg.jpg', boss: '/assets/boss-biloo.jpg', flight: '/assets/flight-bg.jpg',
  };
  if ($('heroTitle')) $('heroTitle').textContent = s.scene === 'game' ? (sceneNames.game || s.game) : (sceneNames[s.scene] || s.scene);
  if ($('heroThumb')) $('heroThumb').src = heroImgs[activeKey] || '/assets/temple-bg.jpg';
  if ($('inspectorWrap')) {
    Array.from($('inspectorWrap').children || []).forEach((el) => {
      const target = el.dataset?.inspector;
      const show = target === activeKey || (activeKey === 'tugofwar' && target === 'debate');
      if (el.classList) el.classList.toggle('inspector-active', show);
    });
  }

  // UNO room box (invite code + link + players) — synced from server state
  // so a dashboard reload still shows the live room.
  if (s.uno) {
    const u = s.uno;
    const link = `${base}/uno/join?room=${u.code}`;
    const phaseMy = u.phase === 'lobby' ? 'စောင့်နေတယ်' : u.phase === 'playing' ? 'ပွဲလည်ပတ်နေတယ်' : 'ပွဲပြီးပြီ';
    $('unoRoomBox').innerHTML = `<div class="kv"><span>အခန်း code</span><b>${escapeHtml(u.code)}</b></div>
      <div class="kv"><span>အခြေအနေ</span><b>${phaseMy}</b></div>
      <code class="url">${link}</code>
      <div class="row" style="margin-top:6px"><button id="btnCopyUno">📋 Invite link ကူးယူမယ်</button></div>` +
      (u.players.length
        ? '<table style="margin-top:8px"><tr><th>ကစားသမား</th><th>ဖဲ</th><th></th></tr>' +
          u.players.map((p, i) => `<tr><td>${p.isBot ? '🤖 ' : ''}${escapeHtml(p.name)}${i === u.turn && u.phase === 'playing' ? ' 👉' : ''}${p.connected ? '' : ' (ထွက်သွားတယ်)'}</td><td>${p.cards}</td><td>${p.uno ? '🙌 UNO!' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ကစားသမား မဝင်ရသေးပါ — invite link ဝေမျှပါ</p>');
    const cb = $('btnCopyUno');
    if (cb) cb.onclick = () => copyText(link, $('unoMsg'));
  } else if (s.game === 'flight') {
    const fl = s.flight || {};
    const b = fl.boarded || [];
    html = `<div class="kv"><span>ခရီးစဉ်</span><b>${escapeHtml(fl.destMy || 'ဘာလီ')} (${escapeHtml(fl.flightNo || 'SL 921')} · Gate ${escapeHtml(fl.gate || 'A6')})</b></div>
      <div class="kv"><span>တက်ပြီးသား / တန်းစီ</span><b>${b.length}/50 • ${(fl.queue || []).length} ယောက်</b></div>` +
      (b.length ? '<table><tr><th>#</th><th>ခရီးသည်</th><th>Seat</th><th>Zone</th></tr>' +
        b.slice(-10).reverse().map((p, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(p.nickname)}</td><td>${escapeHtml(p.seat)}</td><td>${escapeHtml(p.zone)}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ခရီးသည် မရှိသေးပါ — "me" လို့ chat ရေးပါ</p>');
  } else {
    $('unoRoomBox').innerHTML = '<p class="mut">အခန်း မဖွင့်ရသေးပါ</p>';
  }

  // Top Gifters board
  $('giftersBox').innerHTML = s.topGifters?.length
    ? '<table><tr><th>#</th><th>နာမည်</th><th>Gift</th></tr>' +
      s.topGifters.map((x, i) => `<tr><td>${i + 1}</td><td>${i === 0 ? '👑 ' : ''}${escapeHtml(x.nickname)}</td><td>${x.points}</td></tr>`).join('') + '</table>'
    : '<p class="mut">Gift ပို့သူ မရှိသေးပါ</p>';
  $('roundInfo').textContent = s.round.active ? `အချီ ${s.round.roundNo} • လည်ပတ်နေတယ်` : s.round.roundNo ? `အချီ ${s.round.roundNo} • ရပ်ထားတယ်` : '—';
  $('roundPhase').textContent = s.round.phase;
  $('simToggle').checked = !!s.sim;

  $('stChats').textContent = s.stats.chats;
  $('stLikes').textContent = s.stats.likes;
  $('stGifts').textContent = s.stats.gifts;
  $('stJoins').textContent = s.stats.joins;
  $('stDiamonds').textContent = s.stats.diamonds ?? 0;
  $('stFollows').textContent = s.stats.follows ?? 0;

  // score box per scene / game
  let html = '';
  if (s.scene === 'hall' || s.scene === 'bar' || s.scene === 'club' || s.scene === 'protest' || s.scene === 'festival' || s.scene === 'printer' || s.scene === 'gamelist') {
    if (s.scene === 'gamelist') {
      // Menu votes — the host picks the top-voted game from the dashboard.
      const v = s.gamelist?.votes || {};
      const order = [['slap', '👋 ပါးရိုက်ကွင်း'], ['stick', '🥊 တုတ်ဒိုင်း'], ['tugofwar', '💪 ကြိုးဆွဲ'], ['battle', '💥 တိုက်ပွဲကွင်း'], ['debate', '🗣️ စကားစစ်ထိုး'], ['tower', '🗼 မျှော်စင်တိုက်ပွဲ'], ['football', '⚽ ဘောလုံးတွန်းပွဲ'], ['race', '🏃 ပြိုင်ပွဲ'], ['marble', '🔴 မာဘယ်ပြိုင်ပွဲ'], ['penalty', '⚽ ပင်နယ်တီ'], ['horse', '🏇 မြင်းပြိုင်ပွဲ'], ['stairs', '🪜 လှေကားတက် ၁၀၀၀'], ['chairs', '🪑 ထိုင်ခုံလုပွဲ'], ['squid', '🦑 Squid Game'], ['yama', '⚖️ ယမမင်း'], ['snake', '🐍 မြွေ'], ['tightrope', '🪢 ကြိုးတန်းလမ်းလျှောက်'], ['tank', '🛡️ တင့်ကားတိုက်ပွဲ'], ['boss', '😈 ဘီလူးတိုက်ပွဲ'], ['quiz', '🧠 ဉာဏ်စမ်း'], ['uno', '🃏 UNO'], ['math', '🧮 သင်္ချာပြိုင်ပွဲ'], ['dance', '🕺 ကခုန်ပွဲ'], ['evo', '👾 မွန်းစတား'], ['blob', '🫧 ဘလော့ဗ်တိုက်ပွဲ'], ['pimple', '🫧 ဝက်ခြံဖောက်ပွဲ']];
      const topKey = order.reduce((a, [k]) => ((v[k] || 0) > (v[a] || 0) ? k : a), 'slap');
      const topName = order.find(([k]) => k === topKey)[1];
      html = `<div class="kv"><span>Scene</span><b>🎮 Game List</b></div>
        <div class="kv"><span>ဦးဆောင်နေတာ</span><b>${(v[topKey] || 0) > 0 ? `${topName} (${v[topKey]} မဲ)` : '—'}</b></div>` +
        '<table><tr><th>#</th><th>ဂိမ်း</th><th>မဲ</th></tr>' +
        order.map(([k, name], i) => `<tr><td>${i + 1}</td><td>${name}</td><td>${v[k] || 0}</td></tr>`).join('') + '</table>';
    } else if (s.scene === 'festival') {
      // Festival market — top coin holders + recent buys + snack menu.
      const fest = s.festival || { coins: {}, bought: [] };
      const holders = Object.entries(fest.coins || {}).map(([uid, coins]) => ({ uid, coins })).sort((a, b) => b.coins - a.coins).slice(0, 5);
      const nick = (uid) => (s.audience.list.find((a) => a.uid === uid)?.nickname || uid);
      html = `<div class="kv"><span>Scene</span><b>🛕 ဘုရားပွဲဈေး</b></div>
        <div class="kv"><span>ဈေးဝယ်သူ</span><b>${s.audience.total} ယောက်</b></div>
        <div class="kv"><span>မုန့် အခမဲ့</span><b>1 🍜 မုန့်လက်ဆောင်း • 2 🍌 ငှက်ပျောကြော် • 3 🍮 ရွှေကြည် • 4 🍲 မုန့်တီ</b></div>
        <div class="kv"><span>မုန့် 🪙၅</span><b>5 👑 မုန့်လုံးကြီး • 6 🥤 ရွှေရင်အေး</b></div>
        <div class="kv"><span>Gift ပို့ရင်</span><b>🪙၅ ရ</b></div>` +
        (holders.length ? '<table><tr><th>🪙 အများဆုံး</th><th>coins</th></tr>' +
          holders.map((h) => `<tr><td>${escapeHtml(nick(h.uid))}</td><td>🪙${h.coins}</td></tr>`).join('') + '</table>' : '<p class="mut">coin မရှိသေးပါ — Gift ပို့ပြီး စုပါ</p>') +
        (fest.bought?.length ? '<table><tr><th>နောက်ဆုံး ဝယ်သူ</th><th>မုန့်</th><th></th></tr>' +
          fest.bought.slice(0, 8).map((b) => `<tr><td>${escapeHtml(b.nickname)}</td><td>${b.emoji} ${escapeHtml(b.name)}</td><td>${b.paid ? '👑 🪙၅' : 'အခမဲ့'}</td></tr>`).join('') + '</table>' : '');
    } else if (s.scene === 'hall') {
      // Interactive temple — merit board (top 5) + recent lanterns/fortunes.
      const tp = s.temple || { merit: [], lanterns: [], fortunes: [] };
      html = `<div class="kv"><span>Scene</span><b>🙏 တရားပွဲ — မြန်မာဘုရား</b></div>
        <div class="kv"><span>တရားနာယူနေသူ</span><b>${s.audience.total} ယောက်</b></div>
        <div class="kv"><span>Like = 🪵 ကုသိုလ်</span><b>+1</b></div>
        <div class="kv"><span>Follow/Share = 🔔 ကုသိုလ်</span><b>+10</b></div>
        <div class="kv"><span>Gift = ကုသိုလ်</span><b>+5 (တစ်ကြိမ်)</b></div>` +
        ((tp.merit || []).length ? '<table><tr><th>#</th><th>နာမည်</th><th>🪙 ကုသိုလ်</th></tr>' +
          tp.merit.slice(0, 5).map((m, i) => `<tr><td>${i + 1}</td><td>${i === 0 ? '👑 ' : ''}${escapeHtml(m.nickname)}</td><td>${m.points}</td></tr>`).join('') + '</table>' : '<p class="mut">ကုသိုလ် မရှိသေးပါ — Like / Follow / Gift နဲ့ စုပါ</p>') +
        ((tp.lanterns || []).length ? '<table><tr><th>🏮 နောက်ဆုံး ဆုတောင်း</th><th>ဆု</th></tr>' +
          tp.lanterns.slice(0, 5).map((l) => `<tr><td>${escapeHtml(l.nickname)}</td><td>${escapeHtml(l.wish)}</td></tr>`).join('') + '</table>' : '') +
        ((tp.fortunes || []).length ? '<table><tr><th>🔮 နောက်ဆုံး ဗေဒင်</th><th>ဟောချက်</th></tr>' +
          tp.fortunes.slice(0, 3).map((f) => `<tr><td>${escapeHtml(f.nickname)}</td><td>${escapeHtml(f.result)}</td></tr>`).join('') + '</table>' : '');
    } else if (s.scene === 'printer') {
      // Virtual printer — recent papers (gold = gift paper).
      const pr = s.printer || { papers: [] };
      html = `<div class="kv"><span>Scene</span><b>🖨️ ပရင်တာ</b></div>
        <div class="kv"><span>စာရွက်</span><b>${(pr.papers || []).length} ရွက်</b></div>
        <div class="kv"><span>ဘယ်လို ထုတ်လဲ</span><b>"print &lt;စာသား&gt;" လို့ ရိုက်ပါ</b></div>
        <div class="kv"><span>Gift ပို့ရင်</span><b>ရွှေစာရွက် 👑</b></div>` +
        ((pr.papers || []).length ? '<table><tr><th>နောက်ဆုံး ထုတ်သူ</th><th>စာသား</th><th></th></tr>' +
          pr.papers.slice(0, 8).map((p) => `<tr><td>${escapeHtml(p.nickname)}</td><td>${escapeHtml(p.text)}</td><td>${p.gold ? '👑' : ''}</td></tr>`).join('') + '</table>' : '<p class="mut">စာရွက် မရှိသေးပါ — "print မင်္ဂလာပါ!" လို့ စမ်းကြည့်ပါ</p>');
    } else if (s.game === 'flight') {
    const fl = s.flight || {};
    const b = fl.boarded || [];
    html = `<div class="kv"><span>ခရီးစဉ်</span><b>${escapeHtml(fl.destMy || 'ဘာလီ')} (${escapeHtml(fl.flightNo || 'SL 921')} · Gate ${escapeHtml(fl.gate || 'A6')})</b></div>
      <div class="kv"><span>တက်ပြီးသား / တန်းစီ</span><b>${b.length}/50 • ${(fl.queue || []).length} ယောက်</b></div>` +
      (b.length ? '<table><tr><th>#</th><th>ခရီးသည်</th><th>Seat</th><th>Zone</th></tr>' +
        b.slice(-10).reverse().map((p, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(p.nickname)}</td><td>${escapeHtml(p.seat)}</td><td>${escapeHtml(p.zone)}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ခရီးသည် မရှိသေးပါ — "me" လို့ chat ရေးပါ</p>');
  } else {
    const names = { hall: 'တရားပွဲ', bar: 'ဘား', club: 'ကလပ် + DJ', protest: 'ဆန္ဒပြ' };
    const recent = [...s.audience.list].slice(-5).reverse();
    html = `<div class="kv"><span>Scene</span><b>${names[s.scene]}</b></div>
      <div class="kv"><span>ပါဝင်နေသူ (စုစုပေါင်း)</span><b>${s.audience.total} ယောက်</b></div>
      <div class="kv"><span>ခု ပြနေသူ</span><b>${s.audience.list.length} ယောက်</b></div>` +
      (recent.length ? '<table><tr><th>နောက်ဆုံး ဝင်လာသူ</th></tr>' +
        recent.map((x) => `<tr><td>${x.tier === 2 ? '👑 ' : ''}${escapeHtml(x.nickname)}</td></tr>`).join('') + '</table>' : '');
    }
  } else if (s.game === 'tugofwar') {
    const sw = (c) => `<span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${c};vertical-align:-1px"></span>`;
    const n1 = escapeHtml(s.teams?.t1?.name || 'အသင်း ၁'), n2 = escapeHtml(s.teams?.t2?.name || 'အသင်း ၂');
    const c1 = s.teams?.t1?.color || '#ef4444', c2 = s.teams?.t2?.color || '#3b82f6';
    html = `<div class="kv"><span>${sw(c1)} ${n1} — အနိုင်အချီ</span><b>${s.tug.score.t1}</b></div>
      <div class="kv"><span>${sw(c2)} ${n2} — အနိုင်အချီ</span><b>${s.tug.score.t2}</b></div>
      <div class="kv"><span>ကြိုး အနေအထား</span><b>${s.tug.pos > 0 ? `${n1} ဘက် +${s.tug.pos}` : s.tug.pos < 0 ? `${n2} ဘက် ${s.tug.pos}` : 'အလယ်'}</b></div>
      <div class="kv"><span>${n1} လူ</span><b>${s.tug.team1.length} ယောက်</b></div>
      <div class="kv"><span>${n2} လူ</span><b>${s.tug.team2.length} ယောက်</b></div>` +
      (s.hype?.active ? `<div class="kv"><span>📣 Hype</span><b>လေတိုက်နေတယ် — ပရိသတ်တွေ အသင်းရွေးနေပြီ</b></div>` : '');
  } else if (s.game === 'quiz') {
    const q = s.quiz.question;
    $('quizNow').textContent = q ? `လက်ရှိမေးခွန်း: ${q.q}` : 'မေးခွန်း မရှိသေးပါ — Start နှိပ်ပါ';
    html = `<div class="kv"><span>ဖြေပြီးသူ</span><b>${s.quiz.totalAnswers} ယောက်</b></div>
      <div class="kv"><span>အဖြေမှန်သူ</span><b>${s.quiz.correctCount} ယောက်</b></div>` +
      (s.quiz.scores?.length ? '<table><tr><th>#</th><th>နာမည်</th><th>မှတ်</th></tr>' +
        s.quiz.scores.map((x, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.points}</td></tr>`).join('') + '</table>' : '<p class="mut">ရမှတ် မရှိသေးပါ</p>');
  } else if (s.game === 'race') {
    const typeName = s.race?.type === 'swimming' ? 'ရေကူး' : 'အပြေး';
    const emoji = s.race?.type === 'swimming' ? '🏊' : '🏃';
    let leader = 0, best = -1;
    (s.race?.positions || []).forEach((p, i) => { if (p > best) { best = p; leader = i + 1; } });
    html = `<div class="kv"><span>အမျိုးအစား</span><b>${emoji} ${typeName}</b></div>
      <div class="kv"><span>အခြေအနေ</span><b>${s.race?.phase || 'idle'}</b></div>` +
      (s.race?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>နံပါတ် ${s.race.winner}</b></div>`
        : (best > 0 ? `<div class="kv"><span>ဦးဆောင်သူ</span><b>နံပါတ် ${leader} (${Math.round(best)}%)</b></div>` : '')) +
      '<table><tr><th>#</th><th>ရောက်ရှိ</th><th>အားပေးသူ</th></tr>' +
      (s.race?.positions || []).map((p, i) => `<tr><td>${i + 1}</td><td>${Math.round(p)}%</td><td>${s.race.supporters?.[i] ?? 0} ယောက်</td></tr>`).join('') + '</table>';
  } else if (s.game === 'debate') {
    const db = s.debate;
    const total = (db?.votes?.a || 0) + (db?.votes?.b || 0);
    const pctA = total > 0 ? Math.round((db.votes.a / total) * 100) : 50;
    html = `<div class="kv"><span>ခေါင်းစဉ်</span><b>${escapeHtml(db?.title || '')}</b></div>
      <div class="kv"><span>အမျိုးအစား</span><b>${db?.mode === 'team' ? '🛡️ အသင်း' : '👤 ကစားသမား'}${db?.mode === 'team' ? ' • ' + escapeHtml(db?.league || '') : ''}</b></div>
      <div class="kv"><span>ကြာချိန်</span><b>${db?.minutes || 60} မိနစ်</b></div>
      <div class="kv"><span>အခြေအနေ</span><b>${db?.phase || 'idle'}</b></div>
      <div class="kv"><span>🔴 ${escapeHtml(db?.sideA?.name || '')}</span><b>${db?.votes?.a ?? 0} မဲ (${pctA}%)</b></div>
      <div class="kv"><span>🔵 ${escapeHtml(db?.sideB?.name || '')}</span><b>${db?.votes?.b ?? 0} မဲ (${100 - pctA}%)</b></div>` +
      (db?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml((db.winner === 'a' ? db.sideA : db.sideB).name)}</b></div>` : '');
  } else if (s.game === 'yama') {
    const ym = s.yama;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${ym?.phase || 'idle'}</b></div>
      <div class="kv"><span>စီရင်ခံနေသူ</span><b>${ym?.current ? escapeHtml(ym.current.nickname) : '—'}</b></div>
      <div class="kv"><span>☁️ နတ်ပြည်</span><b>${ym?.heavenScore ?? 0} ယောက်</b></div>
      <div class="kv"><span>🔥 ငရဲ</span><b>${ym?.hellScore ?? 0} ယောက်</b></div>
      <div class="kv"><span>တန်းစီနေသူ</span><b>${ym?.queue?.length ?? 0} ယောက်</b></div>
      <div class="kv"><span>မဲ (နတ်ပြည် : ငရဲ)</span><b>${ym?.votes?.heaven ?? 0} : ${ym?.votes?.hell ?? 0}</b></div>
      <div class="kv"><span>လာဘ်ထိုးသူ</span><b>${ym?.bribes ?? 0} ယောက်</b></div>` +
      (ym?.verdict ? `<div class="kv"><span>${ym.verdict === 'heaven' ? '☁️' : '🔥'} စီရင်ချက်</span><b>${ym.verdict === 'heaven' ? 'နတ်ပြည်' : 'ငရဲ'}${ym.bribeWorked === true ? ' (လာဘ်အောင်တယ်!)' : ym.bribeWorked === false ? ' (လာဘ်မအောင်ဘူး)' : ''}</b></div>` : '') +
      (ym?.queue?.length ? '<table><tr><th>တန်းစီနေသူ</th></tr>' + ym.queue.slice(0, 8).map((q) => `<tr><td>${escapeHtml(q.nickname)}</td></tr>`).join('') + '</table>' : '');
  } else if (s.game === 'uno') {
    const u = s.uno;
    html = !u ? '<p class="mut">UNO အခန်း မဖွင့်ရသေးပါ</p>'
      : `<div class="kv"><span>အခန်း</span><b>${escapeHtml(u.code)} • ${u.phase === 'lobby' ? 'စောင့်နေတယ်' : u.phase === 'playing' ? 'ပွဲလည်ပတ်နေတယ်' : 'ပွဲပြီးပြီ'}</b></div>
      <div class="kv"><span>အလှည့်</span><b>${u.phase === 'playing' ? escapeHtml(u.turnName || '—') : '—'}</b></div>
      <div class="kv"><span>အရောင်</span><b>${u.currentColor || '—'}</b></div>` +
      (u.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(u.winner)}</b></div>` : '') +
      (u.players.length
        ? '<table><tr><th>ကစားသမား</th><th>ဖဲ</th><th></th></tr>' +
          u.players.map((p, i) => `<tr><td>${p.isBot ? '🤖 ' : ''}${escapeHtml(p.name)}${i === u.turn && u.phase === 'playing' ? ' 👉' : ''}</td><td>${p.cards}</td><td>${p.uno ? '🙌 UNO!' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ကစားသမား မဝင်ရသေးပါ</p>');
  } else if (s.game === 'squid') {
    const sq = s.squid;
    const alive = (sq?.players || []).filter((p) => !p.out);
    const leader = alive.length ? alive.reduce((a, b) => (b.pos > a.pos ? b : a)) : null;
    const winnerName = sq?.winner ? (sq.players.find((p) => p.uid === sq.winner)?.nickname || sq.winner) : null;
    html = `<div class="kv"><span>Mode</span><b>${sq?.mode === 'glass' ? '🪟 မှန်တံတား' : '🔴🟢 မီးနီ မီးစိမ်း'}</b></div>
      <div class="kv"><span>အခြေအနေ</span><b>${sq?.phase || 'idle'}</b></div>` +
      (sq?.mode === 'redlight' ? `<div class="kv"><span>မီး</span><b>${sq?.light === 'green' ? '🟢 မီးစိမ်း' : '🔴 မီးနီ'}</b></div>` : '') +
      `<div class="kv"><span>ကစားသမား</span><b>${alive.length} ယောက် ကျန် • ထွက်သူ ${(sq?.players?.length || 0) - alive.length} ယောက်</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>`
        : (leader ? `<div class="kv"><span>ဦးဆောင်သူ</span><b>${escapeHtml(leader.nickname)} (${leader.pos} ${sq?.mode === 'glass' ? 'ချပ်' : 'လှမ်း'})</b></div>` : '')) +
      ((sq?.players?.length)
        ? '<table><tr><th>ကစားသမား</th><th>ရောက်ရှိ</th><th></th></tr>' +
          sq.players.slice(0, 12).map((p) => `<tr><td>${escapeHtml(p.nickname)}</td><td>${p.pos}</td><td>${p.out ? '❌ ထွက်' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ကစားသမား မဝင်ရသေးပါ — "join" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'chairs') {
    const ch = s.chairs;
    const alive = (ch?.players || []).filter((p) => !p.out);
    const leader = alive.length ? alive.reduce((a, b) => (b.sat > a.sat ? b : a)) : null;
    const winnerName = ch?.winner ? (ch.players.find((p) => p.uid === ch.winner)?.nickname || ch.winner) : null;
    const phaseMy = ch?.phase === 'music' ? '🎵 သီချင်းဖွင့်နေတယ်' : ch?.phase === 'sit' ? '🪑 ထိုင်ခုံ လုနေတယ်' : ch?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်';
    html = `<div class="kv"><span>အခြေအနေ</span><b>${phaseMy} • အချီ ${ch?.round ?? 0}</b></div>
      <div class="kv"><span>ထိုင်ခုံ</span><b>${ch?.chairs ?? 0} လုံး</b></div>
      <div class="kv"><span>ကစားသမား</span><b>${alive.length} ယောက် ကျန် • ထွက်သူ ${(ch?.players?.length || 0) - alive.length} ယောက်</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>`
        : (leader && leader.sat > 0 ? `<div class="kv"><span>ဦးဆောင်သူ</span><b>${escapeHtml(leader.nickname)} (${leader.sat} ခုံ)</b></div>` : '')) +
      ((ch?.players?.length)
        ? '<table><tr><th>ကစားသမား</th><th>ထိုင်ပြီး</th><th></th></tr>' +
          ch.players.slice(0, 12).map((p) => `<tr><td>${escapeHtml(p.nickname)}</td><td>${p.sat ?? 0}</td><td>${p.out ? '❌ ထွက်' : p.seated ? '🪑 ထိုင်ပြီး' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ကစားသမား မဝင်ရသေးပါ — "join" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'slap') {
    const sl = s.slap;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${sl?.phase || 'idle'}</b></div>
      <div class="kv"><span>Champion 👑</span><b>${sl?.champion ? `${escapeHtml(sl.champion.nickname)}${sl.champion.streak ? ` (${sl.champion.streak} ပွဲဆက်)` : ''}` : '—'}</b></div>
      <div class="kv"><span>Challenger</span><b>${sl?.challenger ? escapeHtml(sl.challenger.nickname) : '—'}</b></div>
      <div class="kv"><span>HP (Champion : Challenger)</span><b>${sl?.hp?.champ ?? 100} : ${sl?.hp?.chall ?? 100}</b></div>
      <div class="kv"><span>တန်းစီနေသူ</span><b>${sl?.queue?.length ?? 0} ယောက်</b></div>` +
      (sl?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(sl.winner.nickname)}</b></div>` : '') +
      (sl?.queue?.length ? '<table><tr><th>တန်းစီနေသူ</th></tr>' + sl.queue.slice(0, 8).map((q) => `<tr><td>${escapeHtml(q.nickname)}</td></tr>`).join('') + '</table>' : '');
  } else if (s.game === 'dance') {
    const dn = s.dance;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${dn?.phase === 'party' ? '🕺 ပါတီပွဲ လည်ပတ်နေတယ်' : dn?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ကခုန်နေသူ</span><b>${dn?.dancers?.length ?? 0} ယောက်</b></div>
      <div class="kv"><span>Hype</span><b>${dn?.hype ?? 0}/100${dn?.drop ? ' • 🎉 DROP!' : ''}</b></div>
      <div class="kv"><span>🔦 Spotlight</span><b>${dn?.spotlightUid ? escapeHtml(dn.dancers.find((d) => d.uid === dn.spotlightUid)?.nickname || dn.spotlightUid) : '—'}</b></div>` +
      (dn?.dancers?.length ? '<table><tr><th>ကခုန်သူ</th><th>အရွယ်</th><th></th></tr>' +
        dn.dancers.slice(0, 12).map((d) => `<tr><td>${escapeHtml(d.nickname)}</td><td>${'⭐'.repeat(d.size || 1)}</td><td>${d.spotlight ? '🔦 Spotlight' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ကခုန်သူ မရှိသေးပါ — Comment ရေးရင် ဝင်လာမယ်</p>');
  } else if (s.game === 'marble') {
    const mb = s.marble;
    const sorted = (mb?.racers || []).slice().sort((a, b) => b.pos - a.pos);
    const winnerName = mb?.winner ? (mb.racers.find((r) => r.uid === mb.winner)?.nickname || mb.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${mb?.phase === 'racing' ? '🔴 ပြိုင်နေတယ်' : mb?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)'}</b></div>
      <div class="kv"><span>မာဘယ်</span><b>${mb?.racers?.length ?? 0} လုံး</b></div>
      <div class="kv"><span>ဦးဆောင်သူ</span><b>${sorted.length ? `${escapeHtml(sorted[0].nickname)} (${Math.floor(sorted[0].pos)}%)` : '—'}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (sorted.length ? '<table><tr><th>#</th><th>မာဘယ်</th><th>%</th></tr>' +
        sorted.slice(0, 12).map((r, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(r.nickname)}</td><td>${Math.floor(r.pos)}%${r.boost > 0 ? ' 🚀' : ''}</td></tr>`).join('') + '</table>'
        : '<p class="mut">မာဘယ် မဝင်ရသေးပါ — "join" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'evo') {
    const ev = s.evo;
    const ranked = (ev?.monsters || []).slice().sort((a, b) => (b.stage - a.stage) || (b.xp - a.xp));
    const winnerName = ev?.winner ? (ev.monsters.find((m) => m.uid === ev.winner)?.nickname || ev.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${ev?.phase === 'arena' ? '👾 ကွင်း လည်ပတ်နေတယ်' : ev?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>မွန်းစတား</span><b>${ev?.monsters?.length ?? 0} ကောင်</b></div>
      <div class="kv"><span>ဦးဆောင်သူ</span><b>${ranked.length ? `${escapeHtml(ranked[0].nickname)} (${EVO_STAGE_NAMES[ranked[0].stage]} • ${ranked[0].xp} XP)` : '—'}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (ranked.length ? '<table><tr><th>#</th><th>မွန်းစတား</th><th>အဆင့်</th><th>XP</th></tr>' +
        ranked.slice(0, 12).map((m, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(m.nickname)}</td><td>${EVO_STAGE_NAMES[m.stage]}</td><td>${m.xp}</td></tr>`).join('') + '</table>'
        : '<p class="mut">မွန်းစတား မရှိသေးပါ — Comment ရေးရင် ရမယ်</p>');
  } else if (s.game === 'stick') {
    const st = s.stick;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${st?.phase || 'idle'}</b></div>
      <div class="kv"><span>Champion 👑</span><b>${st?.champion ? `${escapeHtml(st.champion.nickname)}${st.champion.streak ? ` (${st.champion.streak} ပွဲဆက်)` : ''}` : '—'}</b></div>
      <div class="kv"><span>Challenger</span><b>${st?.challenger ? escapeHtml(st.challenger.nickname) : '—'}</b></div>
      <div class="kv"><span>HP (Champion : Challenger)</span><b>${st?.champion?.hp ?? 100} : ${st?.challenger?.hp ?? 100}</b></div>
      <div class="kv"><span>လက်နက်</span><b>${STICK_CLASS_NAMES[st?.champion?.cls || 0]} : ${STICK_CLASS_NAMES[st?.challenger?.cls || 0]}</b></div>
      <div class="kv"><span>တန်းစီနေသူ</span><b>${st?.queue?.length ?? 0} ယောက်</b></div>` +
      (st?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(st.winner.nickname)}</b></div>` : '') +
      (st?.queue?.length ? '<table><tr><th>တန်းစီနေသူ</th></tr>' + st.queue.slice(0, 8).map((q) => `<tr><td>${escapeHtml(q.nickname)}</td></tr>`).join('') + '</table>' : '');
  } else if (s.game === 'battle') {
    const bt = s.battle;
    const aAlive = (bt?.teamA || []).filter((f) => !f.dead).length;
    const bAlive = (bt?.teamB || []).filter((f) => !f.dead).length;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${bt?.phase === 'brawl' ? '💥 တိုက်ပွဲ ဖြစ်နေတယ်' : bt?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>🔴 အသင်း A</span><b>${bt?.teamA?.length ?? 0} ယောက် (${aAlive} ကျန်)</b></div>
      <div class="kv"><span>🔵 အသင်း B</span><b>${bt?.teamB?.length ?? 0} ယောက် (${bAlive} ကျန်)</b></div>
      <div class="kv"><span>သတ်ပြီးသား (A : B)</span><b>${bt?.kills?.a ?? 0} : ${bt?.kills?.b ?? 0}</b></div>` +
      (bt?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>အသင်း ${bt.winner === 'a' ? 'A 🔴' : 'B 🔵'}</b></div>` : '') +
      (((bt?.teamA?.length || 0) + (bt?.teamB?.length || 0)) ? '<table><tr><th>တိုက်ခိုက်သူ</th><th>အသင်း</th><th>HP</th></tr>' +
        [...(bt.teamA || []).map((f) => ({ ...f, side: 'A 🔴' })), ...(bt.teamB || []).map((f) => ({ ...f, side: 'B 🔵' }))]
          .slice(0, 12).map((f) => `<tr><td>${escapeHtml(f.nickname)}</td><td>${f.side}</td><td>${f.dead ? '❌ လဲ' : f.hp}</td></tr>`).join('') + '</table>'
        : '<p class="mut">တိုက်ခိုက်သူ မရှိသေးပါ — "1" / "2" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'horse') {
    const hs = s.horse;
    const sorted = (hs?.lanes || []).slice().sort((a, b) => b.pos - a.pos);
    const winnerName = hs?.winner !== null && hs?.winner !== undefined ? `${hs.lanes[hs.winner]?.flag || ''} ${hs.lanes[hs.winner]?.name || ''}` : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${hs?.phase === 'countdown' ? '🏇 မြင်း ရွေးနေတယ်' : hs?.phase === 'racing' ? '🏇 ပြိုင်နေတယ်' : hs?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      '<table><tr><th>#</th><th>မြင်း</th><th>%</th><th>အားပေးသူ</th></tr>' +
      sorted.map((l, i) => `<tr><td>${i + 1}</td><td>${l.flag} ${escapeHtml(l.name)}</td><td>${Math.floor(l.pos)}%</td><td>${l.backers || 0}</td></tr>`).join('') + '</table>';
  } else if (s.game === 'tower') {
    const tw = s.tower;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${tw?.phase === 'fighting' ? '🗼 တိုက်ပွဲ ဖြစ်နေတယ်' : tw?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>${escapeHtml(tw?.names?.a || 'A')}</span><b>${Math.round(tw?.pos ?? 50)}</b></div>
      <div class="kv"><span>${escapeHtml(tw?.names?.b || 'B')}</span><b>${100 - Math.round(tw?.pos ?? 50)}</b></div>` +
      (tw?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(tw.names?.[tw.winner] || '')}</b></div>` : '');
  } else if (s.game === 'football') {
    const fb = s.football;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${fb?.phase === 'playing' ? '⚽ ကစားနေတယ်' : fb?.phase === 'goal' ? '⚽ ဂိုးးး!' : fb?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ဂိုးများ (A : B)</span><b>${fb?.goals?.a ?? 0} : ${fb?.goals?.b ?? 0}</b></div>
      <div class="kv"><span>ဘောလုံး</span><b>${Math.round(fb?.pos ?? 50)}% (အပေါ် = A ဂိုး)</b></div>` +
      (fb?.winner ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>အသင်း ${fb.winner === 'a' ? 'A' : 'B'}</b></div>` : '');
  } else if (s.game === 'snake') {
    const sn = s.snake;
    const top = Object.values(sn?.fed || {}).sort((a, b) => b.n - a.n)[0];
    const winnerName = sn?.winner ? (sn.fed?.[sn.winner]?.nickname || sn.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${sn?.phase === 'playing' ? '🐍 လှုပ်ရှားနေတယ်' : sn?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ပန်းသီး စားပြီးသား</span><b>${sn?.score ?? 0} လုံး</b></div>
      <div class="kv"><span>မြွေ အရှည်</span><b>${(sn?.body || []).length} ကွက်</b></div>
      <div class="kv"><span>ပန်းသီး အများဆုံး ကျွေးသူ</span><b>${top ? `${escapeHtml(top.nickname)} (${top.n})` : '—'}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '');
  } else if (s.game === 'math') {
    const mt = s.math;
    const ranked = Object.entries(mt?.scores || {}).sort((a, b) => b[1].points - a[1].points);
    const winnerName = mt?.winner ? (mt.scores?.[mt.winner]?.nickname || mt.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${mt?.phase === 'answering' ? '🧮 ဖြေနေတယ်' : mt?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>မေးခွန်း</span><b>${mt?.q ? `${(mt.qIndex ?? 0) + 1}/10 — ${mt.q.a} ${mt.q.op} ${mt.q.b} = ?` : '—'}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (ranked.length ? '<table><tr><th>#</th><th>ဖြေသူ</th><th>အမှန်</th></tr>' +
        ranked.slice(0, 12).map(([uid, x], i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.points}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ဖြေသူ မရှိသေးပါ — A / B / C / D လို့ chat ရေးပါ</p>');
  } else if (s.game === 'stairs') {
    const st = s.stairs;
    const ranked = Object.entries(st?.ups || {}).sort((a, b) => b[1].ups - a[1].ups);
    const winnerName = st?.winner ? (st.ups?.[st.winner]?.nickname || st.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${st?.phase === 'climbing' ? '🪜 တက်နေတယ်' : st?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>အမြင့်</span><b>${st?.height ?? 0}/1000 လှေကား</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (ranked.length ? '<table><tr><th>#</th><th>တက်ကူသူ</th><th>တက်ခဲ့တာ</th></tr>' +
        ranked.slice(0, 12).map(([uid, x], i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.ups}</td></tr>`).join('') + '</table>'
        : '<p class="mut">တက်ကူသူ မရှိသေးပါ — "up" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'tightrope') {
    const tr = s.tightrope;
    const ranked = Object.entries(tr?.steadied || {}).sort((a, b) => b[1].n - a[1].n);
    const winnerName = tr?.winner ? (tr.steadied?.[tr.winner]?.nickname || tr.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${tr?.phase === 'walking' ? '🪢 လျှောက်နေတယ်' : tr?.phase === 'finished' ? (tr.crossed ? '🏁 ဖြတ်နိုင်ပြီ' : '🏁 ပြုတ်ကျသွားပြီ') : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ဖြတ်ပြီးသား</span><b>${tr?.progress ?? 0}%</b></div>
      <div class="kv"><span>ဟန်ချက်</span><b>${tr?.balance ?? 0}</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (ranked.length ? '<table><tr><th>#</th><th>ထိန်းကူသူ</th><th>အကြိမ်</th></tr>' +
        ranked.slice(0, 12).map(([uid, x], i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.n}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ထိန်းကူသူ မရှိသေးပါ — "ဘယ်" / "ညာ" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'tank') {
    const tk = s.tank;
    const alive = (tk?.tanks || []).filter((t) => t.hp > 0);
    const winnerName = tk?.winner ? (tk.tanks.find((t) => t.uid === tk.winner)?.nickname || tk.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${tk?.phase === 'fighting' ? '🛡️ တိုက်ပွဲ ဖြစ်နေတယ်' : tk?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)'}</b></div>
      <div class="kv"><span>တင့်ကားများ</span><b>${tk?.tanks?.length ?? 0} စီး (${alive.length} ကျန်)</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (tk?.tanks?.length ? '<table><tr><th>#</th><th>တင့်ကား</th><th>💀</th><th>HP</th></tr>' +
        tk.tanks.slice().sort((a, b) => (b.kills - a.kills) || (b.hp - a.hp)).slice(0, 12).map((t, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(t.nickname)}</td><td>${t.kills}</td><td>${t.hp <= 0 ? '❌ လဲ' : t.hp}</td></tr>`).join('') + '</table>'
        : '<p class="mut">တင့်ကား မရှိသေးပါ — "join" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'boss') {
    const bs = s.boss;
    const mvpName = bs?.mvp ? ((bs.top5 || []).find((e) => e.uid === bs.mvp)?.nickname || bs.mvp) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${bs?.phase === 'fighting' ? '⚔️ တိုက်ပွဲ ဖြစ်နေတယ်' : bs?.phase === 'celebrating' ? '💥 ဘီလူး ကျသွားပြီ!' : bs?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ဘီလူး</span><b>Lv.${bs?.level ?? 1} — ❤️ ${bs?.hp ?? 0}/${bs?.maxHp ?? 0}</b></div>` +
      (mvpName ? `<div class="kv"><span>👑 MVP</span><b>${escapeHtml(mvpName)}</b></div>` : '') +
      (bs?.top5?.length ? '<table><tr><th>#</th><th>တိုက်သူ</th><th>🔥</th></tr>' +
        bs.top5.slice(0, 12).map((e, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(e.nickname)}</td><td>${e.dmg}</td></tr>`).join('') + '</table>'
        : '<p class="mut">တိုက်သူ မရှိသေးပါ — "တိုက်" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'blob') {
    const bl = s.blob;
    const alive = (bl?.blobs || []).filter((b) => b.hp > 0);
    const winnerName = bl?.winner ? (bl.blobs.find((b) => b.uid === bl.winner)?.nickname || bl.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${bl?.phase === 'brawl' ? '🫧 တိုက်ပွဲ ဖြစ်နေတယ်' : bl?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ် (lobby)'}</b></div>
      <div class="kv"><span>Blob များ</span><b>${bl?.blobs?.length ?? 0} ကောင် (${alive.length} ကျန်)</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (bl?.blobs?.length ? '<table><tr><th>#</th><th>Blob</th><th>HP</th></tr>' +
        bl.blobs.slice().sort((a, b) => b.hp - a.hp).slice(0, 12).map((b, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(b.nickname)}</td><td>${b.hp <= 0 ? '❌ လဲ' : b.hp}</td></tr>`).join('') + '</table>'
        : '<p class="mut">Blob မရှိသေးပါ — "join" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'pimple') {
    const pm = s.pimple;
    const ranked = Object.entries(pm?.pops || {}).sort((a, b) => b[1].pops - a[1].pops);
    const winnerName = pm?.winner ? (pm.pops?.[pm.winner]?.nickname || pm.winner) : null;
    html = `<div class="kv"><span>အခြေအနေ</span><b>${pm?.phase === 'popping' ? '🫧 ဖောက်နေတယ်' : pm?.phase === 'finished' ? '🏁 ပြီးပြီ' : 'စောင့်နေတယ်'}</b></div>
      <div class="kv"><span>ဝက်ခြံ အရေအတွက်</span><b>${(pm?.pimples || []).length} လုံး</b></div>` +
      (winnerName ? `<div class="kv"><span>🏆 အနိုင်ရသူ</span><b>${escapeHtml(winnerName)}</b></div>` : '') +
      (ranked.length ? '<table><tr><th>#</th><th>ဖောက်သူ</th><th>ဖောက်ပြီးသား</th></tr>' +
        ranked.slice(0, 12).map(([uid, x], i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.pops}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ဖောက်သူ မရှိသေးပါ — Gift ပို့ပြီး "pop" လို့ chat ရေးပါ</p>');
  } else if (s.game === 'flight') {
    const fl = s.flight || {};
    const b = fl.boarded || [];
    html = `<div class="kv"><span>ခရီးစဉ်</span><b>${escapeHtml(fl.destMy || 'ဘာလီ')} (${escapeHtml(fl.flightNo || 'SL 921')} · Gate ${escapeHtml(fl.gate || 'A6')})</b></div>
      <div class="kv"><span>တက်ပြီးသား / တန်းစီ</span><b>${b.length}/50 • ${(fl.queue || []).length} ယောက်</b></div>` +
      (b.length ? '<table><tr><th>#</th><th>ခရီးသည်</th><th>Seat</th><th>Zone</th></tr>' +
        b.slice(-10).reverse().map((p, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(p.nickname)}</td><td>${escapeHtml(p.seat)}</td><td>${escapeHtml(p.zone)}</td></tr>`).join('') + '</table>'
        : '<p class="mut">ခရီးသည် မရှိသေးပါ — "me" လို့ chat ရေးပါ</p>');
  } else {
    html = `<div class="kv"><span>ဒီအချီ ကန်ပြီးသူ</span><b>${Object.keys(s.penalty.shooters || {}).length} ယောက်</b></div>` +
      (s.penalty.scores?.length ? '<table><tr><th>#</th><th>နာမည်</th><th>ဂိုး</th></tr>' +
        s.penalty.scores.map((x, i) => `<tr><td>${i + 1}</td><td>${escapeHtml(x.nickname)}</td><td>${x.points}</td></tr>`).join('') + '</table>' : '<p class="mut">ဂိုးသွင်းသူ မရှိသေးပါ</p>');
  }
  $('scoreBox').innerHTML = html;

  // Top engagers — who does what (comment / like / share / gift), in
  // every scene and game. Appended to the score box on every state sync.
  const engRows = (s.audience?.list || []).map((a) => ({ nickname: a.nickname, eng: a.eng || {} }))
    .map((x) => ({ ...x, total: (x.eng.chat || 0) + (x.eng.like || 0) + (x.eng.share || 0) + (x.eng.gift || 0) }))
    .filter((x) => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 5);
  if (engRows.length) {
    $('scoreBox').innerHTML += '<h3 style="margin:14px 0 6px">🏆 Engagement — ဘယ်သူ ဘာလုပ်လဲ</h3>' +
      '<table><tr><th>နာမည်</th><th>💬</th><th>❤️</th><th>🔁</th><th>🎁</th></tr>' +
      engRows.map((x) => `<tr><td>${escapeHtml(x.nickname)}</td><td>${x.eng.chat || 0}</td><td>${x.eng.like || 0}</td><td>${x.eng.share || 0}</td><td>${x.eng.gift || 0}</td></tr>`).join('') + '</table>';
  }

  // chat feed
  $('feed').innerHTML = s.chatFeed.map((m) => {
    const cls = m.kind === 'gift' ? 'gift' : m.kind === 'like' ? 'like' : m.kind === 'join' ? 'join' : m.kind === 'follow' ? 'follow' : m.kind === 'share' ? 'share' : '';
    return `<div class="${cls}"><b>${escapeHtml(m.nickname)}</b>: ${escapeHtml(m.text)}</div>`;
  }).join('');
});
