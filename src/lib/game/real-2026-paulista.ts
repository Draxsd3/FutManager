/**
 * Partidas reais da primeira fase do Paulistão 2026.
 *
 * Fonte: tabela oficial divulgada pela FPF (matriz de resultados da edição de
 * 2026). Cada equipe disputa os três rivais do próprio pote e mais cinco
 * rivais de outros potes, totalizando oito jogos. O mando de campo é o mesmo
 * da tabela original; as rodadas foram reconstruídas a partir dos 64 jogos
 * (cada rodada tem oito jogos e cada clube atua uma única vez).
 *
 * Usado apenas na temporada 2026. Temporadas seguintes seguem o esquema de
 * potes/classificação em tournament-schedule.ts.
 */
export type Paulista2026Fixture = { round: number; home: string; away: string };

/**
 * Mantém o desenho equilibrado da primeira fase nas temporadas seguintes:
 * os clássicos e jogos de pote não ficam concentrados nas primeiras rodadas.
 * A cada temporada a ordem das rodadas gira e o mando de campo é invertido,
 * sem mudar o conjunto de confrontos (os potes são os mesmos do regulamento).
 */
export function paulistaFixturesForSeason(season: number): Paulista2026Fixture[] {
  if (season === 2026) return PAULISTA_2026_FIXTURES;
  const offset = ((season - 2026) % 8 + 8) % 8;
  const flip = ((season - 2026) % 2 + 2) % 2 === 1;
  return PAULISTA_2026_FIXTURES.map((fixture) => ({
    round: ((fixture.round - 1 + offset) % 8) + 1,
    home: flip ? fixture.away : fixture.home,
    away: flip ? fixture.home : fixture.away,
  }));
}


export const PAULISTA_2026_FIXTURES: Paulista2026Fixture[] = [
  { round: 1, home: "Botafogo SP", away: "Capivariano" },
  { round: 1, home: "Corinthians", away: "Palmeiras" },
  { round: 1, home: "Guarani", away: "Ponte Preta" },
  { round: 1, home: "Mirassol", away: "Grêmio Novorizontino" },
  { round: 1, home: "Noroeste", away: "Red Bull Bragantino" },
  { round: 1, home: "Primavera-SP", away: "Portuguesa" },
  { round: 1, home: "Santos", away: "Velo Clube" },
  { round: 1, home: "São Paulo", away: "São Bernardo" },
  { round: 2, home: "Botafogo SP", away: "Noroeste" },
  { round: 2, home: "Capivariano", away: "Mirassol" },
  { round: 2, home: "Corinthians", away: "Ponte Preta" },
  { round: 2, home: "Guarani", away: "Primavera-SP" },
  { round: 2, home: "Grêmio Novorizontino", away: "Palmeiras" },
  { round: 2, home: "Portuguesa", away: "Velo Clube" },
  { round: 2, home: "Red Bull Bragantino", away: "São Bernardo" },
  { round: 2, home: "São Paulo", away: "Santos" },
  { round: 3, home: "Botafogo SP", away: "Palmeiras" },
  { round: 3, home: "Capivariano", away: "Ponte Preta" },
  { round: 3, home: "Corinthians", away: "São Paulo" },
  { round: 3, home: "Guarani", away: "Santos" },
  { round: 3, home: "Mirassol", away: "Portuguesa" },
  { round: 3, home: "Primavera-SP", away: "Noroeste" },
  { round: 3, home: "Grêmio Novorizontino", away: "São Bernardo" },
  { round: 3, home: "Velo Clube", away: "Red Bull Bragantino" },
  { round: 4, home: "Botafogo SP", away: "Primavera-SP" },
  { round: 4, home: "Capivariano", away: "Portuguesa" },
  { round: 4, home: "Red Bull Bragantino", away: "Corinthians" },
  { round: 4, home: "Grêmio Novorizontino", away: "Guarani" },
  { round: 4, home: "Mirassol", away: "São Paulo" },
  { round: 4, home: "Noroeste", away: "Velo Clube" },
  { round: 4, home: "Palmeiras", away: "Santos" },
  { round: 4, home: "Ponte Preta", away: "São Bernardo" },
  { round: 5, home: "Guarani", away: "Botafogo SP" },
  { round: 5, home: "Capivariano", away: "Primavera-SP" },
  { round: 5, home: "Santos", away: "Corinthians" },
  { round: 5, home: "Palmeiras", away: "Mirassol" },
  { round: 5, home: "São Bernardo", away: "Noroeste" },
  { round: 5, home: "Red Bull Bragantino", away: "Grêmio Novorizontino" },
  { round: 5, home: "Ponte Preta", away: "Velo Clube" },
  { round: 5, home: "São Paulo", away: "Portuguesa" },
  { round: 6, home: "Grêmio Novorizontino", away: "Botafogo SP" },
  { round: 6, home: "São Bernardo", away: "Capivariano" },
  { round: 6, home: "Velo Clube", away: "Corinthians" },
  { round: 6, home: "Palmeiras", away: "Guarani" },
  { round: 6, home: "Mirassol", away: "Red Bull Bragantino" },
  { round: 6, home: "Noroeste", away: "Santos" },
  { round: 6, home: "Portuguesa", away: "Ponte Preta" },
  { round: 6, home: "São Paulo", away: "Primavera-SP" },
  { round: 7, home: "Red Bull Bragantino", away: "Botafogo SP" },
  { round: 7, home: "Noroeste", away: "Capivariano" },
  { round: 7, home: "São Bernardo", away: "Corinthians" },
  { round: 7, home: "Velo Clube", away: "Guarani" },
  { round: 7, home: "Primavera-SP", away: "Mirassol" },
  { round: 7, home: "Santos", away: "Grêmio Novorizontino" },
  { round: 7, home: "Portuguesa", away: "Palmeiras" },
  { round: 7, home: "Ponte Preta", away: "São Paulo" },
  { round: 8, home: "Velo Clube", away: "Botafogo SP" },
  { round: 8, home: "Corinthians", away: "Capivariano" },
  { round: 8, home: "Portuguesa", away: "Guarani" },
  { round: 8, home: "São Bernardo", away: "Mirassol" },
  { round: 8, home: "Ponte Preta", away: "Noroeste" },
  { round: 8, home: "Primavera-SP", away: "Grêmio Novorizontino" },
  { round: 8, home: "Palmeiras", away: "São Paulo" },
  { round: 8, home: "Santos", away: "Red Bull Bragantino" },
];
