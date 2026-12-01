-- Acesso por perfil: tudo exige login.
--   admin       → vê e publica tudo (fechamento e balancetes)
--   coordenador → vê só as UTs dele (fechamento e balancete) e importa balancete delas
-- Usuário sem linha em "perfis" não vê nada.

/* ────────── Perfis ────────── */

create table if not exists public.perfis (
  user_id uuid primary key references auth.users (id) on delete cascade,
  papel   text not null check (papel in ('admin', 'coordenador')),
  nome    text not null default ''
);

create table if not exists public.coordenador_uts (
  user_id   uuid not null references public.perfis (user_id) on delete cascade,
  ut_codigo text not null,
  ut_nome   text not null default '',
  primary key (user_id, ut_codigo)
);

create or replace function public.eh_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from perfis where user_id = auth.uid() and papel = 'admin');
$$;

create or replace function public.minhas_uts()
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(ut_codigo), '{}') from coordenador_uts where user_id = auth.uid();
$$;

revoke all on function public.eh_admin() from public, anon;
revoke all on function public.minhas_uts() from public, anon;
grant execute on function public.eh_admin() to authenticated;
grant execute on function public.minhas_uts() to authenticated;

alter table public.perfis enable row level security;
alter table public.coordenador_uts enable row level security;

-- Cada um lê o próprio perfil; admin lê todos. Alterações só pelo SQL Editor.
drop policy if exists "perfis_leitura" on public.perfis;
create policy "perfis_leitura" on public.perfis
  for select to authenticated using (user_id = auth.uid() or public.eh_admin());

drop policy if exists "coordenador_uts_leitura" on public.coordenador_uts;
create policy "coordenador_uts_leitura" on public.coordenador_uts
  for select to authenticated using (user_id = auth.uid() or public.eh_admin());

/* ────────── Fechamento ────────── */

-- A tabela guarda todas as UTs num JSON só: leitura e escrita direta ficam para o admin.
drop policy if exists "fechamento_leitura_publica" on public.fechamento_medicao;
drop policy if exists "fechamento_leitura_admin" on public.fechamento_medicao;
create policy "fechamento_leitura_admin" on public.fechamento_medicao
  for select to authenticated using (public.eh_admin());

drop policy if exists "fechamento_insert_autenticado" on public.fechamento_medicao;
drop policy if exists "fechamento_insert_admin" on public.fechamento_medicao;
create policy "fechamento_insert_admin" on public.fechamento_medicao
  for insert to authenticated with check (public.eh_admin());

drop policy if exists "fechamento_update_autenticado" on public.fechamento_medicao;
drop policy if exists "fechamento_update_admin" on public.fechamento_medicao;
create policy "fechamento_update_admin" on public.fechamento_medicao
  for update to authenticated using (public.eh_admin()) with check (public.eh_admin());

drop policy if exists "fechamento_delete_autenticado" on public.fechamento_medicao;
drop policy if exists "fechamento_delete_admin" on public.fechamento_medicao;
create policy "fechamento_delete_admin" on public.fechamento_medicao
  for delete to authenticated using (public.eh_admin());

-- O dashboard lê por aqui: admin recebe tudo; coordenador, só as UTs dele
-- (sem a linha "* Total" da planilha, que somaria UTs de outros coordenadores).
create or replace function public.fechamento_visivel()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_payload jsonb;
  v_upd     timestamptz;
  v_uts     text[];
  v_meses   jsonb;
begin
  if auth.uid() is null then
    return null;
  end if;

  select payload, updated_at into v_payload, v_upd from fechamento_medicao where id = 1;
  if not found then
    return null;
  end if;

  if not public.eh_admin() then
    v_uts := public.minhas_uts();
    if v_payload->>'tipo' = 'fechamento-historico' then
      select coalesce(jsonb_agg(
               jsonb_set(
                 jsonb_set(m, '{fechamento,uts}', coalesce(
                   (select jsonb_agg(u) from jsonb_array_elements(m #> '{fechamento,uts}') u
                     where u->>'codigo' = any (v_uts)), '[]'::jsonb)),
                 '{fechamento,total}', 'null'::jsonb)
             ), '[]'::jsonb)
        into v_meses
        from jsonb_array_elements(v_payload->'meses') m;
      v_payload := jsonb_set(v_payload, '{meses}', v_meses);
    else
      -- Formato antigo: um único fechamento solto
      v_payload := jsonb_set(
        jsonb_set(v_payload, '{uts}', coalesce(
          (select jsonb_agg(u) from jsonb_array_elements(v_payload->'uts') u
            where u->>'codigo' = any (v_uts)), '[]'::jsonb)),
        '{total}', 'null'::jsonb);
    end if;
  end if;

  return jsonb_build_object('payload', v_payload, 'updated_at', v_upd);
end;
$$;

revoke all on function public.fechamento_visivel() from public, anon;
grant execute on function public.fechamento_visivel() to authenticated;

-- Justificativa: agora exige login; coordenador só edita UT dele.
create or replace function public.atualizar_justificativa(
  p_mes       text,
  p_descricao text,
  p_texto     text
)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payload jsonb;
  v_base    text[];
  v_i       int;
  v_j       int;
  v_agora   timestamptz := now();
  v_texto   text := btrim(coalesce(p_texto, ''));
begin
  if auth.uid() is null then
    raise exception 'Faça login para editar a justificativa.';
  end if;
  if length(v_texto) > 4000 then
    raise exception 'Justificativa muito longa (máximo de 4000 caracteres).';
  end if;

  select payload into v_payload from fechamento_medicao where id = 1 for update;
  if not found then
    raise exception 'Nenhum fechamento publicado.';
  end if;

  if v_payload->>'tipo' = 'fechamento-historico' then
    select ord - 1 into v_i
      from jsonb_array_elements(v_payload->'meses') with ordinality as t(m, ord)
     where m->>'mes' = p_mes
     limit 1;
    if v_i is null then
      raise exception 'Mês % não está publicado.', p_mes;
    end if;
    v_base := array['meses', v_i::text, 'fechamento'];
    v_payload := jsonb_set(
      v_payload,
      array['meses', v_i::text, 'atualizadoEm'],
      to_jsonb(to_char(v_agora at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
    );
  else
    v_base := array[]::text[];
  end if;

  select ord - 1 into v_j
    from jsonb_array_elements(v_payload #> (v_base || array['uts'])) with ordinality as t(u, ord)
   where u->>'descricao' = p_descricao
   limit 1;
  if v_j is null then
    raise exception 'UT não encontrada neste mês.';
  end if;

  if not public.eh_admin()
     and not coalesce((v_payload #> (v_base || array['uts', v_j::text]))->>'codigo' = any (public.minhas_uts()), false) then
    raise exception 'Você não tem acesso a esta UT.';
  end if;

  v_payload := jsonb_set(v_payload, v_base || array['uts', v_j::text, 'justificativa'], to_jsonb(v_texto));

  update fechamento_medicao set payload = v_payload, updated_at = v_agora where id = 1;
  return v_agora;
end;
$$;

revoke all on function public.atualizar_justificativa(text, text, text) from public, anon;
grant execute on function public.atualizar_justificativa(text, text, text) to authenticated;

/* ────────── Balancete ────────── */

drop policy if exists "balancete_leitura_publica" on public.balancete_ut;
drop policy if exists "balancete_leitura" on public.balancete_ut;
create policy "balancete_leitura" on public.balancete_ut
  for select to authenticated using (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "balancete_insert_autenticado" on public.balancete_ut;
drop policy if exists "balancete_insert" on public.balancete_ut;
create policy "balancete_insert" on public.balancete_ut
  for insert to authenticated with check (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "balancete_update_autenticado" on public.balancete_ut;
drop policy if exists "balancete_update" on public.balancete_ut;
create policy "balancete_update" on public.balancete_ut
  for update to authenticated
  using (public.eh_admin() or ut_codigo = any (public.minhas_uts()))
  with check (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "balancete_delete_autenticado" on public.balancete_ut;
drop policy if exists "balancete_delete" on public.balancete_ut;
create policy "balancete_delete" on public.balancete_ut
  for delete to authenticated using (public.eh_admin() or ut_codigo = any (public.minhas_uts()));
