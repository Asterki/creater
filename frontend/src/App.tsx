import { useCallback, useEffect, useState } from "react";
import { Home } from "./components/Home";
import { SettingsPage } from "./components/SettingsPage";
import { ProjectMode } from "./components/ProjectMode";
import { applyTheme, getInitialTheme, type Theme } from "./theme";

interface ActiveProject {
  mapId: string;
}

export default function App() {
  const [active, setActive] = useState<ActiveProject | null>(null);
  const [eventTick, setEventTick] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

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

  const openMap = useCallback((mapId: string) => {
    window.history.pushState({ createrProject: true }, "");
    setActive({ mapId });
  }, []);

  const exitMap = useCallback(() => {
    setActive(null);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  if (active) {
    return (
      <ProjectMode
        key={active.mapId}
        mapId={active.mapId}
        eventTick={eventTick}
        onExit={exitMap}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (settingsOpen) {
    return (
      <SettingsPage
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => setSettingsOpen(false)}
      />
    );
  }

  return (
    <Home
      eventTick={eventTick}
      onOpenMap={openMap}
      onOpenSettings={() => setSettingsOpen(true)}
      theme={theme}
      onToggleTheme={toggleTheme}
    />
  );
}
