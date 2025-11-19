import DashboardLayout from "@/components/DashboardLayout";
import { CryptoAuthProvider } from "@/context/CryptoAuthContext";
import { ThemeProvider } from "@/components/theme-provider";
import Dashboard from "@/pages/Dashboard";
import NatsSettings from "@/pages/NatsSettings";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

function App() {
  return (
    <ThemeProvider defaultTheme="light" storageKey="vite-ui-theme">
      <CryptoAuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<DashboardLayout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/nats" element={<NatsSettings />} />
            </Route>

            {/* Fallback route */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </CryptoAuthProvider>
    </ThemeProvider>
  );
}

export default App;
