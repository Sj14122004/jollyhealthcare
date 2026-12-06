// Generates js/config.js from .env (only public keys go to the browser)
// Run: node scripts/build-config.js
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const env = {};
for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2];
}

const REQUIRED = ["SUPABASE_URL", "SUPABASE_KEY", "TURNSTILE_SITE_KEY"];
const PUBLIC = [...REQUIRED, "COMMERCE_API"];          // COMMERCE_API may stay empty until the Worker is deployed
for (const k of REQUIRED) if (!env[k]) throw new Error(`Missing ${k} in .env`);

const out = "// AUTO-GENERATED from .env by scripts/build-config.js. Do not edit by hand.\n" +
  PUBLIC.map(k => `const ${k} = ${JSON.stringify(env[k] || "")};`).join("\n") + "\n";
const targets = [path.join(root, "js", "config.js"), path.join(root, "..", "storefront", "js", "config.js")];
for (const t of targets) {
  if (!fs.existsSync(path.dirname(t))) continue;
  fs.writeFileSync(t, out);
  console.log(path.relative(path.join(root, ".."), t) + " updated");
}
