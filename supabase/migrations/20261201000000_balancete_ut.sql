-- Balancete por UT e mês (detalhe conta a conta do Orç x Real).
-- Uma linha por (UT, mês); importar de novo a mesma UT/mês substitui a anterior.
-- Leitura pública (página Balancete sem login); escrita só de usuários logados.

create table if not exists public.balancete_ut (
  ut_codigo  text        not null,  -- ex.: 9.02.0384.020
  mes        text        not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),  -- AAAA-MM
  ut_nome    text        not null default '',
  payload    jsonb       not null,  -- { tipo: 'balancete', versao: 1, linhas: [...] }
  updated_at timestamptz not null default now(),
  primary key (ut_codigo, mes)
);

comment on table public.balancete_ut is
  'Balancete (Orç x Radar x Real, mês e acumulado) de uma UT em um mês.';

alter table public.balancete_ut enable row level security;

drop policy if exists "balancete_leitura_publica" on public.balancete_ut;
create policy "balancete_leitura_publica"
  on public.balancete_ut for select
  to anon, authenticated
  using (true);

drop policy if exists "balancete_insert_autenticado" on public.balancete_ut;
create policy "balancete_insert_autenticado"
  on public.balancete_ut for insert
  to authenticated
  with check (true);

drop policy if exists "balancete_update_autenticado" on public.balancete_ut;
create policy "balancete_update_autenticado"
  on public.balancete_ut for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "balancete_delete_autenticado" on public.balancete_ut;
create policy "balancete_delete_autenticado"
  on public.balancete_ut for delete
  to authenticated
  using (true);
