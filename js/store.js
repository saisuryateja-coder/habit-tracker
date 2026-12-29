// Every change is written to this browser first, then to data.json in a private GitHub repo.
import { merge, canon, isState, emptyState, localToday } from './core.js';

const K = { state: 'sixmonths.state', cfg: 'sixmonths.cfg', dirty: 'sixmonths.dirty' };
const API = 'https://api.github.com';
const FILE = 'data.json';

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

const enc = (text) => {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
};
const dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class SyncError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}

export const store = {
  cfg: read(K.cfg),
  state: null,
  status: 'idle', // idle | saving | saved | offline | error
  error: null,
  listeners: new Set(),
  _timer: 0, _busy: null, _again: false, _lastPull: 0, _retry: 0,

  init() {
    const s = read(K.state);
    if (isState(s)) this.state = s;
    addEventListener('storage', (e) => {
      if (e.key === K.state && e.newValue) {
        const s2 = read(K.state);
        if (isState(s2)) { this.state = this.state ? merge(this.state, s2) : s2; this.emit(true); }
      }
      if (e.key === K.cfg) location.reload();
    });
    addEventListener('online', () => this.sync());
    addEventListener('offline', () => this.set('offline'));
    document.addEventListener('visibilitychange', () => {
      if (!this.connected) return;
      if (document.hidden) { if (read(K.dirty)) this.sync(); }
      else if (Date.now() - this._lastPull > 20000) this.sync();
    });
  },

  _trying: false,
  get connected() { return !!this.cfg?.token && !this._trying; },
  on(fn) { this.listeners.add(fn); },
  emit(data = false) { for (const f of this.listeners) f(data); },
  set(status, error = null) { this.status = status; this.error = error; this.emit(); },

  /** Call after changing this.state. */
  commit(wait = 2500) {
    const ok = write(K.state, this.state);
    write(K.dirty, 1);
    this.set(ok ? 'saving' : 'error', ok ? null : new SyncError('storage', 'This browser is blocking storage. Changes are only being saved to GitHub.'));
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.sync(), wait);
  },

  async api(path, opts = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        ...opts, cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${this.cfg.token}`, ...opts.headers },
      });
    } catch { throw new SyncError('offline', 'No connection. Your ticks are safe on this device and will upload later.'); }
    if (res.status === 401) throw new SyncError('auth', 'GitHub no longer accepts your access key. It may have expired. Make a new one and reconnect.');
    return res;
  },
  get repoPath() { return `/repos/${encodeURIComponent(this.cfg.owner)}/${encodeURIComponent(this.cfg.repo)}`; },

  async pull() {
    const res = await this.api(`${this.repoPath}/contents/${FILE}`);
    if (res.status === 404) {
      const repo = await this.api(this.repoPath);
      if (repo.status === 404) throw new SyncError('repo', `This key can't open ${this.cfg.owner}/${this.cfg.repo}. Edit the key on GitHub and select that repository.`);
      if (!repo.ok) throw new SyncError('api', `GitHub answered with an error (${repo.status}). Trying again shortly.`);
      return { sha: null, state: null };
    }
    if (!res.ok) throw new SyncError('api', `GitHub answered with an error (${res.status}). Trying again shortly.`);
    const j = await res.json();
    let state;
    try { state = JSON.parse(dec(j.content)); } catch { state = null; }
    // Never write over a file we could not read.
    if (!isState(state)) throw new SyncError('data', `${FILE} in ${this.cfg.repo} can't be read. Restore an earlier version from its history on GitHub.`);
    return { sha: j.sha, state };
  },

  async push(sha) {
    const body = { message: `Progress, ${localToday()}`, content: enc(JSON.stringify(this.state)) };
    if (sha) body.sha = sha;
    const res = await this.api(`${this.repoPath}/contents/${FILE}`, { method: 'PUT', body: JSON.stringify(body) });
    if (res.status === 409 || res.status === 422) return false; // someone else saved first
    if (res.status === 403 || res.status === 404) throw new SyncError('write', 'This key can read your data but can\'t save. On GitHub, set its Contents permission to "Read and write".');
    if (!res.ok) throw new SyncError('api', `GitHub answered with an error (${res.status}). Trying again shortly.`);
    return true;
  },

  sync(force = false) {
    if (!this.cfg?.token) return Promise.resolve();
    if (this._busy) { this._again = true; return this._busy; }
    clearTimeout(this._timer);
    this._busy = this._run(force).finally(() => {
      this._busy = null;
      if (this._again) { this._again = false; this.sync(); }
    });
    return this._busy;
  },

  async _run(force) {
    this.set('saving');
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const remote = await this.pull();
        this._lastPull = Date.now();
        const before = this.state && canon(this.state);
        if (remote.state) this.state = this.state ? merge(this.state, remote.state) : remote.state;
        this.state ||= emptyState(localToday());
        const snapshot = canon(this.state);
        write(K.state, this.state);
        if (snapshot !== before) this.emit(true);
        if (!force && remote.state && snapshot === canon(remote.state)) { write(K.dirty, null); break; }
        if (await this.push(remote.sha)) {
          if (canon(this.state) === snapshot) write(K.dirty, null); else this._again = true;
          break;
        }
        if (attempt === 4) throw new SyncError('api', 'Another device is saving at the same time. Trying again shortly.');
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      }
      this._retry = 0;
      this.set('saved');
    } catch (e) {
      const err = e instanceof SyncError ? e : new SyncError('api', 'Something went wrong while saving. Trying again shortly.');
      this.set(err.kind === 'offline' ? 'offline' : 'error', err);
      if (err.kind === 'offline' || err.kind === 'api') {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.sync(), Math.min(300000, 5000 * 2 ** this._retry++));
      }
      if (force) throw err;
    }
  },

  /** Try a key. It is kept only if it can both read and save. */
  async connect(cfg) {
    const old = this.cfg, state = this.state;
    if (this._busy) await this._busy.catch(() => {});
    this.cfg = cfg;
    this._trying = true;
    try {
      await this.sync(true);
      write(K.cfg, cfg);
    } catch (e) {
      this.cfg = old; this.state = state; write(K.state, state);
      throw e;
    } finally { this._trying = false; }
  },
  disconnect() {
    clearTimeout(this._timer);
    write(K.cfg, null); write(K.state, null); write(K.dirty, null);
    location.reload();
  },
  get unsaved() { return !!read(K.dirty); },
};
