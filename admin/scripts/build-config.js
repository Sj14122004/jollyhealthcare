const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const env = {};
for (const line of fs.readFileSync(path.join(root, ".env"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2];
}

const REQUIRED = ["SUPABASE_URL", "SUPABASE_KEY"];
const PUBLIC = [...REQUIRED, "COMMERCE_API"];
for (const k of REQUIRED) if (!env[k]) throw new Error(`Missing ${k} in .env`);

const out = PUBLIC.map((k) => `const ${k} = ${JSON.stringify(env[k] || "")};`).join("\n") + "\n";
const target = path.join(root, "js", "config.js");
fs.writeFileSync(target, out);
console.log(path.relative(path.join(root, ".."), target) + " updated");
