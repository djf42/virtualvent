/* Session transport: the only part of the group-session code that knows where data lives.

   Two implementations with the same interface:
     FirebaseTransport — Firebase Realtime Database + anonymous sign-in (real classes, any network)
     LocalTransport    — localStorage + BroadcastChannel (tabs of ONE browser on ONE computer; for testing)

   Interface (paths are "/"-separated, e.g. "sessions/K7Q2/control"):
     await T.init()                 -> { uid }
     T.on(path, cb)                 -> unsubscribe(); cb(value) now and on every change
     await T.get(path)              -> value
     await T.set(path, value) / T.update(path, partial) / T.remove(path)
     await T.push(path, value)      -> new key
     T.onDisconnectUpdate(path, partial)   applied by the server if the connection drops
     T.onConnection(cb)             cb(true|false) when the connection state changes
     T.timestamp()                  a value that becomes the server time when written
     T.kind                         "firebase" | "local"

   SessionTransport.create(): Firebase when js/session/firebase-config.js has a config and the URL does not
   say ?transport=local; local otherwise. */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ Firebase */
  class FirebaseTransport {
    constructor(config, sdk) { this.config = config; this.sdk = sdk; this.kind = "firebase"; }
    async init() {
      const base = "https://www.gstatic.com/firebasejs/" + this.sdk + "/";
      const [appM, authM, dbM] = await Promise.all([
        import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-database.js")
      ]);
      this.m = dbM;
      const app = appM.initializeApp(this.config);
      const auth = authM.getAuth(app);
      const emu = window.VENT_FIREBASE_EMULATOR;               // testing only: {host, authPort, dbPort}
      if (emu) authM.connectAuthEmulator(auth, "http://" + emu.host + ":" + emu.authPort, { disableWarnings: true });
      const cred = await authM.signInAnonymously(auth);      // anonymous: no accounts, nothing identifying
      this.uid = cred.user.uid;
      this.db = dbM.getDatabase(app);
      if (emu) dbM.connectDatabaseEmulator(this.db, emu.host, emu.dbPort);
      return { uid: this.uid };
    }
    _ref(path) { return this.m.ref(this.db, path); }
    on(path, cb) { return this.m.onValue(this._ref(path), snap => cb(snap.val()), err => console.warn("read refused:", path, err && err.message)); }
    async get(path) { return (await this.m.get(this._ref(path))).val(); }
    set(path, v) { return this.m.set(this._ref(path), v); }
    update(path, v) { return this.m.update(this._ref(path), v); }
    remove(path) { return this.m.remove(this._ref(path)); }
    async push(path, v) { const r = this.m.push(this._ref(path)); await this.m.set(r, v); return r.key; }
    onDisconnectUpdate(path, v) { return this.m.onDisconnect(this._ref(path)).update(v); }
    onConnection(cb) { return this.on(".info/connected", v => cb(!!v)); }
    timestamp() { return this.m.serverTimestamp(); }
  }

  /* ------------------------------------------------------------------ local (testing) */
  const KEY = "ventSessionLocalDB", TS = { ".sv": "timestamp" };
  class LocalTransport {
    constructor() {
      this.kind = "local"; this.subs = new Set(); this.disc = [];
      try { this.bc = new BroadcastChannel("vent-session-local"); this.bc.onmessage = () => this._notify(); } catch (e) { this.bc = null; }
      window.addEventListener("storage", e => { if (e.key === KEY) this._notify(); });
      window.addEventListener("pagehide", () => this.disc.forEach(([p, v]) => this._write(p, v, true)));
    }
    async init() {
      let id = null;
      try { id = sessionStorage.getItem("ventLocalUid"); } catch (e) {}
      if (!id) { id = "local-" + Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem("ventLocalUid", id); } catch (e) {} }
      this.uid = id; return { uid: id };
    }
    _db() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } }
    _save(db) { localStorage.setItem(KEY, JSON.stringify(db)); if (this.bc) this.bc.postMessage(1); this._notify(); }
    _parts(path) { return path.split("/").filter(Boolean); }
    _at(db, path) { return this._parts(path).reduce((o, k) => (o == null ? undefined : o[k]), db); }
    _resolve(v) {                                      // turn timestamp placeholders into numbers
      if (v && typeof v === "object") {
        if (v[".sv"] === "timestamp") return Date.now();
        const o = Array.isArray(v) ? [] : {}; Object.keys(v).forEach(k => { o[k] = this._resolve(v[k]); }); return o;
      }
      return v;
    }
    _write(path, v, merge) {
      const db = this._db(), parts = this._parts(path); let o = db;
      for (let i = 0; i < parts.length - 1; i++) { if (o[parts[i]] == null || typeof o[parts[i]] !== "object") o[parts[i]] = {}; o = o[parts[i]]; }
      const last = parts[parts.length - 1], val = this._resolve(v);
      if (val == null) delete o[last];
      else if (merge && o[last] && typeof o[last] === "object") Object.keys(val).forEach(k => {
        if (k.includes("/")) {                         // multi-path update, as in Firebase
          const sub = k.split("/"); let q = o[last];
          for (let i = 0; i < sub.length - 1; i++) { if (q[sub[i]] == null) q[sub[i]] = {}; q = q[sub[i]]; }
          q[sub[sub.length - 1]] = val[k];
        } else if (val[k] == null) delete o[last][k]; else o[last][k] = val[k];
      });
      else o[last] = val;
      this._save(db);
    }
    _notify() {
      const db = this._db();
      this.subs.forEach(s => { const v = this._at(db, s.path); const j = JSON.stringify(v === undefined ? null : v); if (j !== s.last) { s.last = j; s.cb(v === undefined ? null : JSON.parse(j)); } });
    }
    on(path, cb) {
      if (path === ".info/connected") { cb(true); return () => {}; }
      const s = { path, cb, last: undefined }; this.subs.add(s);
      setTimeout(() => this._notify(), 0);
      return () => this.subs.delete(s);
    }
    async get(path) { const v = this._at(this._db(), path); return v === undefined ? null : v; }
    async set(path, v) { this._write(path, v, false); }
    async update(path, v) { this._write(path, v, true); }
    async remove(path) { this._write(path, null, false); }
    async push(path, v) { const k = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); this._write(path + "/" + k, v, false); return k; }
    onDisconnectUpdate(path, v) { this.disc.push([path, v]); }
    onConnection(cb) { cb(true); return () => {}; }
    timestamp() { return TS; }
  }

  function create() {
    const qs = new URLSearchParams(location.search);
    const cfg = window.VENT_FIREBASE_CONFIG;
    if (qs.get("transport") === "local" || !cfg) return new LocalTransport();
    return new FirebaseTransport(cfg, window.VENT_FIREBASE_SDK || "13.4.0");
  }

  /* ---- helpers shared by the learner and instructor pages ---- */
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";          // no 0/O, 1/I/L
  const newCode = (n) => Array.from({ length: n || 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
  const newId = () => Math.random().toString(36).slice(2, 10);
  /** The outputs a team reports (rounded, so the database stays small). */
  const OUT_KEYS = ["exhaledVt", "deliveredVt", "PIP", "Pplat", "Pmean", "autoPEEP", "drivingP", "MV", "etco2", "spo2", "hr", "sbp", "dbp", "map",
                    "rateTotal", "assistFrac", "ineffective", "doubleTrig", "cycleDelay", "inspPawMin"];
  function packOut(out) {
    const o = {};
    OUT_KEYS.forEach(k => { const v = out[k]; if (typeof v === "number" && isFinite(v)) o[k] = Math.round(v * 100) / 100; });
    if (typeof out.IE === "string") o.IE = out.IE;
    return o;
  }

  /** How a team's goal result is shown: ✓ / ✕ once its numbers have settled, "…" while they are still settling. */
  const goalClass = r => !r ? "" : r.stable === false ? "pend" : r.pass ? "ok" : "bad";
  const goalText = r => !r || r.value == null ? "–" : (r.stable === false ? "… " : r.pass ? "✓ " : "✕ ") + Math.round(r.value * 10) / 10;

  window.SessionTransport = { create, FirebaseTransport, LocalTransport, newCode, newId, packOut, OUT_KEYS, goalClass, goalText };
})();
