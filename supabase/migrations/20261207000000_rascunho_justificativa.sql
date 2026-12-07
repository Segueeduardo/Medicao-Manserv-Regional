-- Rascunho da justificativa de cada UT no mês, escrito na tela do Balancete.
-- Admin e coordenador da UT leem e salvam o mesmo rascunho; só o admin
-- envia o texto para o fechamento (pela função atualizar_justificativa).
-- Depende de eh_admin() e minhas_uts() (migração 20261202000000).

create table if not exists public.justificativa_rascunho (
  ut_codigo        text        not null,
  mes              text        not null check (mes ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  texto            text        not null default '' check (length(texto) <= 4000),
  -- O que o coordenador sabe da operação; vai junto para o agente que escreve o rascunho
  contexto         text        not null default '' check (length(contexto) <= 4000),
  atualizado_por   uuid        references auth.users (id) on delete set null default auth.uid(),
  atualizado_nome  text        not null default '',
  updated_at       timestamptz not null default now(),
  primary key (ut_codigo, mes)
);

alter table public.justificativa_rascunho enable row level security;

drop policy if exists "rascunho_leitura" on public.justificativa_rascunho;
create policy "rascunho_leitura" on public.justificativa_rascunho
  for select to authenticated using (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_insert" on public.justificativa_rascunho;
create policy "rascunho_insert" on public.justificativa_rascunho
  for insert to authenticated with check (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_update" on public.justificativa_rascunho;
create policy "rascunho_update" on public.justificativa_rascunho
  for update to authenticated
  using (public.eh_admin() or ut_codigo = any (public.minhas_uts()))
  with check (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_delete" on public.justificativa_rascunho;
create policy "rascunho_delete" on public.justificativa_rascunho
  for delete to authenticated using (public.eh_admin() or ut_codigo = any (public.minhas_uts()));

-- Quem salvou por último: sempre o usuário logado, com o nome do perfil
create or replace function public.rascunho_autor()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.atualizado_por := auth.uid();
  new.atualizado_nome := coalesce((select nome from perfis where user_id = auth.uid()), '');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists rascunho_autor on public.justificativa_rascunho;
create trigger rascunho_autor
  before insert or update on public.justificativa_rascunho
  for each row execute function public.rascunho_autor();
