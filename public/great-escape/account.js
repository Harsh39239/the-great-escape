'use strict';
// Simple accounts: sign in to keep your progress on the game server (works across browsers/devices),
// or play as a guest (progress stays in this browser). Passwords never touch localStorage.
const GUEST_KEY = 'great-escape-v1';
const Account = {
  user: null,
  key() { return this.user ? 'great-escape-u:' + this.user.toLowerCase() : GUEST_KEY; },

  async init() {
    try {
      const j = await (await fetch('/api/auth/me')).json();
      if (j.user) {
        const p = await (await fetch('/api/progress')).json();
        this.adopt(j.user, p.progress);
        return;
      }
    } catch (e) { /* server unreachable: play as guest */ }
    this.render();
    if (!localStorage.getItem('ge-guest')) this.showLogin();
  },

  showLogin(msg) {
    $('loginErr').textContent = msg || '';
    $('loginUser').value = ''; $('loginPass').value = '';
    show('login');
    setTimeout(() => $('loginUser').focus(), 50);
  },

  async submit(kind) {
    const username = $('loginUser').value.trim(), password = $('loginPass').value;
    $('loginErr').textContent = '';
    if (!username || !password) { $('loginErr').textContent = 'Enter a username and password.'; return; }
    $('btnLogin').disabled = $('btnRegister').disabled = true;
    try {
      // a new account starts from this browser's guest progress, so nothing is lost
      const body = { username, password, ...(kind === 'register' ? { progress: prog } : {}) };
      const r = await fetch('/api/auth/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) { $('loginErr').textContent = j.error ? j.error.message : 'Something went wrong.'; return; }
      $('loginPass').value = '';
      hide('login');
      this.adopt(j.user, j.progress);
      toast(kind === 'register' ? `Welcome, ${j.user}! Your progress is saved to your account.` : `Welcome back, ${j.user}.`, 'good');
    } catch (e) {
      $('loginErr').textContent = 'Can\'t reach the game server.';
    } finally { $('btnLogin').disabled = $('btnRegister').disabled = false; }
  },

  adopt(user, progress) {
    this.user = user;
    if (progress) {
      prog = Object.assign({ unlocked: 1, stars: [], times: [], sfx: true, music: true, hints: true, voice: true, talkVoice: true }, progress);
      prog.tele = fixTelemetry(Object.assign(newTelemetry(), prog.tele || {}));
    } else this.pushNow();
    Audio.setSfx(prog.sfx); Audio.setMusic(prog.music);
    AI.invalidate(); AI.plans = {}; AI.lastPlan = null;
    try { localStorage.setItem(this.key(), JSON.stringify(prog)); } catch (e) { /* ignore */ }
    syncSoundButtons(); this.render();
  },

  async logout() {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
    localStorage.removeItem('ge-guest');
    location.reload();   // reloads the guest save for this browser
  },
  guest() { localStorage.setItem('ge-guest', '1'); hide('login'); this.render(); },

  // saves go to the server shortly after they happen (one request at a time)
  syncT: null,
  sync() { if (!this.user) return; clearTimeout(this.syncT); this.syncT = setTimeout(() => this.pushNow(), 1500); },
  async pushNow() {
    if (!this.user) return;
    try {
      const r = await fetch('/api/progress', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ progress: prog }) });
      if (r.status === 401) { this.user = null; this.render(); toast('Signed out. Sign in again to keep saving to your account.', 'bad'); }
    } catch (e) { /* offline: the local copy is kept and the next save retries */ }
  },

  render() {
    const el = $('account');
    el.innerHTML = this.user
      ? `<span>👤 <b>${esc(this.user)}</b> · saved to your account</span><button id="btnLogout">LOG OUT</button>`
      : `<span>👤 Guest · saved in this browser</span><button id="btnSignIn">SIGN IN</button>`;
    const b = $('btnLogout') || $('btnSignIn');
    b.onclick = () => (this.user ? this.logout() : this.showLogin());
  },
};
