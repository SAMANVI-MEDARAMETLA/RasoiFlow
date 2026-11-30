import React from "react";
import { AppProvider, useAppStore } from "./store/appStore";
import { AppShell } from "./components/AppShell";
import { OverviewPage } from "./modules/overview/OverviewPage";
import { RasoiVoicePage } from "./modules/rasoi-voice/RasoiVoicePage";
import { RasoiKitchenPage } from "./modules/rasoi-kitchen/RasoiKitchenPage";
import { RasoiMenuPage } from "./modules/rasoi-menu/RasoiMenuPage";
import { RasoiIntelligencePage } from "./modules/rasoi-intelligence/RasoiIntelligencePage";

const ActiveModuleView: React.FC = () => {
  const { activeModule } = useAppStore();

  switch (activeModule) {
    case "overview":
      return <OverviewPage />;
    case "rasoi-voice":
      return <RasoiVoicePage />;
    case "rasoi-kitchen":
      return <RasoiKitchenPage />;
    case "rasoi-menu":
      return <RasoiMenuPage />;
    case "rasoi-intelligence":
      return <RasoiIntelligencePage />;
    default:
      return <OverviewPage />;
  }
};

export default function App() {
  return (
    <AppProvider>
      <AppShell>
        <ActiveModuleView />
      </AppShell>
    </AppProvider>
  );
}
