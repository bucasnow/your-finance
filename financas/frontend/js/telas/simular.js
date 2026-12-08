// Simular compra: "tenho X na conta, posso comprar isto?". Projeta o saldo dos próximos 12 meses
// sem e com a compra, usando o que já está certo (fixos, parcelas, faturas em aberto) e as médias
// dos últimos meses. A conta é toda aqui, para responder na hora a cada mudança.
import { api } from '../api.js';
import { linhasChart, destroyCharts } from '../charts.js';
import { icon } from '../icons.js';
import { brl, esc, mascaraValor, mesCurto, money, parseBRL, pct } from '../utils.js';

const PARCELAS = [1, 2, 3, 4, 5, 6, 8, 10, 12];
const GUARDADO = 'fin-simulacao';

const ler = () => { try { return JSON.parse(localStorage.getItem(GUARDADO) || '{}'); } catch { return {}; } };
const gravar = (v) => { try { localStorage.setItem(GUARDADO, JSON.stringify(v)); } catch { /* sem armazenamento */ } };

/** Quanto da compra sai da conta em cada mês (índice 0 = este mês). */
export function distribuir(valor, forma, parcelas, inicio) {
  const por = Array(12).fill(0);
  if (!valor) return por;
  if (forma === 'vista') { por[inicio] = valor; return por; }
  const n = Math.max(1, parcelas);
  for (let i = 0; i < n; i++) {
    const k = inicio + 1 + i;   // no cartão, a 1ª parcela vem na próxima fatura
    if (k < 12) por[k] += valor / n;
  }
  return por;
}

/** Saldo no fim de cada mês. `p` = números da pessoa; `compra` = valor por mês (ou null). */
export function projetar(b, p, compra) {
  let saldo = p.saldo;
  return b.meses.map((m, i) => {
    const frac = i === 0 ? b.dias_restantes / b.dias_mes : 1;
    const entra = (p.rendaEditada ? p.renda * frac : m.entradas_fixas + b.renda_extra_media * frac) + m.entradas_agendadas;
    const fixo = p.fixoEditado ? p.fixo * frac : m.saidas_fixas;
    const variavel = p.variavel * frac;
    const compromissos = m.parcelas + m.faturas + m.agendados;
    const c = compra ? compra[i] : 0;
    saldo += entra - fixo - variavel - compromissos - c;
    return { mes: m.mes, entra, fixo, variavel, compromissos, compra: c, saldo };
  });
}

const menor = (linhas) => linhas.reduce((a, l) => (l.saldo < a.saldo ? l : a), linhas[0]);

function cabe(b, p, compra) {
  return menor(projetar(b, p, compra)).saldo >= p.reserva - 0.005;
}

export async function render(el, ctx) {
  const b = await api.simulacao();
  if (!ctx.atual()) return;
  const g = ler();
  const rendaPadrao = Math.round((b.renda_fixa + b.renda_extra_media) * 100) / 100;
  const meses = b.meses.map((m) => m.mes);
  const comprometido = b.meses.reduce((s, m) => s + m.parcelas + m.faturas + m.agendados, 0);
  const base = b.meses_historico.length
    ? `média de ${b.meses_historico.map(mesCurto).join(', ')}`
    : 'sem histórico ainda: preencha à mão';

  el.innerHTML = `
    <header class="page-head">
      <div>
        <h1 class="page-title">Simular compra</h1>
        <p class="saudacao-sub">Veja se cabe no bolso antes de comprar: como fica seu saldo por dia, por mês e em 1 ano.</p>
      </div>
    </header>

    <div class="sim-grade">
        <section class="card sim-compra">
          <h2 class="card-title">A compra</h2>
          <label class="field"><span class="field-label">Quanto você tem na conta hoje</span>
            <div class="amount pequeno"><span>R$</span><input id="sm-saldo" type="text" inputmode="numeric" placeholder="Ex.: 10.000,00" autocomplete="off"></div></label>
          <label class="field"><span class="field-label">O que você quer comprar</span>
            <input class="input" id="sm-nome" type="text" maxlength="60" placeholder="Ex.: notebook novo" value="${esc(g.nome || '')}"></label>
          <label class="field"><span class="field-label">Valor total</span>
            <div class="amount"><span>R$</span><input id="sm-valor" type="text" inputmode="numeric" placeholder="0,00" autocomplete="off"></div></label>
          <div class="field"><span class="field-label">Como vai pagar</span>
            <div class="seg" id="sm-forma" role="radiogroup">
              <button type="button" role="radio" data-v="vista">À vista (Pix/débito)</button>
              <button type="button" role="radio" data-v="cartao">No cartão</button>
            </div></div>
          <div class="field" id="sm-parcelas-campo"><span class="field-label">Parcelas <span class="muted">· a 1ª vem na próxima fatura</span></span>
            <div class="opt-row" id="sm-parcelas">
              ${PARCELAS.map((n) => `<button type="button" class="chip" data-v="${n}">${n}x</button>`).join('')}
            </div></div>
          <label class="field"><span class="field-label">Quando</span>
            <select class="input" id="sm-quando">
              ${meses.map((m, i) => `<option value="${i}">${i === 0 ? 'Agora (este mês)' : `Em ${mesCurto(m)}`}</option>`).join('')}
            </select></label>
        </section>

        <div class="sim-resultado" id="sm-resultado" aria-live="polite"></div>

        <section class="card sim-situacao">
          <div class="card-head">
            <h2 class="card-title">Seus números por mês</h2>
            <button type="button" class="btn btn-ghost btn-compacto" id="sm-restaurar">Usar números da conta</button>
          </div>
          <div class="dois">
            <label class="field"><span class="field-label">Renda por mês</span>
              <div class="amount pequeno"><span>R$</span><input id="sm-renda" type="text" inputmode="numeric" autocomplete="off"></div></label>
            <label class="field"><span class="field-label">Custos fixos por mês</span>
              <div class="amount pequeno"><span>R$</span><input id="sm-fixo" type="text" inputmode="numeric" autocomplete="off"></div></label>
          </div>
          <div class="dois">
            <label class="field"><span class="field-label">Gastos do dia a dia por mês</span>
              <div class="amount pequeno"><span>R$</span><input id="sm-variavel" type="text" inputmode="numeric" autocomplete="off"></div></label>
            <label class="field"><span class="field-label">Não quero ficar com menos de</span>
              <div class="amount pequeno"><span>R$</span><input id="sm-reserva" type="text" inputmode="numeric" placeholder="0,00" autocomplete="off"></div></label>
          </div>
          <p class="small muted">Renda e gastos do dia a dia: ${esc(base)}. Custos fixos: seus lançamentos recorrentes.
            ${comprometido > 0 ? `Parcelas e faturas já lançadas entram sozinhas, cada uma no seu mês: <strong>${money(comprometido)}</strong> nos próximos 12 meses.` : ''}</p>
        </section>
    </div>`;

  const $ = (s) => el.querySelector(s);
  const campos = { valor: $('#sm-valor'), saldo: $('#sm-saldo'), renda: $('#sm-renda'), fixo: $('#sm-fixo'), variavel: $('#sm-variavel'), reserva: $('#sm-reserva') };
  mascaraValor(campos.valor, g.valor);
  mascaraValor(campos.saldo, g.saldo);
  mascaraValor(campos.renda, g.renda ?? rendaPadrao);
  mascaraValor(campos.fixo, g.fixo ?? b.custo_fixo);
  mascaraValor(campos.variavel, g.variavel ?? b.variavel_media);
  mascaraValor(campos.reserva, g.reserva);
  if (!campos.renda.value) campos.renda.value = '0,00';
  if (!campos.fixo.value) campos.fixo.value = '0,00';
  if (!campos.variavel.value) campos.variavel.value = '0,00';

  let forma = g.forma === 'cartao' ? 'cartao' : 'vista';
  let parcelas = PARCELAS.includes(g.parcelas) ? g.parcelas : 1;
  $('#sm-quando').value = '0';

  const marcar = () => {
    el.querySelectorAll('#sm-forma button').forEach((x) => { x.classList.toggle('on', x.dataset.v === forma); x.setAttribute('aria-checked', x.dataset.v === forma); });
    el.querySelectorAll('#sm-parcelas .chip').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) === parcelas));
    $('#sm-parcelas-campo').hidden = forma !== 'cartao';
  };

  const pessoa = () => {
    const renda = parseBRL(campos.renda.value), fixo = parseBRL(campos.fixo.value);
    return {
      saldo: parseBRL(campos.saldo.value), renda, fixo, variavel: parseBRL(campos.variavel.value), reserva: parseBRL(campos.reserva.value),
      // Sem mudar, usa o que já está lançado mês a mês (salário, aluguel anual…); mudou, vale o número digitado
      rendaEditada: Math.abs(renda - rendaPadrao) >= 0.01, fixoEditado: Math.abs(fixo - b.custo_fixo) >= 0.01,
    };
  };

  function atualizar() {
    marcar();
    const p = pessoa();
    const valor = parseBRL(campos.valor.value);
    const inicio = Number($('#sm-quando').value);
    gravar({ nome: $('#sm-nome').value, valor, saldo: p.saldo, forma, parcelas, reserva: p.reserva,
      renda: p.rendaEditada ? p.renda : undefined, fixo: p.fixoEditado ? p.fixo : undefined,
      variavel: Math.abs(p.variavel - b.variavel_media) >= 0.01 ? p.variavel : undefined });
    $('#sm-resultado').innerHTML = resultado(b, p, { valor, forma, parcelas, inicio, nome: $('#sm-nome').value.trim() });
    desenhar(b, p, { valor, forma, parcelas, inicio });
  }

  function desenhar(b, p, c) {
    destroyCharts();
    const canvas = el.querySelector('#sm-grafico');
    if (!canvas) return;
    const sem = projetar(b, p, null);
    const com = projetar(b, p, distribuir(c.valor, c.forma, c.parcelas, c.inicio));
    linhasChart(canvas, {
      labels: meses.map(mesCurto),
      series: [
        { nome: 'Sem a compra', valores: sem.map((l) => l.saldo), cor: 'muted', tracejado: true },
        { nome: 'Com a compra', valores: com.map((l) => l.saldo), cor: 'accent' },
      ],
      linhaBase: p.reserva || 0,
    });
  }

  el.querySelectorAll('#sm-forma button').forEach((x) => x.addEventListener('click', () => {
    forma = x.dataset.v;
    atualizar();
  }));
  el.querySelectorAll('#sm-parcelas .chip').forEach((x) => x.addEventListener('click', () => { parcelas = Number(x.dataset.v); atualizar(); }));
  Object.values(campos).forEach((c) => c.addEventListener('input', atualizar));
  $('#sm-nome').addEventListener('input', atualizar);
  $('#sm-quando').addEventListener('change', atualizar);
  $('#sm-restaurar').addEventListener('click', () => {
    campos.renda.value = brl(rendaPadrao);
    campos.fixo.value = brl(b.custo_fixo);
    campos.variavel.value = brl(b.variavel_media);
    atualizar();
  });
  // Sugestões do resultado: aplicam a forma/parcelas/mês sugeridos
  $('#sm-resultado').addEventListener('click', (e) => {
    const s = e.target.closest('[data-sugestao]');
    if (!s) return;
    const [f, n, i] = s.dataset.sugestao.split(':');
    forma = f; parcelas = Number(n); $('#sm-quando').value = i;
    atualizar();
    if (matchMedia('(max-width: 900px)').matches) el.querySelector('.sim-compra').scrollIntoView({ behavior: 'smooth' });
  });

  atualizar();
  if (!campos.saldo.value) campos.saldo.focus({ preventScroll: true });
}

function resultado(b, p, c) {
  if (!p.saldo && !c.valor) {
    return `
      <section class="card sim-vazio">
        <span class="cat-icon grande" style="background:#34D39922;color:#34D399">${icon('simular', 28)}</span>
        <h2>Posso comprar?</h2>
        <p class="muted">Diga quanto tem na conta hoje e quanto custa o que você quer. O fin.app junta seus custos fixos, gastos do dia a dia e as parcelas que já vão vir, e mostra como fica seu saldo nos próximos 12 meses.</p>
      </section>`;
  }
  const compra = distribuir(c.valor, c.forma, c.parcelas, c.inicio);
  const sem = projetar(b, p, null);
  const com = projetar(b, p, compra);
  const minSem = menor(sem), minCom = menor(com);
  const nome = c.nome || 'a compra';

  let tipo, titulo, frase;
  if (!c.valor) {
    tipo = minSem.saldo < 0 ? 'neg' : 'info'; titulo = 'Informe o valor da compra';
    frase = `Sem compra nenhuma, seu saldo mais baixo nos próximos 12 meses é ${money(minSem.saldo)} (${mesCurto(minSem.mes)}).`;
  } else if (minCom.saldo >= p.reserva - 0.005) {
    tipo = 'pos'; titulo = `Dá para comprar ${esc(nome)}`;
    frase = `Com ${esc(nome)}, seu saldo mais baixo nos próximos 12 meses fica em <strong>${money(minCom.saldo)}</strong> (${mesCurto(minCom.mes)})${p.reserva ? `, acima dos ${money(p.reserva)} que você quer manter` : ''}.`;
  } else if (minCom.saldo >= 0) {
    tipo = 'warn'; titulo = 'Dá, mas fica apertado';
    frase = `Seu saldo chega a <strong>${money(minCom.saldo)}</strong> em ${mesCurto(minCom.mes)}, abaixo dos ${money(p.reserva)} que você quer manter.`;
  } else {
    tipo = 'neg'; titulo = 'Agora não cabe';
    frase = `Com ${esc(nome)}, seu saldo ficaria negativo em ${mesCurto(minCom.mes)}: <strong>${money(minCom.saldo)}</strong>.`;
  }

  // Sugestões: esperar, parcelar (ou as duas coisas) até caber
  const sugestoes = [];
  if (c.valor && tipo !== 'pos' && minSem.saldo >= p.reserva - 0.005) {
    const esperar = [...Array(12).keys()].slice(c.inicio + 1).find((i) => cabe(b, p, distribuir(c.valor, c.forma, c.parcelas, i)));
    if (esperar != null) sugestoes.push({ f: c.forma, n: c.parcelas, i: esperar, txt: `Esperar até <strong>${mesCurto(b.meses[esperar].mes)}</strong> e comprar ${c.forma === 'vista' ? 'à vista' : `em ${c.parcelas}x`}` });
    const n = PARCELAS.find((k) => k > (c.forma === 'cartao' ? c.parcelas : 1) && cabe(b, p, distribuir(c.valor, 'cartao', k, c.inicio)));
    if (n) sugestoes.push({ f: 'cartao', n, i: c.inicio, txt: `Parcelar no cartão em <strong>${n}x de ${money(c.valor / n)}</strong>` });
  }

  // Por dia: quanto dá para gastar no dia a dia sem o saldo ficar abaixo do mínimo em nenhum mês
  const diaSem = porDia(b, p, null), diaCom = porDia(b, p, compra);
  const gastaHoje = (p.variavel * 12) / 365;
  // Por mês: quanto o saldo cresce (ou cai) em média por mês, já com a compra
  const sobra = (linhas) => (linhas.at(-1).saldo - p.saldo) / linhas.length;
  const mesSem = sobra(sem), mesCom = sobra(com);
  const anoSem = sem.at(-1).saldo, anoCom = com.at(-1).saldo;
  const rendaMes = p.rendaEditada ? p.renda : b.renda_fixa + b.renda_extra_media;
  const diasDeRenda = rendaMes > 0 && c.valor ? c.valor / (rendaMes / 30) : 0;

  const bloco = (rotulo, com_, sem_, dica) => `
    <div class="sim-tile">
      <span class="muted small">${rotulo}</span>
      <strong class="${com_ < 0 ? 'neg' : ''}">${money(com_)}</strong>
      ${c.valor ? `<span class="small muted">sem a compra: ${money(sem_)}</span>` : ''}
      ${dica ? `<span class="small muted">${dica}</span>` : ''}
    </div>`;

  return `
    <section class="card sim-veredito ${tipo}">
      <span class="sim-veredito-ic">${icon(tipo === 'pos' ? 'check' : tipo === 'neg' ? 'fechar' : 'simular', 22, 2.6)}</span>
      <div>
        <h2>${titulo}</h2>
        <p>${frase}</p>
        ${diasDeRenda >= 1 ? `<p class="small muted">${money(c.valor)} equivale a ${pct(diasDeRenda, 0)} dias da sua renda.</p>` : ''}
        ${minSem.saldo < 0 ? `<p class="small neg strong">Atenção: mesmo sem comprar nada, seu saldo fica negativo em ${mesCurto(minSem.mes)} (${money(minSem.saldo)}).</p>` : ''}
        ${tipo !== 'pos' && b.investido > 0 && c.valor ? `<p class="small muted">Você tem ${money(b.investido)} em investimentos, que não entram nesta conta.</p>` : ''}
      </div>
    </section>

    ${sugestoes.length ? `
    <section class="card sim-sugestoes">
      <span class="muted small strong">Para caber</span>
      ${sugestoes.map((s) => `<button type="button" class="sim-sugestao" data-sugestao="${s.f}:${s.n}:${s.i}"><span>${s.txt}</span>${icon('direita', 18)}</button>`).join('')}
    </section>` : ''}

    <section class="sim-tiles">
      ${bloco('Pode gastar por dia no dia a dia', diaCom, diaSem,
        `Sem ficar abaixo de ${money(p.reserva)} em nenhum mês. Hoje você gasta em média ${money(gastaHoje)} por dia.`)}
      ${bloco('Sobra por mês (média de 12 meses)', mesCom, mesSem, 'Renda − fixos − dia a dia − parcelas − compra')}
      ${bloco(`Saldo em ${mesCurto(b.meses.at(-1).mes)}`, anoCom, anoSem, '')}
    </section>

    <section class="card">
      <div class="card-head"><h2 class="card-title">Saldo no fim de cada mês</h2></div>
      <div class="chart-box" style="height:230px"><canvas id="sm-grafico" role="img" aria-label="Saldo previsto por mês, com e sem a compra"></canvas></div>
      <details class="sim-detalhe">
        <summary class="small strong">Ver mês a mês</summary>
        <div class="sim-tabela small">
          <span class="muted">Mês</span><span class="muted">Entra</span><span class="muted">Sai</span><span class="muted">Compra</span><span class="muted">Saldo</span>
          ${com.map((l) => `
            <span>${mesCurto(l.mes)}</span>
            <span class="pos">${brl(l.entra)}</span>
            <span>${brl(l.fixo + l.variavel + l.compromissos)}</span>
            <span>${l.compra ? brl(l.compra) : '—'}</span>
            <span class="strong ${l.saldo < 0 ? 'neg' : ''}">${brl(l.saldo)}</span>`).join('')}
        </div>
        <p class="small muted">"Sai" = custos fixos + gastos do dia a dia + parcelas e faturas já lançadas. ${b.dias_restantes < b.dias_mes ? `Este mês conta só os ${b.dias_restantes} dias que faltam.` : ''} É uma estimativa: gastos novos no cartão são contados no próprio mês.</p>
      </details>
    </section>`;
}

/** Maior gasto diário do dia a dia que mantém o saldo acima do mínimo nos 12 meses. */
function porDia(b, p, compra) {
  const ok = (d) => menor(projetar(b, { ...p, variavel: (d * 365) / 12 }, compra)).saldo >= p.reserva - 0.005;
  if (!ok(0)) return 0;
  let lo = 0, hi = 1000;
  while (ok(hi) && hi < 1e7) { lo = hi; hi *= 2; }
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  return Math.floor(lo * 100) / 100;
}
