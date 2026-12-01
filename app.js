// App: formulário, voz, fila offline, painel e configurações. As regras puras estão em regras.js.
// shortcut: localStorage (~5 MB) basta para alguns anos de lançamentos de uma pessoa; migrar para IndexedDB se crescer.
const $ = s => document.querySelector(s);
const ler = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { mostrarStatus('Memória do celular cheia'); } };
const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const escapar = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dataBR = s => s.split('-').reverse().join('/');
const form = $('#form');

function hoje() { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function mesDe(s, delta = 0) { const [a, m] = s.split('-').map(Number); const d = new Date(Date.UTC(a, m - 1 + delta, 1)); return d.toISOString().slice(0, 7); }
const listas = () => ler('listas', { categorias: [], formas: [] });
const categoria = nome => listas().categorias.find(c => c.nome === nome);

// ---------- linhas conhecidas (planilha em cache + fila) ----------
function linhasConhecidas(meses) {
  const cache = ler('linhas', {});
  const daPlanilha = meses.flatMap(m => (cache[m] && cache[m].linhas) || []);
  const pendentes = ler('fila', []).flatMap(gerarLinhas).filter(l => meses.includes(l.data.slice(0, 7))).map(l => ({ ...l, pendente: true }));
  return { linhas: [...daPlanilha, ...pendentes], nPendentes: pendentes.length, em: meses.map(m => cache[m] && cache[m].em).filter(Boolean)[0] };
}

// ---------- status e lista ----------
function mostrarStatus(t) { $('#status').textContent = t; }
function atualizarStatus() {
  const n = ler('fila', []).length;
  mostrarStatus(!cfg().url ? 'Configure a planilha' : !navigator.onLine ? `Sem internet${n ? ` · ${n} pendente(s)` : ''}` : n ? `${n} pendente(s)` : 'Sincronizado');
  $('#nPendentes').textContent = n;
  const em = ler('listasEm', null);
  $('#listasEm').textContent = em ? new Date(em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '—';
}

function renderLista() {
  const item = (l, classe, extra) => {
    const c = categoria(l.categoria);
    const entrada = c && c.grupo === 'Entradas';
    return `<li class="${classe}"><span class="info"><b>${escapar(l.descricao || l.categoria)}</b><small>${dataBR(l.data)} · ${escapar(l.categoria)}${extra}</small></span>`
      + `<span class="v ${entrada ? 'entrada' : ''}">${entrada ? '+ ' : ''}${brl(l.valor)}${l.parcelas > 1 ? ` em ${l.parcelas}x` : ''}</span></li>`;
  };
  const rej = ler('rejeitados', []).map(r => item(r, 'rejeitado', ` · ${escapar(r.erro)}`).replace('</li>', `<button type="button" data-descartar="${escapar(r.id)}">Descartar</button></li>`));
  const fila = ler('fila', []).map(l => item(l, 'pendente', ' · aguardando envio'));
  const env = ler('enviados', []).map(l => item(l, '', ''));
  $('#lista').innerHTML = [...rej, ...fila, ...env].slice(0, 20).join('') || '<li><small>Nada lançado ainda.</small></li>';
}
$('#lista').addEventListener('click', e => {
  const id = e.target.dataset.descartar;
  if (id) { gravar('rejeitados', ler('rejeitados', []).filter(r => r.id !== id)); renderLista(); }
});

// ---------- selects ----------
function preencherSelects() {
  const { categorias, formas } = listas();
  const grupos = ['Gastos', 'Contas fixas', 'Entradas', 'Reservas e investimentos'];
  $('#categoria').innerHTML = '<option value="">Escolha a categoria…</option>' + grupos.map(g =>
    `<optgroup label="${g}">${categorias.filter(c => c.grupo === g).map(c => `<option>${escapar(c.nome)}</option>`).join('')}</optgroup>`).join('');
  $('#forma').innerHTML = formas.map(f => `<option>${escapar(f)}</option>`).join('');
}

// ---------- formulário ----------
let rascunhos = [];   // lançamentos que saíram de uma fala, um de cada vez
let atual = null;     // rascunho na tela (null = formulário digitado à mão)

function aoMudarCategoria() {
  const c = categoria(form.categoria.value);
  $('#grupoLinha').hidden = !c;
  if (c) { $('#grupo').textContent = c.grupo; $('#grupo').className = 'chip g-' + c.grupo.split(' ')[0]; }
  $('#soGastos').hidden = !c || c.grupo !== 'Gastos';
  form.categoria.classList.toggle('faltando', !!atual && !c);
  $('#avisoCategoria').hidden = !atual || !!c;
  $('#lancar').disabled = !c;
}
form.categoria.addEventListener('change', () => {
  const c = categoria(form.categoria.value);
  if (c && c.grupo === 'Gastos') form.essencial.checked = !!c.essencial;
  aoMudarCategoria();
});
form.forma.addEventListener('change', () => marcarForma('Escolhida'));

function marcarForma(nota, alerta = false) {
  $('#formaNota').textContent = nota;
  $('#formaNota').className = 'nota' + (alerta ? ' alerta' : '');
  form.forma.classList.toggle('alerta', alerta);
}

function limparForm() {
  form.reset();
  atual = null;
  form.data.value = hoje();
  $('#dataNota').textContent = 'Hoje';
  form.forma.value = ler('ultimaForma', listas().formas[0] || '');
  marcarForma('Última usada');
  $('#falaOuvida').hidden = $('#contador').hidden = $('#cancelar').hidden = true;
  aoMudarCategoria();
}

function mostrarRascunho() {
  atual = rascunhos.shift() || null;
  if (!atual) return limparForm();
  form.valor.value = atual.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
  form.categoria.value = atual.categoria;
  form.descricao.value = atual.descricao;
  form.data.value = atual.data;
  $('#dataNota').textContent = atual.dataNota;
  form.parcelas.value = atual.parcelas;
  form.essencial.checked = atual.essencial;
  form.porque.value = atual.porque;
  if (atual.forma) { form.forma.value = atual.forma; marcarForma('Da fala'); }
  else { form.forma.value = ler('ultimaForma', listas().formas[0] || ''); marcarForma('Não falou · última usada', true); }
  $('#falaOuvida').textContent = `"${atual.fala}"`;
  $('#falaOuvida').hidden = false;
  $('#cancelar').hidden = false;
  $('#contador').hidden = !atual.total || atual.total < 2;
  $('#contador').textContent = `Lançamento ${atual.n} de ${atual.total}`;
  aoMudarCategoria();
  if (!form.porque.value) form.porque.placeholder = 'Por que esse gasto? Opcional, mas é aqui que a reflexão acontece';
}

// Online: a IA do Apps Script interpreta. Sem internet, sem chave ou se falhar: as regras de regras.js.
async function entender(texto) {
  if (navigator.onLine && cfg().url) {
    mostrarStatus('Entendendo a fala…');
    try {
      const { itens } = await Promise.race([
        chamar({ acao: 'interpretar', fala: texto.slice(0, 500), hoje: hoje() }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('demorou')), 10000)),
      ]);
      const r = (itens || []).map(x => completarItem(x, listas(), hoje(), texto)).filter(x => x.valor > 0);
      if (r.length) return r;
    } catch { /* cai nas regras */ } finally { atualizarStatus(); }
  }
  return interpretarFala(texto, listas(), hoje());
}

async function usarFala(texto) {
  $('#avisoFala').hidden = true;
  $('#comentario').hidden = true;
  if (!listas().categorias.length) return avisarFala('Configure a planilha primeiro: o app precisa das categorias.');
  const r = await entender(texto);
  if (!r.length) return avisarFala(`Não achei um valor em "${texto}". Preencha o formulário ou fale de novo.`);
  rascunhos = r.map((x, i) => ({ ...x, n: i + 1, total: r.length }));
  mostrarRascunho();
}
function avisarFala(t) {
  $('#avisoFala').textContent = t;
  $('#avisoFala').hidden = false;
  form.valor.focus();
}

$('#cancelar').addEventListener('click', mostrarRascunho); // pula este e vai para o próximo da mesma fala

form.addEventListener('submit', e => {
  e.preventDefault();
  const valor = Number(String(form.valor.value).replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  if (!(valor > 0 && valor <= 100000)) { avisarFala('Valor inválido.'); return form.valor.focus(); }
  const c = categoria(form.categoria.value);
  if (!c) return form.categoria.focus();
  const l = {
    id: crypto.randomUUID(),
    valor: Math.round(valor * 100) / 100,
    categoria: c.nome,
    grupo: c.grupo,
    descricao: form.descricao.value.trim(),
    forma: form.forma.value,
    data: form.data.value || hoje(),
    parcelas: c.grupo === 'Gastos' ? Math.min(48, Math.max(1, parseInt(form.parcelas.value, 10) || 1)) : 1,
    essencial: c.grupo === 'Gastos' && form.essencial.checked,
    porque: form.porque.value.trim(),
  };
  gravar('fila', [l, ...ler('fila', [])]);
  gravar('ultimaForma', l.forma);

  const mes = l.data.slice(0, 7);
  const { linhas } = linhasConhecidas([mesDe(mes, -1), mes]);
  const { semana, totalMes } = comentario(l, linhas);
  $('#com1').textContent = `${semana}º lançamento em ${l.categoria} na semana`;
  $('#com2').textContent = `${brl(totalMes)} em ${l.categoria} no mês`;
  $('#comentario').hidden = false;
  $('#avisoFala').hidden = true;

  mostrarRascunho();
  renderLista();
  atualizarStatus();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  sincronizar();
});

// ---------- voz ----------
// Online: segurar o botão usa o reconhecimento do navegador. Offline (ou se falhar): caixa de texto para o ditado do teclado.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let vozFalhou = false, rec = null, ouvido = '', inicioFala = 0;

function modoFala() {
  const usarBotao = SR && navigator.onLine && !vozFalhou;
  $('#falar').hidden = !usarBotao;
  $('#digitarFala').hidden = usarBotao;
  $('#voltarVoz').hidden = !(SR && navigator.onLine);
  $('#falarTxt').textContent = ler('micOk', false) ? 'Segure para falar o gasto' : 'Toque para ativar o microfone';
}

async function ativarMicrofone() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach(t => t.stop());
    gravar('micOk', true);
  } catch {
    avisarFala('Sem permissão para o microfone. Use o microfone do teclado.');
    vozFalhou = true;
  }
  modoFala();
}

$('#falar').addEventListener('pointerdown', e => {
  e.preventDefault();
  // A permissão é pedida num toque separado: se o pedido abrir durante o "segurar", soltar encerra a escuta.
  if (!ler('micOk', false)) return ativarMicrofone();
  ouvido = '';
  inicioFala = Date.now();
  $('#avisoFala').hidden = true;
  rec = new SR();
  rec.lang = 'pt-BR';
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = ev => {
    let parcial = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      if (ev.results[i].isFinal) ouvido += ev.results[i][0].transcript; else parcial += ev.results[i][0].transcript;
    }
    $('#falarTxt').textContent = (ouvido + parcial) || 'Ouvindo…';
  };
  rec.onerror = ev => { if (ev.error === 'not-allowed') gravar('micOk', false); };
  rec.onend = () => {
    $('#falar').classList.remove('ouvindo');
    rec = null;
    if (ouvido.trim()) { modoFala(); return usarFala(ouvido.trim()); }
    // Toque rápido (esbarrão ou sem segurar): só avisa, o botão continua.
    if (Date.now() - inicioFala < 1500) { modoFala(); $('#avisoFala').textContent = 'Segure o botão enquanto fala e solte no fim.'; $('#avisoFala').hidden = false; return; }
    vozFalhou = true; // sem texto: provavelmente sem internet de verdade
    modoFala();
    avisarFala('Não consegui ouvir. Use o microfone do teclado ou preencha o formulário.');
  };
  try { rec.start(); $('#falar').classList.add('ouvindo'); $('#falarTxt').textContent = 'Ouvindo…'; }
  catch { vozFalhou = true; modoFala(); }
});
const parar = () => rec && rec.stop();
$('#falar').addEventListener('pointerup', parar);
$('#falar').addEventListener('pointercancel', parar);
$('#falar').addEventListener('contextmenu', e => e.preventDefault());

$('#voltarVoz').addEventListener('click', () => { vozFalhou = false; $('#avisoFala').hidden = true; modoFala(); });
$('#preencher').addEventListener('click', () => {
  const t = $('#falaTexto').value.trim();
  if (!t) return $('#falaTexto').focus();
  $('#falaTexto').value = '';
  usarFala(t);
});

// ---------- sincronização ----------
const cfg = () => ler('config', {});
async function chamar(body, conf = cfg()) {
  if (!conf.url || !conf.token) throw new Error('Configure a URL e o token');
  // text/plain evita a pré-checagem CORS, que o Apps Script não responde
  const r = await fetch(conf.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ token: conf.token, ...body }) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.erro);
  return j;
}

async function baixarMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const { linhas } = await chamar({ acao: 'linhas', de: mes + '-01', ate: fim });
  gravar('linhas', { ...ler('linhas', {}), [mes]: { linhas, em: Date.now() } });
}

let sincronizando = false;
async function sincronizar() {
  atualizarStatus();
  if (sincronizando || !navigator.onLine || !cfg().url) return;
  sincronizando = true;
  try {
    const fila = ler('fila', []);
    if (fila.length) {
      const { salvos, rejeitados } = await chamar({ acao: 'lancar', lancamentos: fila.slice(0, 100) });
      const tirar = new Set([...salvos, ...rejeitados.map(r => r.id)]);
      gravar('fila', ler('fila', []).filter(l => !tirar.has(l.id)));
      gravar('enviados', [...fila.filter(l => salvos.includes(l.id)), ...ler('enviados', [])].slice(0, 20));
      gravar('rejeitados', [...rejeitados.map(r => ({ ...fila.find(l => l.id === r.id), erro: r.erro })), ...ler('rejeitados', [])]);
    }
    const l = await chamar({ acao: 'listas' });
    gravar('listas', { categorias: l.categorias, formas: l.formas });
    gravar('listasEm', Date.now());
    const m = hoje().slice(0, 7);
    await Promise.all([baixarMes(mesDe(m, -1)), baixarMes(m), mesPainel !== m && baixarMes(mesPainel)].filter(Boolean));
    sincronizando = false;
    if (fila.length && ler('fila', []).length) return sincronizar(); // mais de 100 na fila
  } catch (e) {
    mostrarStatus(e.message);
    sincronizando = false;
    return;
  }
  const cat = form.categoria.value, forma = form.forma.value;
  preencherSelects();
  form.categoria.value = cat;
  form.forma.value = forma || ler('ultimaForma', '');
  aoMudarCategoria();
  renderLista();
  atualizarStatus();
  if (location.hash === '#painel') renderPainel();
}

// ---------- painel ----------
let mesPainel = hoje().slice(0, 7);
function renderPainel() {
  const nome = new Date(mesPainel + '-15').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  $('#mesNome').textContent = nome;
  const { linhas, nPendentes, em } = linhasConhecidas([mesPainel]);
  const cache = ler('linhas', {})[mesPainel];
  if (!cache && !nPendentes) {
    $('#painel').innerHTML = `<p class="aviso">${navigator.onLine ? 'Carregando…' : 'Sem dados deste mês no celular. Abra com internet para baixar.'}</p>`;
    return;
  }
  const p = calcularPainel(linhas, listas().categorias, mesPainel);
  const pct = (v, t) => (t ? Math.round((v / t) * 100) : 0);
  const totalEss = p.essencial + p.naoEssencial;
  const maxCat = Math.max(...p.porCategoria.map(c => c.valor), 1);
  const ou = v => (v ? brl(v) : '—');
  $('#painel').innerHTML = `
    ${nPendentes ? `<p class="aviso">Inclui ${nPendentes} lançamento(s) pendente(s), ainda não enviados.</p>` : ''}
    <div class="destaque"><small>Restante para gastar</small><b>${brl(p.restante)}</b>
      <span>${p.pctUsada === null ? 'Sem entradas no mês' : `${p.pctUsada}% da renda já usada`}</span></div>
    <div class="grade">
      <div><small>Entradas</small><b>${ou(p.entradas)}</b></div>
      <div><small>Gastos do dia a dia</small><b>${ou(p.gastos)}</b></div>
      <div><small>Contas fixas</small><b>${ou(p.contas)}</b></div>
      <div><small>Reservas e investimentos</small><b>${ou(p.reservas)}</b></div>
    </div>
    <div class="cartao"><h2>Essencial × não essencial</h2>
      <div class="barra" role="img" aria-label="Essencial ${pct(p.essencial, totalEss)}%"><i style="width:${pct(p.essencial, totalEss)}%"></i><i style="width:${pct(p.naoEssencial, totalEss)}%"></i></div>
      <p class="par"><span>Essencial</span><b>${brl(p.essencial)}</b></p>
      <p class="par"><span>Não essencial</span><b>${brl(p.naoEssencial)}</b></p></div>
    <div class="cartao"><h2>Gastos por categoria</h2>
      ${p.porCategoria.map(c => `<div class="linhaBarra"><div><span>${escapar(c.nome)}</span><b>${brl(c.valor)} · ${pct(c.valor, p.gastos)}%</b></div>
        <div class="barra"><i style="width:${pct(c.valor, maxCat)}%"></i></div></div>`).join('') || '<p class="nota">Nenhum gasto no mês.</p>'}</div>
    <div class="cartao"><h2>Contas fixas</h2>
      <div style="overflow-x:auto"><table><thead><tr><th>Conta</th><th>Planejado</th><th>Pago</th><th>Falta</th></tr></thead><tbody>
      ${p.contasFixas.map(c => `<tr><td>${escapar(c.nome)}</td><td>${ou(c.planejado)}</td><td>${ou(c.pago)}</td><td>${ou(c.falta)}</td></tr>`).join('')}
      </tbody></table></div></div>
    <div class="cartao"><h2>Lançamentos do mês</h2>
      <ul class="lista">${[...linhas].sort((a, b) => b.data.localeCompare(a.data)).map(l => {
        const entrada = l.grupo === 'Entradas';
        return `<li class="${l.pendente ? 'pendente' : ''}"><span class="info"><b>${escapar(l.descricao || l.categoria)}</b><small>${dataBR(l.data)} · ${escapar(l.categoria)} · ${escapar(l.forma || 'sem forma')}${l.pendente ? ' · aguardando envio' : ''}</small>${l.porque ? `<small>${escapar(l.porque)}</small>` : ''}</span>`
          + `<span class="v ${entrada ? 'entrada' : ''}">${entrada ? '+ ' : ''}${brl(l.valor)}</span></li>`;
      }).join('') || '<li><small>Nenhum lançamento no mês.</small></li>'}</ul></div>
    ${em ? `<p class="nota">Atualizado em ${new Date(em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às')}</p>` : ''}`;
}
async function irParaMes(delta) {
  mesPainel = mesDe(mesPainel, delta);
  renderPainel();
  if (navigator.onLine && cfg().url) {
    try { await baixarMes(mesPainel); renderPainel(); } catch (e) { mostrarStatus(e.message); }
  }
}
$('#mesAnt').addEventListener('click', () => irParaMes(-1));
$('#mesProx').addEventListener('click', () => irParaMes(1));

// ---------- configurações ----------
$('#formConfig').addEventListener('submit', async e => {
  e.preventDefault();
  const conf = { url: e.target.url.value.trim(), token: e.target.token.value };
  const msg = $('#configMsg');
  msg.hidden = false; msg.className = 'aviso'; msg.textContent = 'Testando…';
  try {
    const l = await chamar({ acao: 'listas' }, conf);
    gravar('config', conf);
    msg.className = 'aviso ok';
    msg.textContent = `Conectado. ${l.categorias.length} categorias e ${l.formas.length} formas de pagamento baixadas.`
      + (l.categorias.some(c => c.palavras.length) ? '' : ' Atenção: a aba Categorias ainda não tem palavras-chave (rode prepararCategorias no Apps Script).');
    sincronizar();
  } catch (err) {
    msg.className = 'aviso erro';
    msg.textContent = 'Não conectou: ' + err.message;
  }
});
$('#sincronizar').addEventListener('click', sincronizar);

// ---------- navegação ----------
function rota() {
  const v = ['#painel', '#config'].includes(location.hash) ? location.hash.slice(1) : 'lancar';
  for (const id of ['lancar', 'painel', 'config']) $('#v-' + id).hidden = id !== v;
  $('#titulo').textContent = { lancar: 'Lançar', painel: 'Painel', config: 'Configurações' }[v];
  $('#navLancar').toggleAttribute('aria-current', v === 'lancar');
  $('#navPainel').toggleAttribute('aria-current', v === 'painel');
  if (v === 'lancar') $('#navLancar').setAttribute('aria-current', 'page');
  if (v === 'painel') { $('#navPainel').setAttribute('aria-current', 'page'); renderPainel(); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', rota);

window.addEventListener('online', () => { vozFalhou = false; modoFala(); sincronizar(); });
window.addEventListener('offline', () => { modoFala(); atualizarStatus(); });
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sincronizar());
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

preencherSelects();
limparForm();
$('#formConfig').url.value = cfg().url || '';
modoFala();
renderLista();
if (!cfg().url && !location.hash) location.hash = '#config';
rota();
sincronizar();
