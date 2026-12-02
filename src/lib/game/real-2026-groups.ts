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
  const found = pool.find((c) => matchesAlias(c.name, name) || matchesAlias(c.shortName ?? "", name));
  if (found) return found.id;
  const tn = norm(name);
  const loose = pool.find((c) => norm(c.name) === tn || norm(c.shortName ?? "") === tn);
  return loose?.id ?? null;
}

export const LIBERTADORES_2026_GROUPS: RealGroup[] = [
  { name: "Grupo A", clubs: ["Flamengo", "Estudiantes de La Plata", "Independiente Medellín", "Cusco"] },
  { name: "Grupo B", clubs: ["Coquimbo Unido", "Deportes Tolima", "Nacional", "Universitario"] },
  { name: "Grupo C", clubs: ["Independiente Rivadavia", "Fluminense", "Bolívar", "Deportivo La Guaira"] },
  { name: "Grupo D", clubs: ["Universidad Católica", "Cruzeiro", "Boca Juniors", "Barcelona SC"] },
  { name: "Grupo E", clubs: ["Corinthians", "Platense", "Independiente Santa Fe", "Peñarol"] },
  { name: "Grupo F", clubs: ["Cerro Porteño", "Palmeiras", "Sporting Cristal", "Atlético Junior"] },
  { name: "Grupo G", clubs: ["LDU Quito", "Mirassol", "Lanús", "Always Ready"] },
  { name: "Grupo H", clubs: ["Independiente del Valle", "Rosario Central", "Universidad Central", "Libertad"] },
];

export const SUDAMERICANA_2026_GROUPS: RealGroup[] = [
  { name: "Grupo A", clubs: ["Macará", "Tigre", "América de Cali", "Alianza Atlético"] },
  { name: "Grupo B", clubs: ["Atlético Mineiro", "Cienciano", "Juventud", "Academia Puerto Cabello"] },
  { name: "Grupo C", clubs: ["São Paulo", "O'Higgins", "Millonarios", "Boston River"] },
  { name: "Grupo D", clubs: ["Recoleta", "Santos", "San Lorenzo", "Deportivo Cuenca"] },
  { name: "Grupo E", clubs: ["Botafogo", "Caracas", "Racing", "Independiente Petrolero"] },
  { name: "Grupo F", clubs: ["Montevideo City Torque", "Grêmio", "Deportivo Riestra", "Palestino"] },
  { name: "Grupo G", clubs: ["Olimpia", "Vasco da Gama", "Audax Italiano", "Barracas Central"] },
  { name: "Grupo H", clubs: ["River Plate", "Red Bull Bragantino", "Carabobo", "Blooming"] },
];

// ARG1 - Torneo Apertura 2026 (AFA Liga Profesional) - 2 zones of 15
export const ARG1_2026_GROUPS: RealGroup[] = [
  { name: "Zona A", clubs: [
    "Estudiantes de La Plata", "Boca Juniors", "Vélez Sarsfield", "Talleres", "Independiente", "Lanús", "San Lorenzo",
    "Unión", "Instituto", "Defensa y Justicia", "Gimnasia y Esgrima de Mendoza", "Platense", "Central Córdoba", "Newell's Old Boys", "Deportivo Riestra"
  ]},
  { name: "Zona B", clubs: [
    "Independiente Rivadavia", "River Plate", "Argentinos Juniors", "Rosario Central", "Belgrano", "Gimnasia y Esgrima La Plata", "Huracán", "Racing",
    "Barracas Central", "Tigre", "Sarmiento", "Banfield", "Atlético Tucumán", "Aldosivi", "Estudiantes de Río Cuarto"
  ]},
];

// ARG2 - Primera Nacional 2026 - 2 zones of 18
export const ARG2_2026_GROUPS: RealGroup[] = [
  { name: "Zona A", clubs: [
    "Godoy Cruz", "Ferro Carril Oeste", "Deportivo Morón", "Deportivo Madryn", "Colón", "Almirante Brown", "Ciudad de Bolívar", "Estudiantes de Buenos Aires",
    "Chaco For Ever", "Los Andes", "All Boys", "San Telmo", "Mitre", "Racing de Córdoba", "Defensores de Belgrano", "Central Norte", "Acassuso", "San Miguel"
  ]},
  { name: "Zona B", clubs: [
    "Tristán Suárez", "Atlanta", "Temperley", "Gimnasia y Esgrima de Jujuy", "Ferrocarril Midland", "Deportivo Maipú", "Colegiales", "Gimnasia y Tiro",
    "San Martín de San Juan", "San Martín de Tucumán", "Atlético de Rafaela", "Agropecuario Argentino", "Quilmes", "Chacarita Juniors", "Almagro", "Patronato", "Nueva Chicago", "Güemes"
  ]},
];

// VN2A - Liga FUTVE 2 2026 - 2 groups (per Wikipedia es)
export const VN2A_2026_GROUPS: RealGroup[] = [
  { name: "Grupo Occidental", clubs: [
    "Deportivo Lara", "Barquisimeto", "Yaracuyanos", "Ureña", "Atlético El Vigía", "Zamora", "Academia Puerto Cabello", "Atlético Barinas", "Real Frontera"
  ]},
  { name: "Grupo Oriental", clubs: [
    "Monagas", "Deportivo Miranda", "Aragua", "Bolívar SC", "Dynamo Puerto", "Mineros de Guayana", "Marítimo de La Guaira", "Atlético Ávila"
  ]},
];

// PLI3 - Liga 3 Peru 2026 - 4 groups (regional stage, per Wikipedia en)
export const PLI3_2026_GROUPS: RealGroup[] = [
  { name: "Grupo 1", clubs: [
    "Unión Santo Domingo", "Juventud Cautivo", "Cultural Volante", "Juan Aurich", "Universidad César Vallejo II",
    "Juventud Santo Domingo", "Deportivo Lute", "Carlos Stein", "Juventus FC"
  ]},
  { name: "Grupo 2", clubs: [
    "Alianza Lima II", "Pacífico FC", "Universitario II", "Sporting Cristal II", "Unión Huaral",
    "Juventud Huracán", "Centro Social Pariacoto", "Sport Boys II", "Deportivo Coopsol", "Amazon Callao"
  ]},
  { name: "Grupo 3", clubs: [
    "ASA", "Ecosem Pasco", "Deportivo Ucrania", "Unión Deportivo Ascensión", "Nuevo San Cristóbal",
    "Deportivo Municipal de Pangoa", "AD Tahuishco", "ADT II", "Asociación Deportiva Ucayali"
  ]},
  { name: "Grupo 4", clubs: [
    "FBC Melgar II", "FC San Antonio", "Nacional FBC", "Juventud Alfa", "ANBA Perú",
    "Cienciano II", "Deportivo Cultural Patriotas", "Corazón de León", "Defensor José María Arguedas"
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
