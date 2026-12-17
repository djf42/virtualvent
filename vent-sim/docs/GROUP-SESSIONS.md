# Group sessions: setup and use

Teams scan a QR code on the instructor's screen. Each team's phone, tablet or laptop runs its own copy of the
simulator. The instructor releases each stage of the case, freezes the teams for the debrief, and shows
everyone's results side by side when it's time to compare.

Firebase only relays small messages: which stage the session is on, and each team's settings and results every
2 seconds. The physiology runs in each browser. Nothing identifying is stored: teams are anonymous and
are known only by the team name they pick.

## Try it first without Firebase (local test mode)

1. Open `instructor.html` in Chrome or Edge on your computer. With no Firebase settings it says
   **Local test mode · this browser only**.
2. Choose **Group case: GDV laparotomy** and click **Start session**.
3. Copy the join address under the QR code and open it in two or three more tabs **of the same browser**.
   Each tab joins as a separate team.

Local mode never leaves the browser, so phones can't join. It's for trying the workflow and testing new
scenarios.

## One-time Firebase setup (about 15 minutes)

1. **Create a project** at <https://console.firebase.google.com>, called for example `vent-trainer`.
   Google Analytics isn't needed.
2. **Add a web app**: Project overview → **</>** (Web) → give it a name → **Register app**. Copy the
   `firebaseConfig` object it shows.
3. **Realtime Database**: Build → Realtime Database → **Create database**. Choose a location near you and start
   in **locked mode**. The rules from step 6 replace the locked default.
4. **Anonymous sign-in**: Build → Authentication → **Get started** → Sign-in method → **Anonymous** → Enable.
5. **Paste the config** into `js/session/firebase-config.js`, replacing `null`, and check that it includes
   `databaseURL`. These values only identify the project and are not secret. The security rules control access.
6. **Security rules and hosting.** Install the Firebase command-line tools once with `npm install -g firebase-tools`,
   then run these commands from the `vent-sim` folder:
   ```
   firebase login
   firebase use --add            (pick your project)
   firebase deploy --only database,hosting
   ```
   This uploads the rules in `firebase/database.rules.json` and publishes the simulator at
   `https://<your-project>.web.app`.
   *Without the command line:* paste the contents of `firebase/database.rules.json` into Realtime Database →
   **Rules** → Publish. Then put the `vent-sim` folder on any web host, such as a university web server,
   GitHub Pages or Netlify.
7. Open `https://<your-project>.web.app/instructor.html`. The badge should now say **Firebase**.

If you host the pages somewhere other than Firebase Hosting, add that domain under Authentication → Settings →
**Authorized domains**.

## Running a class

1. **Before class:** open `instructor.html`, choose the case and click **Start session**. Click the QR code to
   show it full screen on the projector.
2. **Teams join:** each team scans the code, then taps a team button (Team 1–6) or types a name. Each team needs
   one device. On a phone, the page has three tabs: Ventilator, Monitor, and Case & goals.
3. **Working:** each team adjusts its own ventilator. Your **Teams** view shows each team privately:
   - its settings
   - ✓ / ✕ for each target, or "…" while the numbers are still settling
   - key outputs
   - its last change

   Teams can't see each other's data at this point.
4. **Debrief:**
   - **Freeze teams for debrief** pauses every team's simulator and shows your message on their screens.
   - The **Debrief** tab compares all teams' settings, targets and outcomes, and lists what each team changed
     and when.
   - Click a team's name to redraw its ventilator waveforms on your screen.
   - **Show all results to teams** puts the same comparison on the learners' screens. Hide it again before
     you continue.
5. **Next stage:** **Release next stage ▶**. Every team gets the new information and patient changes. Teams keep
   their own settings unless the stage includes a "ventilator as found" (`settings`). **◀ Back** returns all
   teams to the previous stage, with that stage's starting settings.
6. **End session** when you're done.

**If something goes wrong:**
- **A phone refreshes, locks or loses Wi-Fi.** The team's settings are saved on the device, so re-opening the
  same link rejoins the same team where it was. A team that missed a release while offline catches up when it
  reconnects.
- **The instructor's browser closes.** Reopen `instructor.html` in the same browser and choose **Resume**. A
  session can only be controlled from the browser that started it.
- **A team joins late.** It starts at the current stage, with that stage's starting settings.

**Cost:** a class of 6 teams uses a tiny fraction of Firebase's free plan.

**Cleanup:** sessions stay in the database until deleted. You can remove old ones in the Firebase console
(Realtime Database → Data → `sessions`).

## Writing a staged case

A staged case is an ordinary scenario file with a `stages` list. See `js/scenarios/group-gdv.js`.
Fields of a stage:

| field | meaning |
|---|---|
| `name` | short title shown to teams ("Abdominal distension") |
| `until` | `"instructor"`: wait for the instructor (or the **Continue** button when used solo). Can also be `{ "time": s }` or a goal-style condition, which advance automatically |
| `brief` | text shown in the Case panel. Blank lines start new paragraphs, `**bold**` is bold, lines starting with `- ` are bullets |
| `data` | `[{ "label": "PaO₂", "value": "68", "unit": "mmHg" }, …]`: a small table of findings or results |
| `patient` | changes to compliance, resistance, effort, spontRate or neuralTi |
| `monitoring` | changes to the gas-exchange model, e.g. `{ "shunt": 0.5 }` |
| `vitals` | changes to rhythm, HR, BP and so on (see the README) |
| `settings` | "ventilator as found": settings applied when the stage starts. Leave it out to let teams keep theirs |
| `controls` | which controls are adjustable, locked or hidden in this stage |
| `goals` | this stage's targets. They replace the scenario-level goals while the stage is active |
| `hints`, `teach` | this stage's hints and its debrief teaching point |
| `solution` | reference settings that should solve the stage. The test suite checks every stage: not already solved when the team arrives, and solved by `solution` |

Changes build up: stage 3 starts from the patient as stage 2 left it. Run `node tests/run.js` after editing a
case. It reports any stage that is unsolvable or already solved when it begins.

## Files

- `instructor.html`, `js/session/instructor.js`, `css/instructor.css`: the instructor console
- `js/session/learner.js`: the learner side, active only with `?join=CODE`
- `js/session/transport.js`: Firebase and the local test mode, which share one interface
- `js/session/firebase-config.js`: your project settings
- `firebase/database.rules.json`: the security rules. `firebase/rules.test.mjs` tests them on the Firebase
  emulator (27 checks; instructions at the top of the file)
- `firebase.json`: hosting and rules deployment
