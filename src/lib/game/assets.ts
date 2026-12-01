import importedAssets from "@/data/brazil-assets.json";
import brasfootKits from "@/data/brasfoot-kits.json";
const imported: Record<string, {slug: string; crest: boolean; kits: number[]}> = importedAssets;
type BrasfootKitEntry = { slug: string; kit1?: boolean; kit2?: boolean; kit3?: boolean; crest?: boolean; crestMini?: boolean };
const brasfoot: Record<string, BrasfootKitEntry> = brasfootKits as Record<string, BrasfootKitEntry>;
const normalizeBrasfoot = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const brasfootByNormalized = new Map(Object.values(brasfoot).map((entry) => [normalizeBrasfoot((entry as BrasfootKitEntry & {name?: string}).name ?? ""), entry]));
// also index by manifest keys (club names)
for (const [name, entry] of Object.entries(brasfoot)) brasfootByNormalized.set(normalizeBrasfoot(name), entry);
function brasfootEntry(club: string): BrasfootKitEntry | null {
  return brasfoot[club] ?? brasfootByNormalized.get(normalizeBrasfoot(canonicalAssetClubName(club))) ?? null;
}
const clubSlugs: Record<string, string> = {
  Flamengo: "flamengo",
  Palmeiras: "palmeiras",
  Corinthians: "corinthians",
  Botafogo: "botafogo",
  Santos: "santos",
  Cruzeiro: "cruzeiro",
  "Grêmio": "gremio",
  Gremio: "gremio",
  Bahia: "bahia",
};

const clubAliases: Record<string, string> = {
  Gremio: "Grêmio",
  "CEFAT Tirol": "Tirol",
  "Ivinhema FC": "Ivinhema",
  "Clube Laguna": "Laguna",
  "Clube Laguna (RN)": "Laguna",
  "Monte Roraima FC": "Monte Roraima",
  "Piauí EC": "Piauí",
  "Piauí EC (PI)": "Piauí",
  "Primavera AC": "Primavera - MT",
  "Primavera-MT": "Primavera - MT",
  "Real Noroeste CFC": "Real Noroeste",
};

export function canonicalAssetClubName(club: string) {
  return clubAliases[club] ?? club;
}

export function clubAssetSlug(club: string) {
  const canonical = canonicalAssetClubName(club);
  return imported[canonical]?.slug ?? clubSlugs[canonical] ?? clubSlugs[club] ?? null;
}

export function clubCrestAsset(club: string, mini = false) {
  const canonical = canonicalAssetClubName(club);
  if (!(imported[canonical] && !imported[canonical].crest)) {
    const slug = clubAssetSlug(canonical);
    if (slug) return `/game-assets/clubs/${slug}/${mini ? "crest-mini" : "crest"}.png`;
  }
  const bf = brasfootEntry(canonical);
  const key = mini ? "crestMini" : "crest";
  if (bf?.[key]) return `/game-assets/brasfoot-kits/${bf.slug}/${mini ? "crest-mini" : "crest"}.png`;
  return null;
}

export function clubKitAsset(club: string, kit: 1 | 2 | 3 = 1) {
  const canonical = canonicalAssetClubName(club);
  if (!(imported[canonical] && !imported[canonical].kits.includes(kit))) {
    const slug = clubAssetSlug(canonical);
    if (slug) return `/game-assets/clubs/${slug}/kit-${kit}.png`;
  }
  const bf = brasfootEntry(canonical);
  const key = kit === 1 ? "kit1" : kit === 2 ? "kit2" : "kit3";
  if (bf?.[key]) return `/game-assets/brasfoot-kits/${bf.slug}/kit-${kit}.png`;
  return null;
}

const crestIdsByName = new Map<string, string>();

/** Registra IDs da fonte para que escudos externos funcionem em componentes que só têm o nome. */
export function registerClubCrestIds(clubs: Array<{ name: string; transfermarkt?: { id?: string | null } | null }>) {
  for (const club of clubs) {
    const id = club.transfermarkt?.id;
    if (id && /^[1-9]\d*$/.test(id)) crestIdsByName.set(club.name, id);
  }
}

export function registeredTransfermarktCrestId(clubName: string) {
  return crestIdsByName.get(clubName) ?? null;
}

/** Escudo oficial da fonte externa, usado quando o clube não tem asset local. */
export function transfermarktCrestUrl(transfermarktId: string | null | undefined) {
  return transfermarktId && /^[1-9]\d*$/.test(transfermarktId)
    ? `https://img.a.transfermarkt.technology/wappen/big/${transfermarktId}.png`
    : null;
}

export const competitionTrophies = [
  { name: "Brasileirão", asset: "/game-assets/trophies/brasileirao.png" },
  { name: "Copa do Brasil", asset: "/game-assets/trophies/copadobrasil.png" },
  { name: "Libertadores", asset: "/game-assets/trophies/libertadores.png" },
  { name: "Sul-Americana", asset: "/game-assets/trophies/sulamericana.png" },
  { name: "Mundial", asset: "/game-assets/trophies/mundial.png" },
] as const;
