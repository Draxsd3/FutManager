// A fonte oficial usa a abreviação da fundação no nome de vários clubes
// estrangeiros ("CA Boca Juniors", "CD Universidad Católica", "CS Emelec").
// No catálogo brasileiro os nomes já são os populares; aqui fazemos o mesmo
// para os clubes de fora, sem tocar no nome de clubes do Brasil.
const FOREIGN_CLUB_PREFIX = /^(?:AA|AC|AD|CA|CD|CDA|CF|CP|CR|CS|CSD|EC|SC|SD|SE|Club)\s+(?=[A-ZÀ-ÖØ-Þ])/;

export function cleanForeignClubName(name: string): string {
  const trimmed = name.trim();
  const cleaned = trimmed.replace(FOREIGN_CLUB_PREFIX, "").trim();
  // Nunca aceitar um nome vazio ou uma sigla solta como resultado do corte.
  return cleaned.length >= 3 ? cleaned : trimmed;
}

export function isBrazilianClub(country: string | undefined): boolean {
  return (country ?? "Brasil").trim().toLocaleLowerCase("pt-BR") === "brasil";
}
