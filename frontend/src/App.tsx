import { useCallback, useEffect, useState } from "react";
import { Home } from "./components/Home";
import { ProjectMode } from "./components/ProjectMode";

interface ActiveProject {
  mapId: string;
  banner: boolean;
}

export default function App() {
  const [active, setActive] = useState<ActiveProject | null>(null);
  const [eventTick, setEventTick] = useState(0);

  useEffect(() => {
    const source = new EventSource("/api/events");
    const bump = () => setEventTick((tick) => tick + 1);
    source.addEventListener("map_changed", bump);
    source.addEventListener("node_changed", bump);
    return () => {
      source.removeEventListener("map_changed", bump);
      source.removeEventListener("node_changed", bump);
      source.close();
    };
  }, []);

  const openMap = useCallback((mapId: string, banner: boolean) => {
    window.history.pushState({ createrProject: true }, "");
    setActive({ mapId, banner });
  }, []);

  const exitMap = useCallback(() => {
    setActive(null);
  }, []);

  if (active) {
    return (
      <ProjectMode
        key={active.mapId}
        mapId={active.mapId}
        showSeedBanner={active.banner}
        eventTick={eventTick}
        onExit={exitMap}
      />
    );
  }

  return <Home eventTick={eventTick} onOpenMap={openMap} />;
}
