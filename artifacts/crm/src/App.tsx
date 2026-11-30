import { ComponentType } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import { AuthGuard } from "@/components/auth/AuthGuard";
import { AppLayout } from "@/components/layout/AppLayout";
import { AuthProvider } from "@/contexts/AuthContext";

import Login from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import Kurslar from "@/pages/kurslar";
import Oqituvchilar from "@/pages/oqituvchilar";
import Oquvchilar from "@/pages/oquvchilar";
import OquvchiProfil from "@/pages/oquvchi-profil";
import Davomad from "@/pages/davomad";
import Tolovlar from "@/pages/tolovlar";
import Xarajatlar from "@/pages/xarajatlar";
import Hisobotlar from "@/pages/hisobotlar";
import Sertifikatlar from "@/pages/sertifikatlar";
import Sozlanmalar from "@/pages/sozlanmalar";
import Guruhlar from "@/pages/guruhlar";
import Imtihonlar from "@/pages/imtihonlar";
import Jadval from "@/pages/jadval";
import Foydalanuvchilar from "@/pages/foydalanuvchilar";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ component: Component }: { component: ComponentType }) {
  return (
    <AuthGuard>
      <AppLayout>
        <Component />
      </AppLayout>
    </AuthGuard>
  );
}

function Router() {
  return (
    <Switch>
      <Route path="/login" component={Login} />

      <Route path="/" component={() => <ProtectedRoute component={Dashboard} />} />
      <Route path="/dashboard" component={() => <ProtectedRoute component={Dashboard} />} />
      <Route path="/kurslar" component={() => <ProtectedRoute component={Kurslar} />} />
      <Route path="/oqituvchilar" component={() => <ProtectedRoute component={Oqituvchilar} />} />
      <Route path="/oquvchilar" component={() => <ProtectedRoute component={Oquvchilar} />} />
      <Route path="/oquvchilar/:id" component={() => <ProtectedRoute component={OquvchiProfil} />} />
      <Route path="/davomad" component={() => <ProtectedRoute component={Davomad} />} />
      <Route path="/tolovlar" component={() => <ProtectedRoute component={Tolovlar} />} />
      <Route path="/xarajatlar" component={() => <ProtectedRoute component={Xarajatlar} />} />
      <Route path="/hisobotlar" component={() => <ProtectedRoute component={Hisobotlar} />} />
      <Route path="/sertifikatlar" component={() => <ProtectedRoute component={Sertifikatlar} />} />
      <Route path="/sozlanmalar" component={() => <ProtectedRoute component={Sozlanmalar} />} />
      <Route path="/guruhlar" component={() => <ProtectedRoute component={Guruhlar} />} />
      <Route path="/imtihonlar" component={() => <ProtectedRoute component={Imtihonlar} />} />
      <Route path="/jadval" component={() => <ProtectedRoute component={Jadval} />} />
      <Route path="/foydalanuvchilar" component={() => <ProtectedRoute component={Foydalanuvchilar} />} />

      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <AuthProvider>
            <Router />
          </AuthProvider>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
