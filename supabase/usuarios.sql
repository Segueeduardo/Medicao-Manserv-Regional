-- Cadastro de perfis. Rode no SQL Editor DEPOIS de criar o usuário em
-- Authentication > Users (o e-mail precisa existir lá). Pode rodar de novo
-- sempre que mudar alguém: atualiza papel, nome e UTs.

-- Administrador
insert into public.perfis (user_id, papel, nome)
select id, 'admin', 'Regis Silva' from auth.users where lower(email) = 'regis.silva@manserv.com'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

-- Gerente: Ewerton Cardoso (vê tudo como o admin; não importa planilhas nem usa o agente de IA)
insert into public.perfis (user_id, papel, nome)
select id, 'gerente', 'Ewerton Cardoso' from auth.users where lower(email) = 'ewerton.cardoso@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

-- Coordenador: Eduardo Domingos
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Eduardo Domingos' from auth.users where lower(email) = 'eduardo.domingos@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'eduardo.domingos@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.01.0456.002', 'SBT - MF-OSASCO-SP'),
   ('9.01.0456.003', 'SBT - MF-SUMARÉ-SP'),
   ('9.02.0384.020', 'JOHNSON & JOHNSON - PROJETOS'),
   ('9.03.0879.000', 'BECOOPER - MAN.PRED-MF-SÃO JOSÉ DOS CAMPOS')
 ) as x(codigo, nome)
 where lower(u.email) = 'eduardo.domingos@manserv.com.br';

-- Coordenadora: Larissa Vieira
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Larissa Vieira' from auth.users where lower(email) = 'larissa.vieira@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'larissa.vieira@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.03.0384.026', 'JOHNSON & JOHNSON-PREDIAL-MF-SJC')
 ) as x(codigo, nome)
 where lower(u.email) = 'larissa.vieira@manserv.com.br';

-- Coordenador: Vagner Teodoro
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Vagner Teodoro' from auth.users where lower(email) = 'vagner.teodoro@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'vagner.teodoro@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.02.0223.006', 'DANFOSS DO BRASIL - MF-GUARATINGUETA'),
   ('9.02.0409.009', 'GERDAU - SERVIÇOS-SÃO JOSÉ DOS CAMPOS'),
   ('9.02.0409.017', 'GERDAU - MAN.PRED-MF-SÃO JOSÉ DOS CAMPOS'),
   ('9.03.0223.007', 'EATON - MAN.PRED-MF-SÃO JOSÉ DOS CAMPOS'),
   ('9.03.0459.001', 'AMSTED MAXION - SERVIÇOS-CRUZEIRO'),
   ('9.03.0721.002', 'ARDAGH - MAN.PRED-MF-JACAREÍ'),
   ('9.03.0721.003', 'ARDAGH - LIMP.PRED-MS-JACAREÍ'),
   ('9.02.0773.000', 'PANASONIC - MAN.PRED-MF-SÃO JOSÉ DOS CAMPOS'),
   ('9.06.0773.001', 'PANASONIC - MAN.PRED-MF-EXTREMA'),
   ('9.03.0874.000', 'SCHLUMBERGER - MAN.PRED-MF-TAUBATÉ'),
   ('9.03.0874.010', 'SCHLUMBERGER - LIMP.PRED-MS-TAUBATÉ'),
   ('9.03.0874.011', 'SCHLUMBERGER - BOMBEIROS-MS-TAUBATÉ')
 ) as x(codigo, nome)
 where lower(u.email) = 'vagner.teodoro@manserv.com.br';

-- Coordenador: Edevaldo Vieira
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Edevaldo Vieira' from auth.users where lower(email) = 'edevaldo.vieira@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'edevaldo.vieira@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.02.0857.000', 'MASTERFOODS - LIMP.CONS.AV-MS-GUARAREMA'),
   ('9.02.0857.001', 'MASTERFOODS - MAN.PRED-MF-GUARAREMA'),
   ('9.02.0569.000', 'ICL - SERVIÇOS-SÃO JOSÉ DOS CAMPOS'),
   ('9.03.0493.010', 'SUZANO - LIMP.CONS.AV-MS-JACAREÍ'),
   ('9.03.0384.014', 'JOHNSON & JOHNSON - USINAGEM-MF-SÃO JOSÉ DOS CAMPOS'),
   ('9.03.0384.032', 'JOHNSON - GESTÃO ALMOX-MF-SÃO JOSÉ DOS CAMPOS')
 ) as x(codigo, nome)
 where lower(u.email) = 'edevaldo.vieira@manserv.com.br';

-- Coordenador: Edilson Xavier
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Edilson Xavier' from auth.users where lower(email) = 'edilson.xavier@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'edilson.xavier@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.01.0776.000', 'CUMMINS - LIMP.PRED-MS-GUARULHOS'),
   ('9.01.0776.001', 'CUMMINS - MAN.PRED-MF-GUARULHOS'),
   ('9.01.0776.003', 'CUMMINS - LIMP.PRED-MS-GUARULHOS II'),
   ('9.01.0776.004', 'CUMMINS - MAN.PRED-MF-GUARULHOS II'),
   ('9.13.0776.009', 'CUMMINS - FULL SERV-MF-CAMPO GRANDE'),
   ('9.13.0776.010', 'CUMMINS - FULL SERV-MF-CUIABÁ')
 ) as x(codigo, nome)
 where lower(u.email) = 'edilson.xavier@manserv.com.br';

-- Coordenadora: Renata Silva (a UT 9.03.0384.012 era do Edevaldo)
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Renata Silva' from auth.users where lower(email) = 'renata.silva@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'renata.silva@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.03.0384.012', 'JOHNSON & JOHNSON - UTILIDADES'),
   ('9.03.0384.031', 'JOHNSON & JOHNSON – LIMPEZA - MF-SJC')
 ) as x(codigo, nome)
 where lower(u.email) = 'renata.silva@manserv.com.br';

-- Coordenador: Roberto Fernandes
insert into public.perfis (user_id, papel, nome)
select id, 'coordenador', 'Roberto Fernandes' from auth.users where lower(email) = 'roberto.fernandes@manserv.com.br'
on conflict (user_id) do update set papel = excluded.papel, nome = excluded.nome;

delete from public.coordenador_uts
 where user_id = (select id from auth.users where lower(email) = 'roberto.fernandes@manserv.com.br');

insert into public.coordenador_uts (user_id, ut_codigo, ut_nome)
select u.id, x.codigo, x.nome
  from auth.users u
 cross join (values
   ('9.01.0384.034', 'JOHNSON & JOHNSON-MF-GUARULHOS')
 ) as x(codigo, nome)
 where lower(u.email) = 'roberto.fernandes@manserv.com.br';

-- Conferência: deve listar o admin, o gerente e os sete coordenadores com as UTs de cada um
select u.email, p.papel, p.nome, c.ut_codigo, c.ut_nome
  from public.perfis p
  join auth.users u on u.id = p.user_id
  left join public.coordenador_uts c on c.user_id = p.user_id
 order by p.papel, u.email, c.ut_codigo;
