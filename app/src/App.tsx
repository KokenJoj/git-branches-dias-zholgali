import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/Shell";
import { LogoMark, PhoneFrame } from "./components/ui";
import { AlertsScreen } from "./screens/alerts";
import { PairScreen, SignIn, SignUp, Welcome } from "./screens/auth";
import { Controls, RulesScreen } from "./screens/controls";
import { HistoryScreen } from "./screens/history";
import { Dashboard, SensorScreen } from "./screens/home";
import { CalendarScreen, CropDetail, DiaryScreen, HarvestScreen, PlantsHome, RemindersScreen } from "./screens/plants";
import { SettingsScreen } from "./screens/settings";
import { useSession } from "./store/useStore";

/** Shown for a moment while Firebase restores the saved login, so the app never flashes the sign-in screen. */
function Starting() {
  return (
    <PhoneFrame>
      <div className="grid flex-1 place-items-center">
        <div className="grid justify-items-center gap-4">
          <LogoMark />
          <p className="text-[13px] font-semibold text-muted">Opening your greenhouse…</p>
        </div>
      </div>
    </PhoneFrame>
  );
}

function WhenReady({ children }: { children: ReactNode }) {
  const { ready } = useSession();
  return ready ? <>{children}</> : <Starting />;
}

function RequireAuth() {
  const { user, ready } = useSession();
  if (!ready) return <Starting />;
  if (!user) return <Navigate to="/signin" replace />;
  return <AppShell />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<WhenReady><Welcome /></WhenReady>} />
      <Route path="/signup" element={<WhenReady><SignUp /></WhenReady>} />
      <Route path="/signin" element={<WhenReady><SignIn /></WhenReady>} />
      <Route element={<RequireAuth />}>
        <Route path="/home" element={<Dashboard />} />
        <Route path="/controls" element={<Controls />} />
        <Route path="/history" element={<HistoryScreen />} />
        <Route path="/plants" element={<PlantsHome />} />
        <Route path="/plants/:cropId" element={<CropDetail />} />
        <Route path="/calendar" element={<CalendarScreen />} />
        <Route path="/reminders" element={<RemindersScreen />} />
        <Route path="/harvest" element={<HarvestScreen />} />
        <Route path="/diary" element={<DiaryScreen />} />
        <Route path="/alerts" element={<AlertsScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/sensor/:metric" element={<SensorScreen />} />
        <Route path="/rules" element={<RulesScreen />} />
        <Route path="/pair" element={<PairScreen />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
