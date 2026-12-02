import { execFileSync } from "node:child_process";

const API = "https://transfermarkt-api-umber.vercel.app";
const competitions = [
  { id: "ARG1", country: "Argentina", type: "league", tier: 1 },
  { id: "ARG2", country: "Argentina", type: "league", tier: 2 },
  { id: "ARCA", country: "Argentina", type: "cup", tier: 0 },
  { id: "BO1A", country: "Bolívia", type: "league", tier: 1 },
  { id: "BVC1", country: "Bolívia", type: "cup", tier: 0 },
  { id: "CLPD", country: "Chile", type: "league", tier: 1 },
  { id: "CL2B", country: "Chile", type: "league", tier: 2 },
  { id: "CHI3", country: "Chile", type: "league", tier: 3 },
  { id: "CH1C", country: "Chile", type: "cup", tier: 0 },
  { id: "COL1", country: "Colômbia", type: "league", tier: 1 },
  { id: "CO22", country: "Colômbia", type: "league", tier: 2 },
  { id: "COPO", country: "Colômbia", type: "cup", tier: 0 },
  { id: "EC1N", country: "Ecuador", type: "league", tier: 1 },
  { id: "EC2L", country: "Ecuador", type: "league", tier: 2 },
  { id: "ECUP", country: "Ecuador", type: "cup", tier: 0 },
  { id: "PR1A", country: "Paraguai", type: "league", tier: 1 },
  { id: "PAR2", country: "Paraguai", type: "league", tier: 2 },
  { id: "PYC1", country: "Paraguai", type: "cup", tier: 0 },
  { id: "TDeA", country: "Peru", type: "league", tier: 1 },
  { id: "PER2", country: "Peru", type: "league", tier: 2 },
  { id: "PLI3", country: "Peru", type: "league", tier: 3 },
  { id: "URU1", country: "Uruguai", type: "league", tier: 1 },
  { id: "URU2", country: "Uruguai", type: "league", tier: 2 },
  { id: "URP1", country: "Uruguai", type: "cup", tier: 0 },
  { id: "VZ1A", country: "Venezuela", type: "league", tier: 1 },
  { id: "VN2A", country: "Venezuela", type: "league", tier: 2 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "accept": "application/json" } });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await res.json();
    } catch (err) {
      if (i === tries - 1) throw err;
      await sleep(1000 * (i + 1));
    }
  }
}

async function resolveSeasonId(compId) {
  const data = await fetchJson(`${API}/competitions/${compId}/seasons`);
  const seasons = data.seasons ?? [];
  const match = seasons.find((s) => String(s.name) === "2026" || String(s.name).includes("2026"));
  return match?.id ?? seasons[0]?.id ?? null;
}

function priority(comp) {
  // leagues before cups, higher tier first (tier 1 > 2 > 3), cups last
  if (comp.type === "cup") return 100;
  return comp.tier;
}

function psql(sql) {
  return execFileSync("docker", ["exec", "supabase_db_FutManager", "psql", "-U", "postgres", "-d", "postgres", "-At", "-c", sql], { encoding: "utf8" });
}

async function main() {
  // Ensure columns exist
  psql("alter table public.editor_clubs add column if not exists source_competition_id text;");
  psql("alter table public.editor_clubs add column if not exists source_competition_tier integer;");

  const assignments = new Map(); // tmId -> {compId, tier, priority}
  const cupMemberships = new Map(); // tmId -> Set<cupId>
  const report = [];

  for (const comp of competitions) {
    await sleep(250);
    const seasonId = await resolveSeasonId(comp.id);
    if (!seasonId) { report.push({ ...comp, seasonId, count: 0, error: "no season" }); continue; }
    await sleep(250);
    const data = await fetchJson(`${API}/competitions/${comp.id}/clubs?season_id=${encodeURIComponent(seasonId)}`);
    const clubs = data.clubs ?? [];
    report.push({ ...comp, seasonId, count: clubs.length });
    for (const club of clubs) {
      const tmId = String(club.id);
      const p = priority(comp);
      if (comp.type === "cup") {
        if (!cupMemberships.has(tmId)) cupMemberships.set(tmId, new Set());
        cupMemberships.get(tmId).add(comp.id);
      }
      const prev = assignments.get(tmId);
      if (!prev || p < prev.priority) {
        assignments.set(tmId, { compId: comp.id, tier: comp.tier, type: comp.type, priority: p, country: comp.country });
      }
    }
    console.log(`${comp.id} (${seasonId}): ${clubs.length} clubs`);
  }

  console.log("\n--- report ---");
  for (const r of report) console.log(`${r.id}\t${r.country}\t${r.type}\t${r.tier}\tseason=${r.seasonId}\tclubs=${r.count}\t${r.error ?? ""}`);

  let updated = 0;
  const entries = [...assignments.entries()];
  for (let i = 0; i < entries.length; i += 100) {
    const batch = entries.slice(i, i + 100);
    const values = batch.map(([tmId, a]) => `('${tmId.replace(/'/g, "''")}','${a.compId.replace(/'/g, "''")}',${Number(a.tier)})`).join(",");
    const sql = `
      WITH v(tm_id, comp_id, tier) AS (VALUES ${values})
      UPDATE public.editor_clubs c
      SET source_competition_id = v.comp_id,
          source_competition_tier = v.tier,
          transfermarkt = CASE
            WHEN c.transfermarkt IS NULL THEN c.transfermarkt
            ELSE jsonb_set(c.transfermarkt, '{sourceCompetitionId}', to_jsonb(v.comp_id), true)
          END
      FROM v
      WHERE c.transfermarkt->>'id' = v.tm_id
      RETURNING c.id;`;
    const out = psql(sql);
    updated += out.split(/\r?\n/).filter(Boolean).length;
  }

  let cupUpdated = 0;
  const cupEntries = [...cupMemberships.entries()];
  for (let i = 0; i < cupEntries.length; i += 100) {
    const batch = cupEntries.slice(i, i + 100);
    const values = batch.map(([tmId, cups]) => {
      const arr = JSON.stringify([...cups]);
      return `('${tmId.replace(/'/g, "''")}', '${arr.replace(/'/g, "''")}'::jsonb)`;
    }).join(",");
    const sql = `
      WITH v(tm_id, cup_ids) AS (VALUES ${values})
      UPDATE public.editor_clubs c
      SET transfermarkt = CASE
            WHEN c.transfermarkt IS NULL THEN c.transfermarkt
            ELSE jsonb_set(c.transfermarkt, '{cupCompetitionIds}', v.cup_ids, true)
          END
      FROM v
      WHERE c.transfermarkt->>'id' = v.tm_id
      RETURNING c.id;`;
    const out = psql(sql);
    cupUpdated += out.split(/\r?\n/).filter(Boolean).length;
  }

  const missing = psql("SELECT country, count(*) FROM editor_clubs WHERE country <> 'Brasil' AND source_competition_id IS NULL GROUP BY country ORDER BY country;");
  console.log(`\nUpdated rows: ${updated}`);
  console.log(`Cup membership rows: ${cupUpdated}`);
  console.log("Missing source_competition_id by country:\n" + missing);
}

main().catch((err) => { console.error(err); process.exit(1); });
