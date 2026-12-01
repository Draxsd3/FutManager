import { expect, it } from "vitest";
import { buildCompetitionCatalog, competitionCategories } from "./competitions";
import { createDefaultDatabase } from "./editor-data";

it("lists Brazilian and South American competitions in catalog", () => {
 const catalog = buildCompetitionCatalog({clubs:[],players:[]});
 expect(new Set(catalog.map(c=>c.id)).size).toBe(catalog.length);
 expect(competitionCategories.map(c=>c.id)).toEqual(["national","state","regional","international"]);
 const brNational = catalog.filter(c=>c.category==="national" && c.location==="Brasil");
 expect(brNational.map(c=>c.name)).toEqual([
  "Brasileirão · Série A", "Brasileirão · Série B", "Brasileirão · Série C", "Brasileirão · Série D", "Copa do Brasil",
 ]);
 expect(catalog.filter(c=>c.category==="state")).toHaveLength(27);
 expect(catalog.find(c=>c.location==="Distrito Federal")?.name).toBe("Campeonato Brasiliense");
 expect(catalog.filter(c=>c.category==="regional").map(c=>c.name)).toEqual(["Copa do Nordeste","Copa Verde"]);
 const sa = catalog.filter(c=>c.category==="national" && c.location!=="Brasil");
 expect(sa.length).toBe(26);
 expect(sa.every(c=>c.format.includes("referência 2026") || c.format.includes("Referência 2026"))).toBe(true);
 expect(catalog.filter(c=>c.category==="international").map(c=>c.name)).toEqual(["CONMEBOL Libertadores","CONMEBOL Sul-Americana","Recopa Sudamericana"]);
});
it("includes only registered clubs in their competitions and does not mutate the database", () => {
 const db=createDefaultDatabase();
 db.clubs.push({...db.clubs[0],id:"foreign",name:"Clube estrangeiro",country:"Portugal"});
 const original=structuredClone(db);
 const catalog=buildCompetitionCatalog(db);
 expect(catalog.some(c=>c.location==="Portugal" || c.clubs.includes("Clube estrangeiro"))).toBe(false);
 for (const competition of catalog) {
  if (competition.location === "Brasil" && competition.division) {
   expect(competition.clubs).toEqual(db.clubs.filter(c=>c.country==="Brasil" && c.division===competition.division).map(c=>c.name));
  } else if (competition.location === "Brasil" || competition.category === "state" || competition.category === "regional") {
   expect(competition.clubs.every(name=>db.clubs.some(c=>c.country==="Brasil" && c.name===name))).toBe(true);
  } else if (competition.category === "national") {
   expect(competition.clubs.every(name=>db.clubs.some(c=>c.country===competition.location && c.name===name))).toBe(true);
  }
 }
 expect(db).toEqual(original);
});
