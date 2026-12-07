-- Perfil gerente: vê tudo o que o admin vê (todas as UTs no fechamento,
-- no balancete e nos rascunhos), filtra por coordenador e edita o rascunho
-- e a justificativa. Não importa planilhas (fechamento nem balancete) e não
-- usa o agente de IA: isso continua só com o admin.
-- Depende das migrações 20261202000000 e 20261207000000. Pode rodar mais de uma vez.

alter table public.perfis drop constraint if exists perfis_papel_check;
alter table public.perfis add constraint perfis_papel_check check (papel in ('admin', 'gerente', 'coordenador'));

-- Admin ou gerente: enxerga todas as UTs
create or replace function public.ve_tudo()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from perfis where user_id = auth.uid() and papel in ('admin', 'gerente'));
$$;

revoke all on function public.ve_tudo() from public, anon;
grant execute on function public.ve_tudo() to authenticated;

/* ────────── Perfis (para o filtro de coordenador) ────────── */

drop policy if exists "perfis_leitura" on public.perfis;
create policy "perfis_leitura" on public.perfis
  for select to authenticated using (user_id = auth.uid() or public.ve_tudo());

drop policy if exists "coordenador_uts_leitura" on public.coordenador_uts;
create policy "coordenador_uts_leitura" on public.coordenador_uts
  for select to authenticated using (user_id = auth.uid() or public.ve_tudo());

/* ────────── Fechamento: leitura de todas as UTs e edição da justificativa ────────── */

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

  if not public.ve_tudo() then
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

  if not public.ve_tudo()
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

/* ────────── Balancete: gerente lê tudo; importar e remover seguem com admin e coordenador da UT ────────── */

drop policy if exists "balancete_leitura" on public.balancete_ut;
create policy "balancete_leitura" on public.balancete_ut
  for select to authenticated using (public.ve_tudo() or ut_codigo = any (public.minhas_uts()));

/* ────────── Rascunho da justificativa: gerente lê e salva ────────── */

drop policy if exists "rascunho_leitura" on public.justificativa_rascunho;
create policy "rascunho_leitura" on public.justificativa_rascunho
  for select to authenticated using (public.ve_tudo() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_insert" on public.justificativa_rascunho;
create policy "rascunho_insert" on public.justificativa_rascunho
  for insert to authenticated with check (public.ve_tudo() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_update" on public.justificativa_rascunho;
create policy "rascunho_update" on public.justificativa_rascunho
  for update to authenticated
  using (public.ve_tudo() or ut_codigo = any (public.minhas_uts()))
  with check (public.ve_tudo() or ut_codigo = any (public.minhas_uts()));

drop policy if exists "rascunho_delete" on public.justificativa_rascunho;
create policy "rascunho_delete" on public.justificativa_rascunho
  for delete to authenticated using (public.ve_tudo() or ut_codigo = any (public.minhas_uts()));
