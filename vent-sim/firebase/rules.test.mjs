// Security-rules test. Run from the vent-sim folder:
//   npm install firebase firebase-tools@13
//   npx firebase emulators:exec --only database,auth --project demo-vent "node firebase/rules.test.mjs"
import { initializeApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInAnonymously } from "firebase/auth";
import { getDatabase, connectDatabaseEmulator, ref, set, update, get, push, onDisconnect } from "firebase/database";
const cfg = { apiKey: "demo-key", projectId: "demo-vent", databaseURL: "http://127.0.0.1:9000?ns=demo-vent-default-rtdb" };
async function user(name) {
  const app = initializeApp(cfg, name), auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const { user } = await signInAnonymously(auth);
  const db = getDatabase(app); connectDatabaseEmulator(db, "127.0.0.1", 9000);
  return { uid: user.uid, db, r: p => ref(db, p) };
}
let pass = 0, fail = 0;
const ok = async (label, fn, expectAllowed) => {
  let allowed = true, err = "";
  try { await fn(); } catch (e) { allowed = false; err = e.code || e.message; }
  const good = allowed === expectAllowed; good ? pass++ : fail++;
  console.log((good ? "  ok   " : "  FAIL ") + label + " -> " + (allowed ? "allowed" : "denied") + (good ? "" : " " + err));
};
const I = await user("instr"), A = await user("teamA"), B = await user("teamB");
const S = "sessions/TST" + Math.floor(Math.random() * 1000);
console.log("Security rules (emulator)");
await ok("team cannot join a session that does not exist", () => set(A.r(S + "/teams/ta"), { uid: A.uid, name: "A" }), false);
await ok("instructor creates meta", () => set(I.r(S + "/meta"), { scenarioId: "group-gdv", title: "x", instructorUid: I.uid, createdAt: 1 }), true);
await ok("instructor creates control", () => set(I.r(S + "/control"), { stage: 0, frozen: false, reveal: false }), true);
await ok("someone else cannot take over meta", () => set(A.r(S + "/meta"), { scenarioId: "group-gdv", instructorUid: A.uid }), false);
await ok("team cannot write control (e.g. release a stage)", () => update(A.r(S + "/control"), { stage: 3 }), false);
await ok("team can read meta and control", async () => { await get(A.r(S + "/meta")); await get(A.r(S + "/control")); }, true);
await ok("team A joins (own node)", () => update(A.r(S + "/teams/ta"), { uid: A.uid, name: "Team 1", stage: 0 }), true);
await ok("team B joins", () => update(B.r(S + "/teams/tb"), { uid: B.uid, name: "Team 2", stage: 0 }), true);
await ok("team A updates its own status", () => update(A.r(S + "/teams/ta"), { uid: A.uid, settings: { Vt: 330 }, out: { PIP: 12 } }), true);
await ok("team A cannot overwrite team B", () => update(A.r(S + "/teams/tb"), { uid: A.uid, name: "hijack" }), false);
await ok("team A cannot write team B's fields while claiming B's uid", () => update(A.r(S + "/teams/tb"), { uid: B.uid, name: "x" }), false);
await ok("team A reads its own node", () => get(A.r(S + "/teams/ta")), true);
await ok("team A cannot read team B's node before reveal", () => get(A.r(S + "/teams/tb")), false);
await ok("team A cannot read all teams before reveal", () => get(A.r(S + "/teams")), false);
await ok("instructor reads all teams", () => get(I.r(S + "/teams")), true);
await ok("team A logs a change in its own log", () => push(A.r(S + "/log/ta"), { at: 1, key: "Vt", from: 450, to: 330, stage: 0 }), true);
await ok("team A cannot log into team B's log", () => push(A.r(S + "/log/tb"), { at: 1, key: "Vt", from: 1, to: 2 }), false);
await ok("team A cannot read the logs before reveal", () => get(A.r(S + "/log")), false);
await ok("instructor reads the logs", () => get(I.r(S + "/log")), true);
await ok("team A sets an onDisconnect update on its own node", () => onDisconnect(A.r(S + "/teams/ta")).update({ online: false }), true);
await ok("team name longer than 24 characters is refused", () => update(A.r(S + "/teams/ta"), { uid: A.uid, name: "x".repeat(30) }), false);
await ok("instructor reveals results", () => update(I.r(S + "/control"), { reveal: true }), true);
await ok("after reveal, team A reads all teams", () => get(A.r(S + "/teams")), true);
await ok("after reveal, team A reads the logs", () => get(A.r(S + "/log")), true);
await ok("after reveal, team A still cannot write team B", () => update(A.r(S + "/teams/tb"), { uid: A.uid }), false);
await ok("instructor can delete the session", () => set(I.r(S), null), true);
await ok("nobody can list all sessions", () => get(A.r("sessions")), false);
console.log("\n" + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
