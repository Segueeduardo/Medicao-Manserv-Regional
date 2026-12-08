import { BrowserRouter as Router, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Loader2, LogOut, ShieldAlert } from 'lucide-react';
import Home from './pages/Home.tsx';
import Login from './pages/AdminLogin.tsx';
import Admin from './pages/Admin.tsx';
import Balancete from './pages/Balancete.tsx';
import ImportarSig from './pages/ImportarSig.tsx';
import Sidebar from './components/layout/Sidebar.tsx';
import Navbar from './components/layout/Navbar.tsx';
import { FechamentoProvider } from './context/FechamentoContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { CoordenadorFiltroProvider } from './context/CoordenadorFiltroContext.tsx';

const Carregando = () => (
  <div className="flex h-screen items-center justify-center bg-background text-foreground">
    <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
  </div>
);

/** Logado, mas sem perfil cadastrado no banco */
const SemPerfil = () => {
  const { session, sair } = useAuth();
  return (
    <div className="flex h-screen items-center justify-center bg-background text-foreground p-6">
      <div className="max-w-md text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand flex items-center justify-center mx-auto mb-5">
          <ShieldAlert className="w-7 h-7 text-brand-foreground" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight mb-2">Acesso ainda não liberado</h1>
        <p className="text-muted-foreground mb-6">
          O usuário {session?.user.email} entrou, mas ainda não tem perfil de acesso. Peça ao administrador para liberar.
        </p>
        <button
          type="button"
          onClick={sair}
          className="bg-primary text-primary-foreground px-5 py-2.5 rounded-xl font-bold inline-flex items-center gap-2 hover:opacity-90"
        >
          <LogOut className="w-4 h-4" />
          Sair
        </button>
      </div>
    </div>
  );
};

/** Área logada: barra lateral, topo e os dados do fechamento */
const AreaLogada = () => {
  const { session, perfil, carregando } = useAuth();
  const location = useLocation();
  if (carregando) return <Carregando />;
  // Guarda a página pedida para voltar a ela depois do login (ex.: /importar-sig aberta pelo SIG+)
  if (!session) return <Navigate to="/login" replace state={{ voltarPara: location.pathname + location.search }} />;
  if (!perfil) return <SemPerfil />;
  return (
    // key: troca de usuário recarrega os dados do zero
    <FechamentoProvider key={session.user.id}>
      <CoordenadorFiltroProvider>
      <div className="flex h-screen bg-background text-foreground overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <Navbar />
          <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>
      </CoordenadorFiltroProvider>
    </FechamentoProvider>
  );
};

const SoAdmin = ({ children }: { children: ReactNode }) => {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/" replace />;
};

const PaginaLogin = () => {
  const { session, carregando } = useAuth();
  const voltarPara = (useLocation().state as { voltarPara?: string } | null)?.voltarPara ?? '/';
  if (carregando) return <Carregando />;
  return session ? <Navigate to={voltarPara} replace /> : <Login />;
};

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<PaginaLogin />} />
          <Route element={<AreaLogada />}>
            <Route path="/" element={<Home />} />
            <Route path="/balancete" element={<Balancete />} />
            <Route path="/admin" element={<SoAdmin><Admin /></SoAdmin>} />
            <Route path="/importar-sig" element={<SoAdmin><ImportarSig /></SoAdmin>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
