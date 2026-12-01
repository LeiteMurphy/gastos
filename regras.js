// Regras puras, sem DOM. O mesmo arquivo roda em três lugares:
// no app (navegador), no Apps Script (colado como Regras.gs) e nos testes (node).

const FORMAS_PALAVRAS = {
  'Crédito': ['credito', 'cartao de credito'],
  'Débito': ['debito', 'cartao de debito'],
  'Pix / Dinheiro': ['pix', 'dinheiro', 'especie'],
  'Boleto': ['boleto'],
  'Débito automático': ['debito automatico'],
  'Transferência': ['transferencia', 'ted'],
  'VR / VA': ['vr', 'va', 'vale refeicao', 'vale alimentacao', 'alelo', 'sodexo'],
};
const DIAS_SEMANA = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
const ENCHIMENTO = ['adicione na planilha que', 'adiciona na planilha que', 'coloca na planilha que', 'anota que', 'acabei de',
  'tive que', 'eu', 'gastei', 'gastar', 'gasto', 'paguei', 'pagar', 'comprei', 'comprar', 'recebi', 'receber',
  'fiz', 'fazer', 'uma', 'um', 'mas', 'hoje', 'ontem', 'anteontem', 'antes de ontem', 'feira'];
const LIGACOES = new Set(['de', 'do', 'da', 'no', 'na', 'nos', 'nas', 'em', 'com', 'para', 'pra', 'pro', 'a', 'o', 'e', 'que', 'por', 'pelo', 'pela', 'mas', 'ai', 'entao']);

// Minúsculas e sem acento, mantendo o mesmo comprimento do texto original (as posições batem).
const norm = s => s.split('').map(c => c.normalize('NFD')[0].toLowerCase()[0]).join('');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Palavra-chave casa no início de palavra ("freela" acha "freelancer"). Curtas (até 3 letras) e números só casam inteiras.
function regexPalavra(p) {
  const inteira = p.length <= 3 || /^\d+$/.test(p);
  return new RegExp('(^|[^a-z0-9])(' + esc(p) + ')' + (inteira ? '(?![a-z0-9])' : ''), 'g');
}
function ocorrencias(texto, p) {
  const r = regexPalavra(norm(p)), out = [];
  let m;
  while ((m = r.exec(texto))) { const i = m.index + m[1].length; out.push([i, i + m[2].length]); }
  return out;
}

function iso(d) { return d.toISOString().slice(0, 10); }
function dataUTC(s) { const [a, m, d] = s.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d)); }
function somaDias(s, n) { const d = dataUTC(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }

// Valores em dinheiro: "R$320", "45", "30 BRL", "1.200,50 reais".
function acharValores(t, palavrasNumericas) {
  const r = /(r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2})(?!\d))?(\s*(?:brl|reais|real)(?![a-z]))?/g;
  const achados = [];
  let m;
  while ((m = r.exec(t))) {
    const ini = m.index;
    let fim = ini + m[0].length;
    if (ini > 0 && /[a-z0-9]/.test(t[ini - 1])) continue;
    const mc = !m[3] && /^\s*e\s+(\d{1,2})\s*centavos?(?![a-z])/.exec(t.slice(fim)); // "86 e 5 centavos"
    if (mc) { fim += mc[0].length; r.lastIndex = fim; }
    if (/^\s*(x|vezes|parcelas)(?![a-z])/.test(t.slice(fim))) continue; // "em 3x"
    if (/(^|[^a-z])dia\s+$/.test(t.slice(0, ini))) continue;            // "dia 12"
    const marcado = !!(m[1] || m[4] || mc);
    const cent = mc ? mc[1].padStart(2, '0') : (m[3] || '0').padEnd(2, '0');
    const valor = Number(m[2].replace(/\./g, '') + '.' + cent);
    achados.push({ ini, fim, valor, marcado, chave: !marcado && !m[3] && palavrasNumericas.has(m[2]) });
  }
  let v = achados.filter(a => !a.chave);              // "no 99" é o app de transporte, não um valor
  if (!v.length) v = achados.slice(0, 1);
  if (v.some(a => a.marcado)) v = v.filter(a => a.marcado);
  const porque = t.search(/(^|[^a-z])(porque|por que|pq|pois)(?![a-z])/);
  if (porque >= 0 && v.some(a => a.ini < porque)) v = v.filter(a => a.ini < porque || a.marcado);
  return v;
}

function acharData(t, hoje) {
  const spans = [];
  let data = null, nota = null;
  const marcar = (re, fn) => { let m; const r = new RegExp(re, 'g'); while ((m = r.exec(t))) { const i = m.index + m[1].length; spans.push([i, m.index + m[0].length]); if (!data) [data, nota] = fn(m); } };
  marcar('(^|[^a-z])(anteontem|antes de ontem)(?![a-z])', () => [somaDias(hoje, -2), 'Anteontem']);
  marcar('(^|[^a-z])ontem(?![a-z])', () => [somaDias(hoje, -1), 'Ontem']);
  marcar('(^|[^a-z])hoje(?![a-z])', () => [hoje, 'Hoje']);
  marcar('(^|[^a-z])(?:no |na )?dia (\\d{1,2})(?!\\d)', m => {
    const n = Number(m[2]), h = dataUTC(hoje);
    let a = h.getUTCFullYear(), mes = h.getUTCMonth();
    if (n > h.getUTCDate()) mes -= 1;
    const ultimo = new Date(Date.UTC(a, mes + 1, 0)).getUTCDate();
    return [iso(new Date(Date.UTC(a, mes, Math.min(n, ultimo)))), 'Dia ' + n];
  });
  DIAS_SEMANA.forEach((nome, dow) => marcar('(^|[^a-z])(?:n[oa] |ultim[oa] )?' + nome + '(?:-feira| feira)?(?![a-z])', () => {
    const diff = (dataUTC(hoje).getUTCDay() - dow + 7) % 7;
    return [somaDias(hoje, -diff), nome[0].toUpperCase() + nome.slice(1)];
  }));
  return { data, nota, spans };
}

function acharForma(t, formas) {
  const spans = [];
  let melhor = null;
  for (const forma of formas) {
    const palavras = FORMAS_PALAVRAS[forma] || [norm(forma)];
    for (const p of palavras) for (const [i, f] of ocorrencias(t, p)) {
      const prep = /(no|na|em|de|com|pelo|pela|via)\s+$/.exec(t.slice(0, i));
      spans.push([prep ? i - prep[0].length : i, f]);
      const peso = (p === 'pix' ? 1000 : 0) + p.length; // "Pix" vence "transferência"
      if (!melhor || peso > melhor.peso) melhor = { forma, peso };
    }
  }
  return { forma: melhor && melhor.forma, spans };
}

function acharCategoria(t, categorias) {
  let melhor = null;
  for (const c of categorias) {
    for (const p of [c.nome, ...(c.palavras || [])]) {
      if (!p || !ocorrencias(t, p).length) continue;
      if (!melhor || norm(p).length > melhor.tam) melhor = { c, tam: norm(p).length }; // a mais longa vence
    }
  }
  return melhor && melhor.c;
}

function limparDescricao(original, mascara) {
  let s = original.split('').map((ch, i) => (mascara[i] ? ' ' : ch)).join('');
  let palavras = s.replace(/[.,;!?]/g, ' ').split(/\s+/).filter(Boolean);
  while (palavras.length && LIGACOES.has(norm(palavras[0]))) palavras.shift();
  while (palavras.length && LIGACOES.has(norm(palavras[palavras.length - 1]))) palavras.pop();
  s = palavras.join(' ').slice(0, 200);
  return /^[a-zà-ú][a-zà-ú]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s;
}

// Fala -> lista de lançamentos sugeridos. Um por valor encontrado.
// listas: { categorias: [{nome, grupo, palavras, essencial}], formas: [...] }
function interpretarFala(fala, listas, hoje) {
  const original = fala.normalize('NFC');
  const t = norm(original);
  const numericas = new Set(listas.categorias.flatMap(c => c.palavras || []).filter(p => /^\d+$/.test(p)));
  const valores = acharValores(t, numericas);
  if (!valores.length) return [];

  // Divide a frase entre os valores, na última vírgula / "mas" / " e " entre um e outro.
  const cortes = [0];
  for (let k = 1; k < valores.length; k++) {
    const trecho = t.slice(valores[k - 1].fim, valores[k].ini);
    let corte = -1, m;
    const r = /[,;]|\.\s|\s(mas|e|depois)\s/g;
    while ((m = r.exec(trecho))) corte = m.index;
    cortes.push(corte >= 0 ? valores[k - 1].fim + corte : valores[k].ini);
  }
  cortes.push(t.length);

  const dataGeral = acharData(t, hoje), formaGeral = acharForma(t, listas.formas);
  return valores.map((v, k) => {
    const [a, b] = [cortes[k], cortes[k + 1]];
    const so = original.slice(a, b), st = t.slice(a, b);
    const mascara = new Array(so.length).fill(false);
    const apagar = ([i, f]) => { for (let x = Math.max(0, i); x < Math.min(f, so.length); x++) mascara[x] = true; };

    apagar([v.ini - a, v.fim - a]);
    // Sem o número, para "guardei 200 pro ifood" casar com "guardei pro ifood".
    const semValor = st.slice(0, v.ini - a) + st.slice(v.fim - a);
    const categoria = acharCategoria(semValor.replace(/\s+/g, ' '), listas.categorias);

    let parcelas = 1;
    const mp = /(?:em\s+)?(\d{1,2})\s*(x|vezes|parcelas)(?![a-z])/.exec(st);
    if (mp) { parcelas = Math.min(48, Math.max(1, Number(mp[1]))); apagar([mp.index, mp.index + mp[0].length]); }

    const data = acharData(st, hoje);
    data.spans.forEach(apagar);
    const forma = acharForma(st, listas.formas);
    forma.spans.forEach(apagar);

    let porque = '';
    const mq = /(^|[^a-z])(porque|por que|pq|pois)(?![a-z])/.exec(st);
    if (mq) {
      const i = mq.index + mq[1].length;
      porque = so.slice(i + mq[2].length).replace(/^[\s,:]+/, '').replace(/[\s.]+$/, '').slice(0, 200);
      apagar([i, so.length]);
    }
    for (const p of ENCHIMENTO) ocorrencias(st, p).forEach(([i, f]) => { if (/^(\s|[^a-z0-9]|$)/.test(st.slice(f, f + 1))) apagar([i, f]); });

    const d = data.data ? data : (dataGeral.data ? dataGeral : { data: hoje, nota: null });
    const f = forma.forma || formaGeral.forma;
    return {
      fala: so.trim(),
      valor: v.valor,
      categoria: categoria ? categoria.nome : '',
      grupo: categoria ? categoria.grupo : '',
      descricao: limparDescricao(so, mascara),
      forma: f || '',
      data: d.data,
      dataNota: d.nota || 'Hoje',
      parcelas,
      essencial: categoria && categoria.grupo === 'Gastos' ? !!categoria.essencial : false,
      porque,
    };
  });
}

// Lançamento vindo da IA: confere cada campo contra as listas e completa grupo, essencial e nota da data.
function completarItem(x, listas, hoje, fala) {
  const cat = listas.categorias.find(c => c.nome === x.categoria);
  const valor = Math.round(Number(x.valor) * 100) / 100;
  const data = /^\d{4}-\d{2}-\d{2}$/.test(x.data) && !isNaN(Date.parse(x.data)) ? x.data : hoje;
  const parcelas = Number.isInteger(x.parcelas) && x.parcelas >= 1 && x.parcelas <= 48 ? x.parcelas : 1;
  return {
    fala,
    valor: valor > 0 && valor <= 100000 ? valor : 0,
    categoria: cat ? cat.nome : '',
    grupo: cat ? cat.grupo : '',
    descricao: String(x.descricao || '').slice(0, 200),
    forma: listas.formas.includes(x.forma) ? x.forma : '',
    data,
    dataNota: data === hoje ? 'Hoje' : data === somaDias(hoje, -1) ? 'Ontem' : `Dia ${data.slice(8)}/${data.slice(5, 7)}`,
    parcelas: cat && cat.grupo === 'Gastos' ? parcelas : 1,
    essencial: cat && cat.grupo === 'Gastos' ? !!cat.essencial : false,
    porque: String(x.porque || '').slice(0, 200),
  };
}

// Divide em parcelas mensais. Os centavos que sobram vão para a última, para a soma fechar.
function gerarLinhas(l) {
  const n = Math.min(48, Math.max(1, parseInt(l.parcelas, 10) || 1));
  const [a, m, d] = l.data.split('-').map(Number);
  const centavos = Math.round(l.valor * 100);
  const base = Math.floor(centavos / n);
  return Array.from({ length: n }, (_, k) => {
    const ultimoDia = new Date(Date.UTC(a, m + k, 0)).getUTCDate();
    const desc = n > 1 ? `${l.descricao} - parcela ${k + 1}/${n}` + (k ? '' : ` (total R$ ${String(l.valor).replace('.', ',')})`) : l.descricao;
    return {
      data: iso(new Date(Date.UTC(a, m - 1 + k, Math.min(d, ultimoDia)))),
      categoria: l.categoria,
      descricao: desc,
      valor: (k === n - 1 ? centavos - base * (n - 1) : base) / 100,
      forma: l.forma,
      essencial: l.grupo === 'Gastos' ? (l.essencial ? 'Sim' : 'Não') : '',
      grupo: l.grupo,
      id: `${l.id}-${k}`,
      porque: k ? '' : (l.porque || ''),
    };
  });
}

// Comentário depois de lançar: quantas vezes na categoria nesta semana (seg a dom) e total no mês.
// linhas já inclui o lançamento novo.
function comentario(l, linhas) {
  const dow = (dataUTC(l.data).getUTCDay() + 6) % 7;
  const seg = somaDias(l.data, -dow), dom = somaDias(seg, 6), mes = l.data.slice(0, 7);
  const da = linhas.filter(x => x.categoria === l.categoria);
  const semana = da.filter(x => x.data >= seg && x.data <= dom).length;
  const totalMes = da.filter(x => x.data.slice(0, 7) === mes).reduce((s, x) => s + x.valor, 0);
  return { semana, totalMes };
}

// Painel do mês com as mesmas regras das fórmulas da planilha: grupo pela coluna G, mês pela coluna A.
function calcularPainel(linhas, categorias, mes) {
  const doMes = linhas.filter(x => x.data.slice(0, 7) === mes);
  const soma = f => Math.round(doMes.filter(f).reduce((s, x) => s + x.valor, 0) * 100) / 100;
  const entradas = soma(x => x.grupo === 'Entradas');
  const gastos = soma(x => x.grupo === 'Gastos');
  const contas = soma(x => x.grupo === 'Contas fixas');
  const reservas = soma(x => x.grupo === 'Reservas e investimentos');
  const usado = gastos + contas + reservas;
  return {
    entradas, gastos, contas, reservas,
    restante: Math.round((entradas - usado) * 100) / 100,
    pctUsada: entradas ? Math.round((usado / entradas) * 100) : null,
    essencial: soma(x => x.grupo === 'Gastos' && x.essencial === 'Sim'),
    naoEssencial: soma(x => x.grupo === 'Gastos' && x.essencial !== 'Sim'),
    porCategoria: categorias.filter(c => c.grupo === 'Gastos')
      .map(c => ({ nome: c.nome, valor: soma(x => x.grupo === 'Gastos' && x.categoria === c.nome) }))
      .filter(c => c.valor > 0).sort((a, b) => b.valor - a.valor),
    contasFixas: categorias.filter(c => c.grupo === 'Contas fixas').map(c => {
      const pago = soma(x => x.grupo === 'Contas fixas' && x.categoria === c.nome);
      const planejado = Number(c.planejado) || 0;
      return { nome: c.nome, planejado, pago, falta: Math.max(0, Math.round((planejado - pago) * 100) / 100) };
    }),
  };
}

if (typeof module !== 'undefined') module.exports = { interpretarFala, completarItem, gerarLinhas, comentario, calcularPainel, norm };
