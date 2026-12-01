import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const brasfoot = "C:/Users/Pichau/Desktop/2 PC 224 Brasfoot 1/teams";
const outDir = path.join(root, "public/game-assets/brasfoot-kits");
const countryCodes = {
  Argentina: "arg", Bolívia: "bol", Bolivia: "bol", Chile: "chi", Colômbia: "col", Colombia: "col",
  Equador: "ecu", Ecuador: "ecu", Paraguai: "par", Paraguay: "par", Peru: "per", Uruguai: "uru", Uruguay: "uru",
  Venezuela: "ven", Brasil: "bra", Brazil: "bra",
};
const normalize = (s) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const indexDir = (dir) => {
  const map = new Map();
  for (const f of fs.readdirSync(path.join(brasfoot, dir))) {
    if (!f.toLowerCase().endsWith(".png")) continue;
    map.set(f.toLowerCase(), f);
  }
  return map;
};
const kits1 = indexDir("camisas");
const kits2 = indexDir("camisas2");
const kits3 = indexDir("camisas3");
const crests = indexDir("escudos");
const crestMinis = indexDir("escudosMini");

const dbUrl = "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY missing");
const clubs = [];
for (let offset = 0; ; offset += 1000) {
  const res = await fetch(`${dbUrl}/rest/v1/editor_clubs?select=name,country,short_name,transfermarkt&offset=${offset}&limit=1000`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(await res.text());
  const batch = await res.json();
  clubs.push(...batch);
  if (batch.length < 1000) break;
}

fs.mkdirSync(outDir, { recursive: true });
const manifest = {};
let matched = 0;
for (const club of clubs) {
  const code = countryCodes[club.country] ?? countryCodes[club.country?.trim()];
  if (!code || code === "bra") continue; // brasileiros já têm assets próprios
  const clean = club.name.replace(/^(?:AA|AC|AD|CA|CD|CDA|CF|CP|CR|CS|CSD|EC|SC|SD|SE|Club)\s+/i, "").trim();
  const base = normalize(club.name);
  const cleanBase = normalize(clean);
  // try common name variants
  const candidates = [...new Set([cleanBase, base, cleanBase.replace(/^club/, ""), base.replace(/^club/, ""), cleanBase.replace(/fc$/, ""), cleanBase.replace(/sc$/, ""), cleanBase.replace(/ac$/, ""), cleanBase.replace(/ec$/, "")])].filter(Boolean);
  let found = null;
  for (const c of candidates) {
    const file = `${c}_${code}.png`;
    if (kits1.has(file) || kits2.has(file) || kits3.has(file) || crests.has(file) || crestMinis.has(file)) { found = c; break; }
  }
  if (!found) continue;
  const file = `${found}_${code}.png`;
  const slug = `${found}-${code}`;
  const dest = path.join(outDir, slug);
  fs.mkdirSync(dest, { recursive: true });
  const entry = { slug, name: club.name, country: club.country };
  const copy = (map, srcDir, outName, key) => {
    const real = map.get(file);
    if (!real) return;
    fs.copyFileSync(path.join(brasfoot, srcDir, real), path.join(dest, outName));
    entry[key] = true;
  };
  copy(kits1, "camisas", "kit-1.png", "kit1");
  copy(kits2, "camisas2", "kit-2.png", "kit2");
  copy(kits3, "camisas3", "kit-3.png", "kit3");
  copy(crests, "escudos", "crest.png", "crest");
  copy(crestMinis, "escudosMini", "crest-mini.png", "crestMini");
  if (entry.kit1 || entry.kit2 || entry.kit3 || entry.crest) {
    manifest[club.name] = entry;
    matched++;
  }
}
fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ totalForeign: clubs.filter(c => (countryCodes[c.country] ?? "") !== "bra").length, matched, manifestSize: Object.keys(manifest).length }));