/*
 * Balancetes SIG+ → Medição Manserv Regional
 *
 * Carregado pelo atalho "Balancetes SIG+" (tela /importar-sig do sistema) e
 * executado dentro do SIG+ (web.manserv.com.br), com a sessão de quem já está
 * logado lá. Nenhuma senha passa por aqui.
 *
 * Para cada UT da lista do filtro do SIG+: escolhe a UT no filtro, lê o
 * balancete (a tabela #balxls, a mesma que o botão "Copiar" leva para o Excel)
 * e manda tudo para a janela do sistema que o atalho abriu. No fim, volta o
 * filtro para a UT que estava escolhida.
 */
(function () {
  'use strict';

  var VERSAO = 1;
  var script = document.currentScript;
  var APP = script ? new URL(script.src).origin : '';
  var BASE = '/sigx/';

  if (!/(^|\.)manserv\.com\.br$/.test(location.hostname) || location.pathname.indexOf(BASE) !== 0) {
    alert('Abra o SIG+ (web.manserv.com.br), entre com seu login e clique no atalho de novo.');
    return;
  }
  if (window.__sigBalancetesRodando) {
    alert('Os balancetes já estão sendo lidos. Aguarde terminar.');
    return;
  }
  window.__sigBalancetesRodando = true;

  var janela = window.__sigJanela && !window.__sigJanela.closed ? window.__sigJanela : null;
  var estado = { feito: 0, total: 0, ut: '', periodo: '', dados: null, erro: '', appPronto: false, entregue: false };

  /* ── Aviso na tela do SIG+ ── */

  var caixa = document.createElement('div');
  caixa.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:Arial,Helvetica,sans-serif');
  caixa.innerHTML =
    '<div style="background:#fff;color:#222;border-radius:14px;padding:26px 30px;width:440px;max-width:92vw;box-shadow:0 12px 40px rgba(0,0,0,.35)">' +
    '<div style="font-size:19px;font-weight:bold;margin-bottom:6px">Balancetes do SIG+</div>' +
    '<div data-txt style="font-size:14px;line-height:1.45;min-height:40px">Lendo a lista de UTs…</div>' +
    '<div style="height:8px;background:#eee;border-radius:6px;margin:14px 0 6px;overflow:hidden"><div data-barra style="height:100%;width:0;background:#E8562A;transition:width .2s"></div></div>' +
    '<div data-sub style="font-size:12px;color:#666">Não mexa no SIG+ enquanto os balancetes são lidos.</div>' +
    '<div style="text-align:right;margin-top:16px"><button data-fechar style="display:none;border:0;background:#E8562A;color:#fff;font-weight:bold;padding:9px 18px;border-radius:9px;cursor:pointer">Fechar</button></div>' +
    '</div>';
  document.body.appendChild(caixa);
  var elTxt = caixa.querySelector('[data-txt]');
  var elBarra = caixa.querySelector('[data-barra]');
  var elSub = caixa.querySelector('[data-sub]');
  var elFechar = caixa.querySelector('[data-fechar]');
  elFechar.onclick = function () {
    // Recarrega para o filtro do SIG+ mostrar de novo a UT que estava escolhida
    location.reload();
  };

  function mostrar(txt, sub) {
    elTxt.textContent = txt;
    if (sub !== undefined) elSub.textContent = sub;
    elBarra.style.width = estado.total ? Math.round((estado.feito / estado.total) * 100) + '%' : '0';
  }

  function terminar(txt, sub) {
    mostrar(txt, sub);
    elFechar.style.display = 'inline-block';
    window.__sigBalancetesRodando = false;
  }

  /* ── Conversa com a janela do sistema ── */

  function enviar(msg) {
    if (!janela || janela.closed) return;
    msg.fonte = 'sig-balancetes';
    try {
      janela.postMessage(msg, APP);
    } catch (e) {
      /* janela ainda carregando: o sistema pede de novo quando estiver pronto */
    }
  }

  function sincronizar() {
    if (!estado.appPronto) return;
    if (estado.dados) enviar({ tipo: 'dados', dados: estado.dados });
    else if (estado.erro) enviar({ tipo: 'erro', mensagem: estado.erro });
    else enviar({ tipo: 'progresso', feito: estado.feito, total: estado.total, ut: estado.ut, periodo: estado.periodo });
  }

  window.addEventListener('message', function (ev) {
    if (ev.origin !== APP || !ev.data || ev.data.fonte !== 'importar-sig') return;
    if (!janela && ev.source) janela = ev.source;
    if (ev.data.tipo === 'pronto') {
      estado.appPronto = true;
      sincronizar();
    } else if (ev.data.tipo === 'recebido' && !estado.entregue) {
      estado.entregue = true;
      terminar(
        'Pronto: ' + estado.dados.uts.length + ' balancetes enviados para o sistema.',
        'Confira e publique na janela do sistema. Pode fechar este aviso.'
      );
    }
  });

  /* ── SIG+ ── */

  function texto(url, opcoes) {
    var o = opcoes || {};
    o.credentials = 'include';
    return fetch(url, o).then(function (r) {
      if (!r.ok) throw new Error('o SIG+ respondeu ' + r.status);
      return r.text();
    });
  }

  function html(t) {
    return new DOMParser().parseFromString(t, 'text/html');
  }

  /** UTs e mês do filtro do topo, e a UT que está escolhida agora */
  function lerFiltro() {
    return texto(BASE + 'core/barra_filtro.php?ambiente=sigmais').then(function (t) {
      var sel = html(t).getElementById('m00nivel5');
      if (!sel) throw new Error('não achei a lista de UTs do filtro do SIG+. A sessão pode ter expirado: entre de novo no SIG+.');
      var uts = [];
      var escolhida = null;
      [].forEach.call(sel.options, function (op) {
        var m = op.value.match(/^5_(\d\.\d{2}\.\d{4}\.\d{3})$/);
        if (op.hasAttribute('selected')) escolhida = { valor: op.value, texto: op.textContent };
        if (m) uts.push({ codigo: m[1], valor: op.value, texto: op.textContent });
      });
      var p = t.match(/datepicker\("update",\s*"(\d{2})\/(\d{4})"\)/);
      return { uts: uts, escolhida: escolhida, periodo: p ? p[2] + '-' + p[1] : '' };
    });
  }

  function escolher(op) {
    var corpo = new URLSearchParams();
    corpo.set('ambiente', 'sigmais');
    corpo.set('cod', 'm00nivel5');
    corpo.set('codsel', op.valor);
    corpo.set('codselx', op.texto);
    return texto(BASE + 'core/barra_filtro.php', { method: 'POST', body: corpo });
  }

  /** Balancete da UT escolhida no filtro: a tabela do "Copiar" */
  function lerBalancete(codigo) {
    return texto(BASE + 'apps/old/quadrom29bal.php?ambiente=sigmais&x=0').then(function (t) {
      var ut = (t.match(/var utxx="([^"]*)"/) || [])[1];
      if (ut !== codigo) throw new Error('o SIG+ devolveu o balancete de ' + (ut || 'outra UT'));
      var box = html(t).getElementById('balxls');
      if (!box) throw new Error('a tela de balancete do SIG+ não veio no formato esperado');
      var linhas = [].map
        .call(box.querySelectorAll('tr'), function (tr) {
          return [].map.call(tr.children, function (c) {
            return c.textContent.replace(/\s+/g, ' ').trim();
          });
        })
        .filter(function (l) {
          return l.some(Boolean);
        });
      if (linhas.length < 5) throw new Error('o balancete veio vazio');
      return { linhas: linhas, plano: ((t.match(/Contas:\s*([^<]+)</) || [])[1] || '').trim() };
    });
  }

  function esperar(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
    });
  }

  function baixarArquivo() {
    var blob = new Blob([JSON.stringify(estado.dados)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'balancetes-sig-' + (estado.periodo || 'mes') + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function rodar() {
    var filtro = await lerFiltro();
    if (!filtro.uts.length) throw new Error('a lista de UTs do filtro do SIG+ está vazia.');
    estado.total = filtro.uts.length;
    estado.periodo = filtro.periodo;
    var uts = [];
    try {
      for (var i = 0; i < filtro.uts.length; i++) {
        var op = filtro.uts[i];
        var nome = op.texto.replace(/^[\s.]+/, '').replace(op.codigo, '').replace(/^\s*-\s*/, '').trim();
        estado.ut = nome;
        mostrar('Lendo ' + (i + 1) + ' de ' + estado.total + ': ' + nome);
        sincronizar();
        try {
          await escolher(op);
          var b = await lerBalancete(op.codigo);
          uts.push({ codigo: op.codigo, nome: nome, plano: b.plano, linhas: b.linhas });
        } catch (e) {
          uts.push({ codigo: op.codigo, nome: nome, erro: e && e.message ? e.message : String(e) });
        }
        estado.feito = i + 1;
        await esperar(150);
      }
    } finally {
      // Volta o filtro para a UT que estava escolhida antes
      if (filtro.escolhida) await escolher(filtro.escolhida).catch(function () {});
    }
    estado.dados = { versao: VERSAO, periodo: filtro.periodo, geradoEm: new Date().toISOString(), uts: uts };
    var falhas = uts.filter(function (u) {
      return u.erro;
    }).length;
    var resumo = uts.length - falhas + ' de ' + uts.length + ' balancetes lidos' + (falhas ? ' (' + falhas + ' com erro)' : '') + '.';

    if (janela && !janela.closed) {
      mostrar(resumo + ' Enviando para o sistema…', 'Se o sistema pedir login, entre na janela dele.');
      sincronizar();
      // Sem resposta do sistema em 90 segundos, salva um arquivo para importar à mão
      await esperar(90000);
      if (!estado.entregue) {
        baixarArquivo();
        terminar(resumo + ' O sistema não respondeu, então salvei um arquivo.', 'No sistema, abra Balancete > Puxar do SIG+ e escolha o arquivo baixado.');
      }
    } else {
      baixarArquivo();
      terminar(resumo + ' Salvei um arquivo com todos eles.', 'No sistema, abra Balancete > Puxar do SIG+ e escolha o arquivo baixado.');
    }
  }

  rodar().catch(function (e) {
    estado.erro = e && e.message ? e.message : String(e);
    sincronizar();
    terminar('Não consegui ler os balancetes: ' + estado.erro, '');
  });
})();
