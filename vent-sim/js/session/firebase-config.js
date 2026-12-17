/* Firebase project settings for group sessions.

   Paste the config object from the Firebase console here:
     Project settings → General → Your apps → Web app → "SDK setup and configuration" → Config.
   It must include databaseURL (the Realtime Database URL).

   These values identify the project; they are not secret. Access is controlled by the
   database security rules in firebase/database.rules.json.

   Leave it as null to use local test mode only (sessions between tabs of one browser). */
window.VENT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDTW_F1GKVf46u4UJUq3f8Q9MeztowjSvg",
  authDomain: "virtual-vent-cu.firebaseapp.com",
  databaseURL: "https://virtual-vent-cu-default-rtdb.firebaseio.com",
  projectId: "virtual-vent-cu",
  storageBucket: "virtual-vent-cu.firebasestorage.app",
  messagingSenderId: "783766109606",
  appId: "1:783766109606:web:7597e30fdccd1523b9a367",
  measurementId: "G-DFQ18XR6JT"
};
/* Example:
window.VENT_FIREBASE_CONFIG = {
  apiKey: "AIza...",
  authDomain: "your-project.firebaseapp.com",
  databaseURL: "https://your-project-default-rtdb.firebaseio.com",
  projectId: "your-project",
  appId: "1:1234567890:web:abcdef"
};
*/

/* Firebase JavaScript SDK version loaded from Google's CDN. */
window.VENT_FIREBASE_SDK = "13.4.0";
