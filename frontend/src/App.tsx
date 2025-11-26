import DashboardLayout from "@/components/DashboardLayout";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { CryptoAuthProvider } from "@/context/CryptoAuthContext";
import ApiDocs from "@/pages/ApiDocs";
import Dashboard from "@/pages/Dashboard";
import NatsSettings from "@/pages/NatsSettings";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import NatsInitializer from "@/components/NatsInitializer";

function App() {
  return (
    <ThemeProvider defaultTheme="zinc" storageKey="vite-ui-theme">
      <CryptoAuthProvider>
        <NatsInitializer />
        <BrowserRouter>
          <Routes>
            <Route element={<DashboardLayout />}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/nats" element={<NatsSettings />} />
            </Route>
            <Route path="/docs" element={<ApiDocs />} />

            {/* Fallback route */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster />
      </CryptoAuthProvider>
    </ThemeProvider>
  );
}

export default App;
