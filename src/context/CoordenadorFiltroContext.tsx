import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from './AuthContext';

export interface Coordenador {
  id: string;
  nome: string;
  uts: string[];
}

/** Valor do filtro para as UTs que não estão com nenhum coordenador */
export const SEM_COORD = 'sem';

const CHAVE = 'filtro-coordenador';

interface CoordenadorFiltroContextType {
  /** Coordenadores e UTs de cada um (vazio para coordenador) */
  coordenadores: Coordenador[];
  /** id do coordenador escolhido, SEM_COORD, ou null para todos */
  coord: string | null;
  setCoord: (c: string | null) => void;
  /** null quando não há filtro; senão diz se a UT entra */
  filtroUt: ((codigo: string) => boolean) | null;
}

const Ctx = createContext<CoordenadorFiltroContextType | undefined>(undefined);

/**
 * Filtro de coordenador do admin e do gerente, o mesmo no Fechamento e no Balancete:
 * escolher um coordenador numa tela já vale na outra.
 */
export const CoordenadorFiltroProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { veTudo } = useAuth();
  const [coordenadores, setCoordenadores] = useState<Coordenador[]>([]);
  const [escolhido, setEscolhido] = useState<string | null>(() => sessionStorage.getItem(CHAVE));

  useEffect(() => {
    if (!veTudo) {
      setCoordenadores([]);
      return;
    }
    let cancelado = false;
    Promise.all([
      supabase.from('perfis').select('user_id, nome').eq('papel', 'coordenador').order('nome'),
      supabase.from('coordenador_uts').select('user_id, ut_codigo'),
    ]).then(([{ data: ps }, { data: us }]) => {
      if (cancelado) return;
      setCoordenadores(
        (ps ?? []).map((p) => ({
          id: p.user_id,
          nome: p.nome || 'Sem nome',
          uts: (us ?? []).filter((u) => u.user_id === p.user_id).map((u) => u.ut_codigo),
        }))
      );
    });
    return () => {
      cancelado = true;
    };
  }, [veTudo]);

  const setCoord = useCallback((c: string | null) => {
    setEscolhido(c);
    if (c) sessionStorage.setItem(CHAVE, c);
    else sessionStorage.removeItem(CHAVE);
  }, []);

  // Só vale um coordenador que existe (ou "sem coordenador")
  const coord = escolhido === SEM_COORD || coordenadores.some((c) => c.id === escolhido) ? escolhido : null;

  const filtroUt = useMemo(() => {
    if (!coord) return null;
    if (coord === SEM_COORD) {
      const comCoord = new Set(coordenadores.flatMap((c) => c.uts));
      return (codigo: string) => !comCoord.has(codigo);
    }
    const uts = new Set(coordenadores.find((c) => c.id === coord)?.uts ?? []);
    return (codigo: string) => uts.has(codigo);
  }, [coord, coordenadores]);

  return <Ctx.Provider value={{ coordenadores, coord, setCoord, filtroUt }}>{children}</Ctx.Provider>;
};

export const useCoordenadorFiltro = (): CoordenadorFiltroContextType => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCoordenadorFiltro deve ser usado dentro de um CoordenadorFiltroProvider');
  return ctx;
};

/** Select de coordenador; só aparece para admin e gerente, quando há coordenadores cadastrados */
export const FiltroCoordenador: React.FC<{ className?: string; onTrocar?: () => void }> = ({ className = '', onTrocar }) => {
  const { coordenadores, coord, setCoord } = useCoordenadorFiltro();
  if (coordenadores.length === 0) return null;
  return (
    <label className={`block ${className}`}>
      <span className="text-xs font-semibold text-muted-foreground">Coordenador</span>
      <select
        value={coord ?? ''}
        onChange={(e) => {
          setCoord(e.target.value || null);
          onTrocar?.();
        }}
        className="mt-1 block w-full h-11 px-3 rounded-xl border border-input bg-background text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <option value="">Todos</option>
        {coordenadores.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome} ({c.uts.length} {c.uts.length === 1 ? 'UT' : 'UTs'})
          </option>
        ))}
        <option value={SEM_COORD}>Sem coordenador</option>
      </select>
    </label>
  );
};
