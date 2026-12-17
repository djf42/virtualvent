/* Inline index.html + its local CSS/JS into one file:  node tools/bundle.js
   Output: dist/ventilation-trainer-standalone.html  (works offline, easy to embed/share) */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const read = p => fs.readFileSync(path.join(root, p), "utf8");

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, p) => "<style>\n" + read(p) + "\n</style>");
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, p) => "<script>\n" + read(p).replace(/<\/script>/gi, "<\\/script>") + "\n</script>");

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
const out = path.join(root, "dist", "ventilation-trainer-standalone.html");
fs.writeFileSync(out, html);
console.log("wrote " + out + " (" + Math.round(html.length / 1024) + " KB)");
