import type { EditorDatabase } from "./editor-data";

export type RealGroup = { name: string; clubs: string[] };
export type RealGroupsMap = Record<string, RealGroup[]>;

function norm(s: string): string {
  return s
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const ALIASES: Record<string, string[]> = {
  "independiente medellin": ["independiente medellin", "dim", "deportivo independiente medellin"],
  "atletico junior": ["junior", "junior barranquilla", "atletico junior"],
  "santa fe": ["independiente santa fe", "santa fe"],
  "barcelona sc": ["barcelona sc", "barcelona", "barcelona sporting club", "barcelona ecuador"],
  "universidad catolica chile": ["universidad catolica", "cd universidad catolica", "universidad catolica chi"],
  "universidad catolica ecu": ["universidad catolica del ecuador", "universidad catolica ecuador", "cdu catolica"],
  "universitario": ["universitario de deportes", "universitario"],
  "nacional uru": ["nacional", "club nacional de football", "nacional montevideo"],
  "ldu quito": ["liga de quito", "ldu quito", "ldu"],
  "penarol": ["penarol"],
  "sao paulo": ["sao paulo", "sao paulo fc"],
  "gremio": ["gremio", "gremio fbpa"],
  "atletico mineiro": ["atletico mineiro", "atletico-mg", "clube atletico mineiro"],
  "vasco da gama": ["vasco da gama", "vasco"],
  "red bull bragantino": ["red bull bragantino", "bragantino"],
  "botafogo": ["botafogo", "botafogo fr"],
  "montevideo city torque": ["montevideo city torque", "city torque"],
  "america de cali": ["america de cali"],
  "alianza atletico": ["alianza atletico"],
  "academia puerto cabello": ["academia puerto cabello"],
  "independiente petrolero": ["independiente petrolero"],
  "audax italiano": ["audax italiano"],
  "deportivo riestra": ["deportivo riestra"],
  "barracas central": ["barracas central"],
  "deportivo cuenca": ["deportivo cuenca"],
  "recoleta": ["recoleta", "deportivo recoleta"],
  "boston river": ["boston river"],
  "racing club": ["racing", "racing club"],
  "caracas": ["caracas", "caracas fc"],
  "carabobo": ["carabobo", "carabobo fc"],
  "blooming": ["blooming"],
  "cienciano": ["cienciano"],
  "juventud": ["juventud", "juventud de las piedras"],
  "macara": ["macara", "csd macara"],
  "tigre": ["tigre"],
  "ohiggins": ["ohiggins", "o'higgins"],
  "millonarios": ["millonarios"],
  "santos": ["santos", "santos fc"],
  "san lorenzo": ["san lorenzo"],
  "palestino": ["palestino"],
  "olimpia": ["olimpia"],
  "river plate": ["river plate"],
  "universidad cesar vallejo ii": ["universidad cesar vallejo ii", "cesar vallejo ii", "ucv ii"],
  "sport boys ii": ["sport boys ii", "sport boys"],
  "alianza lima ii": ["alianza lima ii"],
  "universitario ii": ["universitario ii"],
  "sporting cristal ii": ["sporting cristal ii"],
  "melgar ii": ["melgar ii", "fbc melgar ii"],
  "cienciano ii": ["cienciano ii"],
  "adt ii": ["adt ii", "asociacion deportiva tarma ii"],
  "fc san antonio": ["sporting company", "fcr san antonio", "real san antonio"],
  "nacional fbc": ["nacional fbc", "nacional de mollendo"],
  "deportivo municipal de pangoa": ["deportivo municipal pangoa", "municipal pangoa"],
  "asociacion deportiva ucayali": ["ucayali fc", "ad ucayali", "asociacion deportiva ucayali"],
  "deportivo cultural patriotas": ["patriotas fc", "patriotas", "deportivo patriotas"],
  "corazon de leon": ["corazon de leon", "corazon de leon ar"],
  "juventud alfa": ["juventud alfa", "valle sagrado"],
  "pacifico fc": ["pacifico fc", "pacifico"],
  "juventus fc": ["juventus huamachuco", "juventus fc"],
};

function hasToken(haystack: string, needle: string): boolean {
  if (haystack === needle) return true;
  if (needle.length < 4) return false;
  const padded = ` ${haystack} `;
  const n = ` ${needle} `;
  if (padded.includes(n)) return true;
  // allow bounded substring for specific tokens (>=5 chars) only on word boundaries
  if (needle.length >= 5) {
    const idx = padded.indexOf(needle);
    if (idx !== -1) {
      const before = padded[idx - 1];
      const after = padded[idx + needle.length];
      if ((before === " " || before === undefined) && (after === " " || after === undefined)) return true;
    }
  }
  return false;
}

function safeContains(a: string, b: string): boolean {
  if (a === b) return true;
  return hasToken(a, b) || hasToken(b, a);
}

function matchesAlias(clubName: string, target: string): boolean {
  const cn = norm(clubName);
  const tn = norm(target);
  if (!cn || !tn) return false;
  if (cn === tn) return true;
  if (safeContains(cn, tn)) return true;
  const alias = ALIASES[tn];
  if (alias) return alias.some((a) => {
    const an = norm(a);
    return cn === an || safeContains(cn, an);
  });
  // also check if target matches any alias key whose values include clubName
  for (const [key, vals] of Object.entries(ALIASES)) {
    if (key === tn || vals.some((v) => norm(v) === tn)) {
      if (cn === norm(key) || safeContains(cn, norm(key))) return true;
      if (vals.some((v) => { const vn = norm(v); return cn === vn || safeContains(cn, vn); })) return true;
    }
  }
  return false;
}

export function resolveClubId(db: EditorDatabase, name: string, countryHint?: string): string | null {
  const candidates = db.clubs.filter((c) => !countryHint || norm(c.country) === norm(countryHint) || c.country.toLocaleLowerCase("pt-BR").includes(countryHint.toLocaleLowerCase("pt-BR")));
  const pool = candidates.length ? candidates : db.clubs;
  const tn = norm(name);
  // Exact normalized name/short-name always wins, avoiding ambiguous contains matches.
  const exact = pool.find((c) => norm(c.name) === tn || norm(c.shortName ?? "") === tn);
  if (exact) return exact.id;
  const found = pool.find((c) => matchesAlias(c.name, name) || matchesAlias(c.shortName ?? "", name));
  if (found) return found.id;
  return null;
}

export const LIBERTADORES_2026_GROUPS: RealGroup[] = [
  { name: "Grupo A", clubs: ["Flamengo", "Club Estudiantes de La Plata", "Independiente Medellín", "Cusco FC"] },
  { name: "Grupo B", clubs: ["Coquimbo Unido", "Deportes Tolima", "Club Nacional", "Universitario de Deportes"] },
  { name: "Grupo C", clubs: ["Independiente Rivadavia", "Fluminense", "Bolívar La Paz", "Deportivo La Guaira"] },
  { name: "Grupo D", clubs: ["Universidad Católica", "Cruzeiro", "Boca Juniors", "Barcelona SC Guayaquil"] },
  { name: "Grupo E", clubs: ["Corinthians", "Club Atlético Platense", "Independiente Santa Fe", "Peñarol"] },
  { name: "Grupo F", clubs: ["Club Cerro Porteño", "Palmeiras", "Club Sporting Cristal", "Junior FC"] },
  { name: "Grupo G", clubs: ["LDU Quito", "Mirassol", "Lanús", "Club Always Ready"] },
  { name: "Grupo H", clubs: ["Independiente del Valle", "Rosario Central", "Universidad Central de Venezuela", "Club Libertad Asunción"] },
];

export const SUDAMERICANA_2026_GROUPS: RealGroup[] = [
  { name: "Grupo A", clubs: ["Macará", "Club Atlético Tigre", "América de Cali", "Alianza Atlético Sullana"] },
  { name: "Grupo B", clubs: ["Atlético Mineiro", "Club Cienciano", "Juventud", "Academia Puerto Cabello"] },
  { name: "Grupo C", clubs: ["São Paulo", "O'Higgins", "Millonarios FC", "Boston River"] },
  { name: "Grupo D", clubs: ["Recoleta FC", "Santos", "San Lorenzo de Almagro", "Deportivo Cuenca"] },
  { name: "Grupo E", clubs: ["Botafogo", "Caracas FC", "Racing Club", "Club Independiente Petrolero"] },
  { name: "Grupo F", clubs: ["Montevideo City Torque", "Grêmio", "Club Deportivo Riestra", "Palestino"] },
  { name: "Grupo G", clubs: ["Club Olimpia", "Vasco da Gama", "Audax Italiano", "Barracas Central"] },
  { name: "Grupo H", clubs: ["River Plate", "Red Bull Bragantino", "Carabobo FC", "Blooming Santa Cruz"] },
];

// ARG1 - Torneo Apertura 2026 (AFA Liga Profesional) - 2 zones of 15
export const ARG1_2026_GROUPS: RealGroup[] = [
  { name: "Zona A", clubs: [
    "Club Estudiantes de La Plata", "Boca Juniors", "Vélez Sarsfield", "Talleres", "Independiente", "Lanús", "San Lorenzo de Almagro",
    "Unión (Santa Fe)", "Instituto ACC", "Defensa y Justicia", "Gimnasia y Esgrima de Mendoza", "Club Atlético Platense", "Central Córdoba (SdE)", "Newell's Old Boys", "Club Deportivo Riestra"
  ]},
  { name: "Zona B", clubs: [
    "Independiente Rivadavia", "River Plate", "Argentinos Juniors", "Rosario Central", "Club Atlético Belgrano", "Club de Gimnasia y Esgrima La Plata", "Huracán", "Racing Club",
    "Barracas Central", "Club Atlético Tigre", "Sarmiento (Junin)", "Banfield", "Club Atlético Tucumán", "Aldosivi", "Estudiantes (Río Cuarto)"
  ]},
];

// ARG2 - Primera Nacional 2026 - 2 zones of 18
export const ARG2_2026_GROUPS: RealGroup[] = [
  { name: "Zona A", clubs: [
    "Godoy Cruz Antonio Tomba", "Club Ferro Carril Oeste", "Club Deportivo Morón", "Deportivo Madryn", "Colón", "Club Almirante Brown", "Club Ciudad de Bolivar", "Estudiantes",
    "Chaco For Ever", "Los Andes", "All Boys", "San Telmo", "Mitre", "Racing (Córdoba)", "Defensores de Belgrano", "Central Norte", "Acassuso", "San Miguel"
  ]},
  { name: "Zona B", clubs: [
    "Club Tristán Suárez", "Atlanta", "Temperley", "Club Atlético Gimnasia y Esgrima (Jujuy)", "Ferrocarril Midland", "Club Deportivo Maipú", "Colegiales", "Club de Gimnasia y Tiro",
    "San Martín (San Juan)", "Club Atlético San Martín (Tucumán)", "AMSD Atlético de Rafaela", "Agropecuario", "Quilmes AC", "Chacarita Juniors", "Club Almagro", "Patronato", "Nueva Chicago", "Güemes"
  ]},
];

// VN2A - Liga FUTVE 2 2026 - 2 groups (per Wikipedia es)
export const VN2A_2026_GROUPS: RealGroup[] = [
  { name: "Grupo Occidental", clubs: [
    "Deportivo Lara", "Barquisimeto SC", "Yaracuyanos FC", "Ureña SC", "FA El Vigía Fútbol Club", "Zamora FC B", "Academia Puerto Cabello B", "A.C Club Deportivo Atletico Barinas", "Real Frontera SC"
  ]},
  { name: "Grupo Oriental", clubs: [
    "Monagas SC B", "Deportivo Miranda FC", "Aragua FC", "Bolívar SC", "Dynamo Puerto FC", "Mineros de Guayana", "Marítimo de La Guaira", "Atletico Avila F.C"
  ]},
];

// PLI3 - Liga 3 Peru 2026 - 4 groups (regional stage, per Wikipedia en)
export const PLI3_2026_GROUPS: RealGroup[] = [
  { name: "Grupo 1", clubs: [
    "Unión Santo Domingo", "Juventud Cautivo", "Cultural Volante", "Club Juan Aurich", "Universidad César Vallejo II",
    "Juventud Santo Domingo", "Deportivo Lute", "FC Carlos Stein", "Juventus Huamachuco"
  ]},
  { name: "Grupo 2", clubs: [
    "Club Alianza Lima II", "Pacífico FC", "Universitario de Deportes II", "Club Sporting Cristal II", "Unión Huaral",
    "Club Juventud Huracán", "Centro Social Pariacoto", "Sport Boys Association II", "Deportivo Coopsol", "Amazon Callao"
  ]},
  { name: "Grupo 3", clubs: [
    "ASA FC de Chancay", "Ecosem Pasco", "Deportivo Ucrania", "Unión Deportivo Ascensión", "Nuevo San Cristobal",
    "Deportivo Municipal de Pangoa", "Asociación Deportiva Tahuishco", "Asociación Deportiva Tarma II", "Ucayali FC"
  ]},
  { name: "Grupo 4", clubs: [
    "FBC Melgar II", "Sporting Company", "Nacional FBC Mollendo", "Valle Sagrado FC", "ANBA",
    "Club Cienciano II", "Patriotas FC Tacna", "Corazón de León Alto Rendimiento", "Defensor Arguedas"
  ]},
];

export function getReal2026Groups(competitionId: string): RealGroup[] | null {
  if (competitionId === "international:CONMEBOL Libertadores") return LIBERTADORES_2026_GROUPS;
  if (competitionId === "international:CONMEBOL Sul-Americana") return SUDAMERICANA_2026_GROUPS;
  if (competitionId === "league:ARG1" || competitionId.endsWith(":ARG1")) return ARG1_2026_GROUPS;
  if (competitionId === "league:ARG2" || competitionId.endsWith(":ARG2")) return ARG2_2026_GROUPS;
  if (competitionId === "league:VN2A" || competitionId.endsWith(":VN2A")) return VN2A_2026_GROUPS;
  if (competitionId === "league:PLI3" || competitionId.endsWith(":PLI3")) return PLI3_2026_GROUPS;
  return null;
}

export function resolveRealGroups(db: EditorDatabase, groups: RealGroup[], countryHint?: string): { name: string; clubIds: string[] }[] {
  return groups.map((g) => ({
    name: g.name,
    clubIds: g.clubs.map((name) => resolveClubId(db, name, countryHint)).filter((id): id is string => !!id),
  }));
}
