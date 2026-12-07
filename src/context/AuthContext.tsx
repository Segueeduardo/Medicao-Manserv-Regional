import React, { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';

/** gerente vê tudo como o admin, mas não importa planilhas nem usa o agente de IA */
export type Papel = 'admin' | 'gerente' | 'coordenador';

export interface UtCoordenador {
  codigo: string;
  nome: string;
}

export interface Perfil {
  papel: Papel;
  nome: string;
  /** UTs do coordenador (vazio para admin, que vê todas) */
  uts: UtCoordenador[];
}

interface AuthContextType {
  session: Session | null;
  /** null = logado mas sem perfil cadastrado (não vê nada) */
  perfil: Perfil | null;
  carregando: boolean;
  isAdmin: boolean;
  /** Admin ou gerente: enxerga todas as UTs e filtra por coordenador */
  veTudo: boolean;
  sair: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function buscarPerfil(userId: string): Promise<Perfil | null> {
  const [{ data: p }, { data: uts }] = await Promise.all([
    supabase.from('perfis').select('papel, nome').eq('user_id', userId).maybeSingle(),
    supabase.from('coordenador_uts').select('ut_codigo, ut_nome').eq('user_id', userId).order('ut_nome'),
  ]);
  if (!p || !['admin', 'gerente', 'coordenador'].includes(p.papel)) return null;
  return {
    papel: p.papel as Papel,
    nome: p.nome ?? '',
    uts: (uts ?? []).map((u) => ({ codigo: u.ut_codigo, nome: u.ut_nome })),
  };
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);

  const aplicar = useCallback(async (s: Session | null) => {
    setSession(s);
    if (!s) {
      setPerfil(null);
      setCarregando(false);
      return;
    }
    setCarregando(true);
    try {
      setPerfil(await buscarPerfil(s.user.id));
    } catch (err) {
      console.error('Erro ao carregar o perfil:', err);
      setPerfil(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    let userAtual: string | null | undefined;
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      userAtual = s?.user.id ?? null;
      aplicar(s);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evento, s) => {
      // Renovação de token dispara o evento sem trocar de usuário: não recarrega o perfil
      const novo = s?.user.id ?? null;
      if (novo === userAtual) {
        setSession(s);
        return;
      }
      userAtual = novo;
      // Fora do callback: chamar o Supabase aqui dentro trava o cliente
      setTimeout(() => aplicar(s), 0);
    });
    return () => subscription.unsubscribe();
  }, [aplicar]);

  const sair = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  return (
    <AuthContext.Provider value={{ session, perfil, carregando, isAdmin: perfil?.papel === 'admin', veTudo: perfil?.papel === 'admin' || perfil?.papel === 'gerente', sair }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  return ctx;
};
