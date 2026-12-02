// Lançar por print (a imagem é lida no próprio celular) e por extrato do banco (OFX, CSV ou PDF).
// Tudo vira uma lista para revisar antes de salvar.
const LIB_OCR = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
const LIB_PDF = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const LIB_PDF_W = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

function carregarScript(src) {
  return new Promise((ok, erro) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => erro(new Error('sem internet?'));
    document.head.appendChild(s);
  });
}
const statusImp = t => { const e = document.getElementById('impStatus'); if (e) e.textContent = t; };

// ---------- leitura de datas e valores em texto solto ----------
const MES3 = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
function montarData(d, mo, a) {
  d = +d; mo = +mo;
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return null;
  if (!a) { const h = new Date(); a = h.getFullYear(); if (mo > h.getMonth() + 1) a--; } // "05/12" em janeiro = ano passado
  else { a = +a; if (a < 100) a += 2000; }
  return a + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
function acharData(l) {
  let m = l.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?\b/);
  if (m) { const r = montarData(m[1], m[2], m[3]); if (r) return r; }
  m = l.toLowerCase().match(/\b(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s*(?:de\s+)?(\d{4}))?/);
  if (m) { const r = montarData(m[1], MES3[m[2]], m[3]); if (r) return r; }
  m = l.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return montarData(m[3], m[2], m[1]);
  if (/\bhoje\b/i.test(l)) return hoje();
  if (/\bontem\b/i.test(l)) { const d = new Date(); d.setDate(d.getDate() - 1); return montarData(d.getDate(), d.getMonth() + 1, d.getFullYear()); }
  return null;
}
const RE_VALOR = /([+\-−–])?\s*(?:R\s?[$S5]\s*)?([+\-−–])?\s*(\d{1,3}(?:[.\s]\d{3})*,\d{2}|\d+,\d{2})(?!\d)/g;
const RE_ROTULO = /^(valor|total|quantia|pre[cç]o)\b/i;
const RE_IGNORAR_LINHA = /saldo|limite|dispon[ií]vel|total da fatura|fatura (atual|fechada|aberta)|pagamento m[ií]nimo|parcelamento|juros|cet\b|iof/i;
const RE_RENDA = /receb|dep[oó]sito|sal[aá]rio|estorno|reembolso|rendimento|cashback|entrada/i;

function limparDesc(d) {
  return String(d || '').replace(/R\s?[$S5]/g, '').replace(/[+\-−–]\s*$/, '').replace(/\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g, '')
    .replace(/\b\d{1,2}:\d{2}\b/g, '').replace(/[|•·*_=~<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
const temLetras = s => s.replace(/[^a-zA-ZÀ-ú]/g, '').length >= 3;

function itensDoTexto(txt) {
  const linhas = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // quem recebeu (comprovantes de Pix/transferência)
  let destino = '';
  linhas.some((l, i) => {
    const m = l.match(/^(para|destino|nome|recebedor|favorecido|estabelecimento|quem recebeu|benefici[aá]rio)\b[:\s]*(.*)$/i);
    if (!m) return false;
    destino = temLetras(m[2]) ? m[2] : (linhas[i + 1] || '');
    return temLetras(destino);
  });
  let dataCtx = null, itens = [];
  linhas.forEach((l, i) => {
    const dl = acharData(l);
    const ms = [...l.matchAll(RE_VALOR)];
    if (!ms.length) { if (dl) dataCtx = dl; return; }
    const m = ms[ms.length - 1];
    const ctx = (l + ' ' + (linhas[i - 1] || '')).toLowerCase();
    if (RE_IGNORAR_LINHA.test(l)) return;
    let desc = limparDesc(l.replace(m[0], ''));
    const rotulo = !temLetras(desc) || RE_ROTULO.test(desc);
    if (rotulo) desc = destino ? limparDesc(destino) : (RE_ROTULO.test(desc) ? '' : limparDesc(linhas[i - 1] || ''));
    if (RE_IGNORAR_LINHA.test(desc)) return;
    const sinal = m[1] || m[2] || '';
    itens.push({
      valor: lerValor(m[3].replace(/\s/g, '')), desc, data: dl || dataCtx || hoje(),
      tipo: sinal === '+' || RE_RENDA.test(ctx) ? 'r' : 'g', rotulo
    });
  });
  itens = itens.filter(x => x.valor > 0);
  // comprovante de um pagamento só (tem a linha "Valor"): fica marcado só ele
  const princ = itens.length > 1 && itens.find(x => x.rotulo);
  if (princ) itens.forEach(x => { if (x !== princ) x.sel = false; });
  return itens;
}

// ---------- print ----------
async function lerPrints(files) {
  if (!files.length) return;
  try {
    statusImp('Preparando a leitura do print (na primeira vez demora um pouco)...');
    await carregarScript(LIB_OCR);
    const w = await Tesseract.createWorker('por', 1, { logger: m => { if (m.status === 'recognizing text') statusImp(`Lendo o print... ${Math.round(m.progress * 100)}%`); } });
    let itens = [];
    for (const f of files) { const { data } = await w.recognize(f); itens = itens.concat(itensDoTexto(data.text)); }
    await w.terminate();
    statusImp('');
    revisar(itens, 'print');
  } catch (e) { statusImp('Não consegui ler o print (' + (e.message || e) + '). Confira a internet e tente de novo.'); }
}

// ---------- extrato ----------
function decodificar(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function itensOFX(t) {
  const blocos = t.split(/<STMTTRN>/i).slice(1);
  return blocos.map(b => {
    const tag = n => { const r = b.match(new RegExp('<' + n + '>\\s*([^<\\r\\n]*)', 'i')); return r ? r[1].trim() : ''; };
    const v = parseFloat(tag('TRNAMT').replace(',', '.')), d = tag('DTPOSTED');
    return { valor: Math.abs(v), tipo: v >= 0 ? 'r' : 'g', data: montarData(d.slice(6, 8), d.slice(4, 6), d.slice(0, 4)) || hoje(),
      desc: limparDesc(tag('MEMO') || tag('NAME')), imp: tag('FITID') ? 'ofx:' + tag('FITID') : '' };
  }).filter(x => x.valor > 0);
}
function linhasCSV(t, sep) {
  const rows = []; let row = [], campo = '', aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) { if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else aspas = false; } else campo += c; }
    else if (c === '"') aspas = true;
    else if (c === sep) { row.push(campo); campo = ''; }
    else if (c === '\n') { row.push(campo); rows.push(row); row = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || row.length) { row.push(campo); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
function numeroCSV(s) {
  s = String(s).replace(/[R$\s]/g, '').replace('−', '-');
  if (/,\d{1,2}$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
  return parseFloat(s.replace(/,/g, ''));
}
function itensCSV(t) {
  const prim = t.split('\n')[0];
  const sep = (prim.match(/;/g) || []).length > (prim.match(/,/g) || []).length ? ';' : ',';
  const rows = linhasCSV(t, sep);
  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const hi = rows.findIndex(r => r.some(c => /^(data|date)/.test(norm(c))) && r.some(c => /valor|amount|quantia/.test(norm(c))));
  if (hi < 0) return null;
  const h = rows[hi].map(norm), col = re => h.findIndex(c => re.test(c));
  const iData = col(/^(data|date)/), iValor = col(/valor|amount|quantia/), iDesc = col(/descri|title|titulo|histor|estabelecimento|lancamento|memo/);
  const cartao = h.includes('title'); // fatura do cartão (ex.: Nubank): positivo = compra
  return rows.slice(hi + 1).map(r => {
    const v = numeroCSV(r[iValor] || ''); if (!v) return null;
    const ds = (r[iData] || '').trim();
    const data = /^\d{4}-\d{2}-\d{2}/.test(ds) ? ds.slice(0, 10) : (acharData(ds) || hoje());
    const gasto = cartao ? v > 0 : v < 0;
    const desc = limparDesc(iDesc >= 0 ? r[iDesc] : r.filter((_, j) => j !== iData && j !== iValor).join(' '));
    return { valor: Math.abs(v), tipo: gasto ? 'g' : 'r', data, desc };
  }).filter(x => x && x.valor > 0);
}
async function textoPDF(buf) {
  const pdfjs = await import(LIB_PDF);
  pdfjs.GlobalWorkerOptions.workerSrc = LIB_PDF_W;
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    statusImp(`Lendo o PDF... página ${p} de ${doc.numPages}`);
    const c = await (await doc.getPage(p)).getTextContent();
    const linhas = new Map(); // junta os pedaços de texto que estão na mesma altura
    c.items.forEach(it => {
      if (!it.str.trim()) return;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!linhas.has(y)) linhas.set(y, []);
      linhas.get(y).push([it.transform[4], it.str]);
    });
    [...linhas.entries()].sort((a, b) => b[0] - a[0]).forEach(([, ps]) => { out += ps.sort((a, b) => a[0] - b[0]).map(x => x[1]).join(' ') + '\n'; });
  }
  return out;
}
async function lerExtratos(files) {
  if (!files.length) return;
  let itens = [];
  try {
    for (const f of files) {
      statusImp('Lendo ' + f.name + '...');
      const buf = await f.arrayBuffer(), nome = f.name.toLowerCase();
      if (nome.endsWith('.pdf')) {
        try { itens = itens.concat(itensDoTexto(await textoPDF(buf))); }
        catch (e) { throw new Error(/password/i.test(e.name + e.message) ? 'esse PDF tem senha. Exporte o extrato em OFX ou CSV' : 'não consegui abrir o PDF'); }
      } else {
        const t = decodificar(buf);
        if (/<OFX>|OFXHEADER/i.test(t)) itens = itens.concat(itensOFX(t));
        else itens = itens.concat(itensCSV(t) || itensDoTexto(t));
      }
    }
    // num extrato, tudo vem marcado (menos o que parece transferência entre contas ou pagamento de fatura)
    itens.forEach(x => { delete x.sel; });
    statusImp('');
    revisar(itens, 'extrato');
  } catch (e) { statusImp('Não deu certo: ' + (e.message || e) + '.'); }
}

// ---------- sugestão de categoria (aprende com o que você escolhe) ----------
const REGRAS_CAT = [
  [/ifood|rappi|restaurante|lanchonete|pizza|burger|mc ?donald|\bbk\b|padaria|cafeteria|\bcafe\b|starbucks|outback|sushi|churrascaria|\bbar\b/, 'Restaurantes e delivery'],
  [/\buber\b|\b99\b|cabify|posto|shell|ipiranga|petrobras|combust|estacion|metr[oô]|sptrans|bilhete [uú]nico|ped[aá]gio|sem parar|veloe|conectcar/, 'Transporte'],
  [/mercado|supermerc|carrefour|assa[ií]|atacad|p[aã]o de a[cç]ucar|hortifruti|sacol[aã]o|oxxo|\bdia\b|st marche|zaffari|sams club/, 'Mercado'],
  [/steam|playstation|\bpsn\b|xbox|nintendo|epic games|riot|blizzard|nuuvem|game/, 'Jogos'],
  [/netflix|spotify|disney|prime video|amazon prime|\bhbo\b|youtube|apple\.com|icloud|globoplay|deezer|crunchyroll|paramount/, 'Assinaturas'],
  [/farm[aá]cia|drogasil|droga ?raia|pague menos|panvel|drogaria|hospital|cl[ií]nica|laborat|unimed|amil|sulam[eé]rica|dentista|psic/, 'Saúde'],
  [/\benel\b|\blight\b|cemig|copel|celesc|eletropaulo|energia|coelba|neoenergia/, 'Luz'],
  [/sabesp|\b[aá]gua\b|copasa|cedae|sanepar|embasa|saneamento/, 'Água'],
  [/\bvivo\b|\bclaro\b|\btim\b|\boi\b|internet|telefon|fibra/, 'Internet e celular'],
  [/aluguel|condom[ií]nio|quinto ?andar|imobili[aá]ria|iptu/, 'Aluguel / moradia'],
  [/cinema|ingresso|sympla|eventim|teatro|show|parque|cinemark/, 'Lazer'],
  [/renner|riachuelo|\bc&a\b|zara|shein|nike|adidas|centauro|netshoes|hering|youcom|farm\b/, 'Roupas'],
  [/airbnb|booking|latam|\bgol\b|\bazul\b|decolar|hotel|123 ?milhas|max ?milhas/, 'Viagens'],
  [/presente|floricultura|flores/, 'Presentes']
];
function chaveDesc(d) {
  return String(d || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
}
function aprender(l) {
  const k = chaveDesc(l.desc); if (!k || k.length < 3) return;
  (S.aprendido = S.aprendido || {})[k] = l.tipo + ':' + l.ref;
}
function sugerir(x) {
  const a = (S.aprendido || {})[chaveDesc(x.desc)];
  if (a) { const [t, id] = a.split(':'); if (t === 'g' ? cat(id) : fonte(id)) return a; }
  if (x.tipo === 'r') { const f = S.fontes.find(f => !f.fixa) || S.fontes[0]; return f ? 'r:' + f.id : ''; }
  const t = ' ' + String(x.desc).toLowerCase() + ' ';
  for (const [re, nome] of REGRAS_CAT) { if (re.test(t)) { const c = S.cats.find(c => c.nome === nome); if (c) return 'g:' + c.id; } }
  const outros = S.cats.find(c => /^outros$/i.test(c.nome)) || S.cats[0];
  return outros ? 'g:' + outros.id : '';
}

// ---------- revisão ----------
let REV = [];
const RE_NAO_MARCAR = /pagamento (recebido|da fatura|de fatura)|pgto fatura|transf(er[eê]ncia)? entre contas|aplica[cç][aã]o|resgate|\bpix (enviado|recebido) para (mim|voce)/i;
function duplicado(x) {
  return S.lanc.some(l => (x.imp && l.imp === x.imp) || (l.data === x.data && Math.abs(l.valor - x.valor) < 0.005 && l.tipo === x.tipo));
}
function revisar(itens, origem) {
  if (!itens.length) {
    alert(origem === 'print' ? 'Não encontrei nenhum valor nesse print. Tente um print mais nítido ou lance à mão.' : 'Não encontrei lançamentos nesse arquivo.');
    return;
  }
  REV = itens.map(x => {
    const dup = duplicado(x);
    return { ...x, ref: sugerir(x), dup, sel: x.sel !== false && !dup && !RE_NAO_MARCAR.test(x.desc) };
  });
  const opcoes = sel => `<optgroup label="Gasto">` + S.grupos.map(g => S.cats.filter(c => c.grupo === g.id).map(c => `<option value="g:${c.id}" ${sel === 'g:' + c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')).join('')
    + `</optgroup><optgroup label="Renda">` + S.fontes.map(f => `<option value="r:${f.id}" ${sel === 'r:' + f.id ? 'selected' : ''}>${esc(f.nome)}</option>`).join('') + '</optgroup>';
  abrirModal(`<h2>Confira antes de salvar</h2>
    <p class="mut">Encontrei ${REV.length} ${REV.length > 1 ? 'lançamentos' : 'lançamento'}. Desmarque o que não quer lançar e corrija o que precisar. A categoria que você escolher fica guardada para a próxima vez.</p>
    <div class="dupla"><button onclick="marcarRev(true)">Marcar todos</button><button onclick="marcarRev(false)">Desmarcar todos</button></div>
    ${REV.map((x, i) => `<div class="cartao" data-i="${i}">
      <label style="display:flex;align-items:center;margin-bottom:8px"><input type="checkbox" data-k="sel" ${x.sel ? 'checked' : ''}><b>${x.tipo === 'r' ? 'Entrada' : 'Saída'}</b>${x.dup ? '&nbsp;<span class="mut">· parece já lançado</span>' : ''}</label>
      <input data-k="desc" value="${esc(x.desc)}" placeholder="Descrição">
      <div class="dupla" style="margin:0"><input data-k="valor" inputmode="decimal" value="${fmtIn(x.valor)}"><input data-k="data" type="date" value="${x.data}"></div>
      <select data-k="ref">${opcoes(x.ref)}</select></div>`).join('')}
    <div class="dupla" style="position:sticky;bottom:0;background:#181818;padding:10px 0"><button onclick="fecharModal()">Cancelar</button><button class="preto" onclick="salvarRev()">Lançar marcados</button></div>`);
}
function marcarRev(v) { document.querySelectorAll('#modal [data-k=sel]').forEach(c => c.checked = v); }
function salvarRev() {
  let n = 0;
  document.querySelectorAll('#modal [data-i]').forEach(el => {
    const q = k => el.querySelector(`[data-k=${k}]`), x = REV[+el.dataset.i];
    if (!q('sel').checked) return;
    const valor = lerValor(q('valor').value), [tipo, ref] = q('ref').value.split(':');
    if (!(valor > 0) || !ref) return;
    const l = { id: uid(), tipo, ref, valor, data: q('data').value || hoje(), desc: q('desc').value.trim(), criado: hoje() };
    if (x.imp) l.imp = x.imp;
    S.lanc.push(l); aprender(l); n++;
  });
  salvar(); fecharModal(); render();
  statusImp(n ? `${n} ${n > 1 ? 'lançamentos salvos' : 'lançamento salvo'}.` : 'Nada foi lançado.');
}

// ---------- pagamento com o iPhone (automação "Transação" do app Atalhos) ----------
// O atalho abre .../financas/#novo=<valor>|<loja> (tudo codificado). O app abre o lançamento já preenchido.
let depoisDeEntrar = null;
function receberDeFora() {
  const m = location.hash.match(/^#novo=(.*)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  let t = m[1];
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(t); i++) { try { t = decodeURIComponent(t); } catch (e) { break; } }
  const sep = t.indexOf('|');
  const x = { tipo: 'g', valor: lerValor(sep >= 0 ? t.slice(0, sep) : t), desc: limparDesc(sep >= 0 ? t.slice(sep + 1) : ''), data: hoje() };
  const s = sugerir(x);
  if (s) { x.tipo = s[0]; x.ref = s.slice(2); }
  const abrir = () => {
    const noSafari = !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
    let aviso = '';
    if (duplicado(x)) aviso += '<p class="salmao">Parece que esse pagamento já foi lançado hoje.</p>';
    if (noSafari && window.nuvem && !nuvem.info.usuario) {
      aviso += `<div class="cartao"><p><b>Você está no Safari.</b> Para este gasto ir para a mesma conta do app, entre aqui uma vez com o seu nome e senha.</p>
        <button class="preto" style="width:100%" onclick="depoisDeEntrar=()=>abrirPagamento();formSenha('entrar')">Entrar com senha</button></div>`;
    }
    editar(x, 'Pagamento com o iPhone', aviso);
  };
  window.abrirPagamento = abrir;
  let n = 0;
  const esperar = () => (window.nuvem && nuvem.info.estado !== 'conectando') || n++ > 40 ? abrir() : setTimeout(esperar, 100);
  esperar();
}
addEventListener('hashchange', receberDeFora);
setTimeout(receberDeFora, 0);

function comoAtalho() {
  const link = location.origin + location.pathname + '#novo=';
  abrirModal(`<h2>Configurar o atalho</h2>
    <p class="mut">Faça isso uma vez em cada iPhone. Os nomes podem mudar um pouco conforme a versão do iOS.</p>
    <ol style="padding-left:20px;line-height:1.55;margin:10px 0">
      <li>Abra o app <b>Atalhos</b>, toque em <b>Automação</b> e depois no <b>+</b>.</li>
      <li>Escolha <b>Transação</b> (Carteira). Marque os cartões que você usa, escolha <b>Executar Imediatamente</b> e toque em <b>Seguinte</b>.</li>
      <li>Toque em <b>Nova Automação em Branco</b>.</li>
      <li>Adicione a ação <b>Texto</b>. Dentro dela, toque em <b>Entrada do Atalho</b> e escolha <b>Quantia</b> (ou Valor). Digite uma barra em pé <b>|</b> e insira de novo <b>Entrada do Atalho</b>, agora escolhendo <b>Comerciante</b> (ou Estabelecimento).</li>
      <li>Adicione a ação <b>Codificar URL</b>. Ela usa o Texto de cima sozinha.</li>
      <li>Adicione a ação <b>Abrir URLs</b>, apague o que estiver nela, cole o endereço abaixo e, logo depois dele, insira a variável <b>URL Codificado</b>.</li>
    </ol>
    <div class="cartao" style="word-break:break-all;font-weight:700">${esc(link)}</div>
    <button style="width:100%" onclick="navigator.clipboard.writeText('${link}').then(()=>this.textContent='Endereço copiado')">Copiar endereço</button>
    <p class="mut" style="margin-top:14px">O atalho abre o Porquinho no Safari, não no ícone da tela inicial. Por isso, crie uma senha em Ajustes e, na primeira vez que o Safari abrir, entre com ela: assim o gasto vai para a sua conta.</p>
    <div class="dupla"><button onclick="fecharModal()">Fechar</button></div>`);
}
