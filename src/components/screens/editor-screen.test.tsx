// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createDefaultDatabase } from "@/lib/game/editor-data";
import { EditorScreen } from "./editor-screen";
vi.mock("./kit-studio", () => ({
  KitStudio: ({ club, userId }: { club: { name: string }; userId: string }) => (
    <section aria-label="estúdio ativo">
      {userId}:{club.name}
    </section>
  ),
}));
afterEach(cleanup);
it("switches between clubs and kit studio while preserving squad/club editing", () => {
  function Wrapper() {
    const [database, setDatabase] = useState(createDefaultDatabase);
    return (
      <EditorScreen
        userId="alice"
        database={database}
        onChange={setDatabase}
        onBack={vi.fn()}
        syncLabel="Salvo"
      />
    );
  }
  render(<Wrapper />);
  expect(
    screen.getByRole("heading", { name: "Editar universo" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clubes e jogadores" }));
  fireEvent.click(screen.getByRole("button", { name: /Corinthians.*Brasil/ }));
  fireEvent.click(screen.getByRole("button", { name: /Estúdio de uniformes/ }));
  expect(screen.getByLabelText("estúdio ativo").textContent).toBe(
    "alice:Corinthians",
  );
  fireEvent.click(screen.getByRole("button", { name: /Palmeiras.*Brasil/ }));
  expect(screen.getByLabelText("estúdio ativo").textContent).toBe(
    "alice:Palmeiras",
  );
  fireEvent.click(screen.getByRole("button", { name: /Elenco e jogadores/ }));
  expect(screen.getByRole("table")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "editar" }));
  expect(screen.getByRole("dialog", { name: "Editar equipe" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Nome"), {
    target: { value: "Palmeiras FC" },
  });
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("Palmeiras FC", { selector: "strong" })).toBeTruthy();
});


it("prepares an uploaded Transfermarkt JSON without changing the active catalog", async () => {
  const { default: source } = await import("@/data/transfermarkt/brasileirao-2026.json");
  const save = vi.spyOn(await import("@/lib/importer/database-cache"), "saveTransfermarktCheckpoint").mockResolvedValue();
  const change = vi.fn();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<EditorScreen userId="alice" database={createDefaultDatabase()} syncLabel="Salvo" onChange={change} onBack={vi.fn()} onSynchronize={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  const file = new File(["file"], "base.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => JSON.stringify(source) });
  fireEvent.change(screen.getByLabelText("Selecionar JSON do Transfermarkt"), { target: { files: [file] } });
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith("alice", expect.objectContaining({ collectionVersion: 3, members: expect.arrayContaining([expect.any(Object)]) }));
  expect(screen.getByText(/74 clubes válidos e 82 com pendências/)).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

it("rejects invalid JSON and leaves catalog untouched", async () => {
  const change = vi.fn();
  render(<EditorScreen userId="alice" database={createDefaultDatabase()} syncLabel="Salvo" onChange={change} onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  const file = new File(["{"], "bad.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => "{" });
  fireEvent.change(screen.getByLabelText("Selecionar JSON do Transfermarkt"), { target: { files: [file] } });
  expect(await screen.findByText(/Não foi possível preparar o JSON/)).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
});

it("shows only the three clear actions and applies the received collection after confirmation", async () => {
  const base = createDefaultDatabase();
  const updated = { ...base, clubs: [...base.clubs] };
  const apply = vi.spyOn(await import("@/lib/importer/november-database"), "applyNovemberDatabase").mockResolvedValue({ database: updated, clubs: 156, players: 4208, provisional: 207, shortRosters: 4 });
  const change = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const synchronize = vi.fn().mockResolvedValue({ clubs: 156, players: 4208, collectedAt: "2026-11-04T00:00:00Z", cloudPending: false });
  render(<EditorScreen userId="alice" database={base} syncLabel="Salvo" onChange={change} onBack={vi.fn()} onSynchronize={synchronize} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  expect(screen.getByRole("button", { name: "Consultar API" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Importar JSON" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Preparar dados recebidos" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Importar base incluída" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
  expect(apply).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
  await waitFor(() => expect(change).toHaveBeenCalledWith(updated));
  expect(await screen.findByText(/4208 jogadores atualizados e sincronizados/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Consultar API" }));
  await waitFor(() => expect(synchronize).toHaveBeenCalledWith(expect.any(Function), expect.any(AbortSignal), true, "brazil"));
  expect(await screen.findByText(/156 clubes e 4208 jogadores atualizados\. Salvo/)).toBeTruthy();
  vi.restoreAllMocks();
});

it("sends the selected continent to the API collector", async () => {
  const synchronize = vi.fn().mockResolvedValue({ clubs: 700, players: 18000, collectedAt: "2026-11-30T00:00:00Z", cloudPending: false });
  render(<EditorScreen userId="alice" database={createDefaultDatabase()} syncLabel="Salvo" onChange={vi.fn()} onBack={vi.fn()} onSynchronize={synchronize} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  fireEvent.change(screen.getByLabelText("Região da coleta"), { target: { value: "south-america" } });
  expect(screen.getByText(/Na América do Sul, histórico de títulos/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Consultar API" }));
  await waitFor(() => expect(synchronize).toHaveBeenCalledWith(expect.any(Function), expect.any(AbortSignal), true, "south-america"));
});

it("keeps an API failure visible and allows a retry without changing the catalog", async () => {
  const change = vi.fn();
  const synchronize = vi.fn().mockRejectedValue(new Error("API indisponível"));
  render(<EditorScreen userId="alice" database={createDefaultDatabase()} syncLabel="Salvo" onChange={change} onBack={vi.fn()} onSynchronize={synchronize} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  fireEvent.click(screen.getByRole("button", { name: "Consultar API" }));
  expect(await screen.findByText("API indisponível")).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Consultar API" })).not.toHaveProperty("disabled", true);
});


it("waits for cloud confirmation and shows failure instead of claiming success", async () => {
  const base = createDefaultDatabase();
  vi.spyOn(await import("@/lib/importer/november-database"), "applyNovemberDatabase").mockResolvedValue({ database: base, clubs: 156, players: 4208, provisional: 207, shortRosters: 4 });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  let finish!: (result: boolean) => void;
  const save = vi.fn(() => new Promise<boolean>(resolve => { finish = resolve; }));
  render(<EditorScreen userId="alice" database={base} syncLabel="Salvando" onChange={save} onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Dados e importação" }));
  fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(screen.getByRole("button", { name: "Atualizando e sincronizando…" })).toHaveProperty("disabled", true);
  expect(screen.queryByText(/atualizados e sincronizados/)).toBeNull();
  finish(false);
  expect(await screen.findByText(/não foi possível confirmar a sincronização/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Atualizar" })).not.toHaveProperty("disabled", true);
  vi.restoreAllMocks();
});

it("revisa o catálogo apenas após confirmação, sem alterar a base original", async () => {
  const database = createDefaultDatabase();
  const before = database.players.map(player => player.overall);
  const onChange = vi.fn().mockResolvedValue(true);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<EditorScreen userId="alice" database={database} syncLabel="Salvo" onChange={onChange} onBack={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Recalcular overalls" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Recalcular overalls" }));
  await waitFor(() => expect(onChange).toHaveBeenCalledOnce());
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(database.players.map(player => player.overall)).toEqual(before);
  const updated = onChange.mock.calls[0][0];
  expect(updated.players).toHaveLength(database.players.length);
  expect(updated.players.some((player: { overall: number }, i: number) => player.overall !== before[i])).toBe(true);
  expect(await screen.findByText(/Carreiras existentes não foram alteradas/)).toBeTruthy();
  vi.restoreAllMocks();
});
