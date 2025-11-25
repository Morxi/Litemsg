import DashboardLayout from "@/components/DashboardLayout";
import { ThemeProvider } from "@/components/theme-provider";
import { CryptoAuthProvider } from "@/context/CryptoAuthContext";
import { SavedMessagesProvider } from "@/hooks/useSavedMessages";
import ApiDocs from "@/pages/ApiDocs";
import Dashboard from "@/pages/Dashboard";
import NatsSettings from "@/pages/NatsSettings";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

function App() {
  return (
    <ThemeProvider defaultTheme="zinc" storageKey="vite-ui-theme">
      <CryptoAuthProvider>
        <SavedMessagesProvider>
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
        </SavedMessagesProvider>
      </CryptoAuthProvider>
    </ThemeProvider>
  );
}

export default App;
