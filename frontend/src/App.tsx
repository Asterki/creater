import { useCallback, useEffect, useState } from "react";
import { Home } from "./components/Home";
import { SettingsPage } from "./components/SettingsPage";
import { QuestionsPage } from "./components/QuestionsPage";
import { SearchPage } from "./components/SearchPage";
import { ProjectMode } from "./components/ProjectMode";
import { QuickCaptureDialog } from "./components/QuickCaptureDialog";
import { applyTheme, getInitialTheme, type Theme } from "./theme";

interface ActiveProject {
  mapId: string;
  focusNodeId?: string;
}

type AppView = "home" | "settings" | "questions" | "search";

export default function App() {
  const [active, setActive] = useState<ActiveProject | null>(null);
  const [eventTick, setEventTick] = useState(0);
  const [view, setView] = useState<AppView>("home");
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const source = new EventSource("/api/events");
    const bump = () => setEventTick((tick) => tick + 1);
    source.addEventListener("map_changed", bump);
    source.addEventListener("node_changed", bump);
    source.addEventListener("settings_changed", bump);
    return () => {
      source.removeEventListener("map_changed", bump);
      source.removeEventListener("node_changed", bump);
      source.removeEventListener("settings_changed", bump);
      source.close();
    };
  }, []);

  const openMap = useCallback((mapId: string, focusNodeId?: string) => {
    window.history.pushState({ createrProject: true }, "");
    setActive({ mapId, focusNodeId });
  }, []);

  const exitMap = useCallback(() => {
    setActive(null);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  const handleCaptured = useCallback(
    (mapId: string) => {
      setQuickCaptureOpen(false);
      openMap(mapId);
    },
    [openMap],
  );

  if (active) {
    return (
      <>
        <ProjectMode
          key={active.mapId}
          mapId={active.mapId}
          initialNodeId={active.focusNodeId}
          eventTick={eventTick}
          onExit={exitMap}
          onOpenMap={openMap}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <QuickCaptureDialog
          open={quickCaptureOpen}
          onOpenChange={setQuickCaptureOpen}
          onCreated={handleCaptured}
        />
      </>
    );
  }

  if (view === "settings") {
    return (
      <SettingsPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => setView("home")}
      />
    );
  }

  if (view === "questions") {
    return (
      <QuestionsPage
        onBack={() => setView("home")}
        onOpenQuestion={openMap}
      />
    );
  }

  if (view === "search") {
    return (
      <SearchPage
        onBack={() => setView("home")}
        onOpenResult={openMap}
      />
    );
  }

  return (
    <>
      <Home
        eventTick={eventTick}
        onOpenMap={openMap}
        onOpenSettings={() => setView("settings")}
        onOpenQuestions={() => setView("questions")}
        onOpenSearch={() => setView("search")}
        onOpenCapture={() => setQuickCaptureOpen(true)}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
      <QuickCaptureDialog
        open={quickCaptureOpen}
        onOpenChange={setQuickCaptureOpen}
        onCreated={handleCaptured}
      />
    </>
  );
}
