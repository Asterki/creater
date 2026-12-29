import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import type { AppSettings } from "../types";
import { SettingsPage } from "./SettingsPage";

vi.mock("../api", () => ({
  api: {
    getSettings: vi.fn(),
    patchSettings: vi.fn(),
    testHermesSettings: vi.fn(),
    importSettingsData: vi.fn(),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
}));

const saved: AppSettings = {
  hermes: { url: "http://hermes:8642", profile: "creater", key_set: true },
  data: { path: "/data/active", default_path: "/data" },
};

function renderSettings() {
  const onBack = vi.fn();
  const onToggleTheme = vi.fn();
  render(
    <SettingsPage theme="dark" onToggleTheme={onToggleTheme} onBack={onBack} />,
  );
  return { onBack, onToggleTheme };
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.mocked(api.getSettings).mockReset().mockResolvedValue(saved);
    vi.mocked(api.patchSettings).mockReset().mockResolvedValue(saved);
    vi.mocked(api.testHermesSettings).mockReset();
    vi.mocked(api.importSettingsData).mockReset();
  });

  it("shows saved Hermes and data settings without exposing the key", async () => {
    renderSettings();
    expect(await screen.findByLabelText("Hermes URL")).toHaveValue("http://hermes:8642");
    expect(screen.getByLabelText("Profile")).toHaveValue("creater");
    const key = screen.getByLabelText("API key");
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveValue("");
    expect(key).toHaveAttribute("placeholder", expect.stringMatching(/saved/i));
    expect(screen.getByText("/data/active")).toBeInTheDocument();
    expect(screen.getByText(/default: \/data/i)).toBeInTheDocument();
  });

  it("saves Hermes changes and omits a blank key so the saved key stays", async () => {
    vi.mocked(api.patchSettings).mockResolvedValue({
      ...saved,
      hermes: { url: "http://new-hermes:9000", profile: "other", key_set: true },
    });
    renderSettings();
    const url = await screen.findByLabelText("Hermes URL");
    fireEvent.change(url, { target: { value: "http://new-hermes:9000" } });
    fireEvent.change(screen.getByLabelText("Profile"), { target: { value: "other" } });
    fireEvent.click(screen.getByRole("button", { name: /save hermes/i }));
    await waitFor(() =>
      expect(api.patchSettings).toHaveBeenCalledWith({
        hermes: { url: "http://new-hermes:9000", profile: "other" },
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(/saved/i);

    fireEvent.change(screen.getByLabelText("API key"), { target: { value: "new-secret" } });
    fireEvent.click(screen.getByRole("button", { name: /save hermes/i }));
    await waitFor(() =>
      expect(api.patchSettings).toHaveBeenLastCalledWith({
        hermes: { url: "http://new-hermes:9000", profile: "other", key: "new-secret" },
      }),
    );
    await waitFor(() => expect(screen.getByLabelText("API key")).toHaveValue(""));
  });

  it("tests the connection and reports both availability and errors", async () => {
    vi.mocked(api.testHermesSettings).mockResolvedValueOnce({
      available: true,
      current_model: "model-a",
      current_provider: "provider-a",
      providers: [],
    });
    renderSettings();
    await screen.findByLabelText("Hermes URL");
    fireEvent.click(screen.getByRole("button", { name: /test connection/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/connection works/i);
    expect(api.testHermesSettings).toHaveBeenCalledWith({
      url: "http://hermes:8642",
      profile: "creater",
    });

    vi.mocked(api.testHermesSettings).mockRejectedValueOnce(new Error("Hermes is not reachable."));
    fireEvent.click(screen.getByRole("button", { name: /test connection/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Hermes is not reachable.");
  });

  it("switches, imports, and exports data", async () => {
    vi.mocked(api.patchSettings).mockResolvedValue({
      ...saved,
      data: { path: "/data/switched", default_path: "/data" },
    });
    renderSettings();
    await screen.findByLabelText("Hermes URL");

    const exportLink = screen.getByRole("link", { name: /export data/i });
    expect(exportLink).toHaveAttribute("href", "/api/settings/data/export");
    expect(exportLink).toHaveAttribute("download");

    fireEvent.change(screen.getByLabelText("Switch to data folder"), {
      target: { value: "/data/switched" },
    });
    fireEvent.click(screen.getByRole("button", { name: /switch folder/i }));
    await waitFor(() =>
      expect(api.patchSettings).toHaveBeenCalledWith({ data: { path: "/data/switched" } }),
    );
    expect(await screen.findByText("/data/switched")).toBeInTheDocument();

    const imported = { ...saved, data: { path: "/data/imported", default_path: "/data" } };
    vi.mocked(api.importSettingsData).mockResolvedValue(imported);
    const file = new File(["zip"], "backup.zip", { type: "application/zip" });
    fireEvent.change(screen.getByLabelText("Import data archive"), {
      target: { files: [file] },
    });
    await waitFor(() => expect(api.importSettingsData).toHaveBeenCalledWith(file));
    expect(await screen.findByText("/data/imported")).toBeInTheDocument();
  });

  it("returns to the landing page and switches theme", async () => {
    const { onBack, onToggleTheme } = renderSettings();
    await screen.findByLabelText("Hermes URL");
    fireEvent.click(screen.getByRole("button", { name: /switch to light theme/i }));
    expect(onToggleTheme).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(onBack).toHaveBeenCalled();
  });
});
