import { Moon, Sun, User } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';

const Navbar = () => {
  const { session, perfil } = useAuth();
  const [theme, setTheme] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('theme') || 'light';
    }
    return 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light');
  };

  const nome = perfil?.nome || session?.user.email || '';
  const papel = perfil?.papel === 'admin'
    ? 'Administrador'
    : perfil?.papel === 'gerente'
    ? 'Gerente'
    : `Coordenador · ${perfil?.uts.length ?? 0} ${perfil?.uts.length === 1 ? 'UT' : 'UTs'}`;

  return (
    <header className="h-16 border-b border-border bg-background px-4 md:px-8 flex items-center justify-between sticky top-0 z-10">
      <p className="text-sm font-semibold">Fechamento de medição de faturamento</p>

      <div className="flex items-center gap-4">
        <button
          onClick={toggleTheme}
          className="relative px-4 h-10 rounded-full bg-accent hover:bg-accent/80 flex items-center justify-center gap-2 transition-colors text-foreground"
          title={`Mudar para modo ${theme === 'dark' ? 'claro' : 'escuro'}`}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span className="text-sm font-semibold">{theme === 'dark' ? 'Claro' : 'Escuro'}</span>
        </button>

        <div className="flex items-center gap-3 pl-4 border-l border-border h-8 ml-2">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-semibold leading-tight">{nome}</p>
            <p className="text-xs text-muted-foreground">{papel}</p>
          </div>
          <div className="w-10 h-10 rounded-full bg-ink text-ink-foreground flex items-center justify-center">
            <User className="w-5 h-5" />
          </div>
        </div>
      </div>
    </header>
  );
};

export default Navbar;
