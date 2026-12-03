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
async function lerPrints(files, preencher) {
  if (!files.length) return;
  try {
    statusImp('Preparando a leitura do print (na primeira vez demora um pouco)...');
    await carregarScript(LIB_OCR);
    const w = await Tesseract.createWorker('por', 1, { logger: m => { if (m.status === 'recognizing text') statusImp(`Lendo o print... ${Math.round(m.progress * 100)}%`); } });
    let itens = [];
    for (const f of files) { const { data } = await w.recognize(f); itens = itens.concat(itensDoTexto(data.text)); }
    await w.terminate();
    statusImp('');
    entregar(itens, 'print', preencher);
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
async function lerExtratos(files, preencher) {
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
    entregar(itens, 'extrato', preencher);
  } catch (e) { statusImp('Não deu certo: ' + (e.message || e) + '.'); }
}

// ---------- sugestão de categoria (aprende com o que você escolhe) ----------
const REGRAS_CAT = [
  [/ifood|rappi|restaurante|lanchonete|pizza|burger|mc ?donald|\bbk\b|padaria|cafeteria|\bcafe\b|starbucks|outback|sushi|churrascaria|\bbar\b/, 'Restaurantes e delivery'],
  [/\buber\b|\b99\b|cabify|posto|shell|ipiranga|petrobras|combust|estacion|metr[oô]|sptrans|bilhete [uú]nico|ped[aá]gio|sem parar|veloe|conectcar/, 'Transporte'],
  [/mercado|supermerc|carrefour|assa[ií]|atacad|p[aã]o de a[cç]ucar|hortifruti|sacol[aã]o|oxxo|\bdia\b|st marche|zaffari|sams club/, 'Mercado'],
  [/steam|playstation|\bpsn\b|xbox|nintendo|epic games|riot|blizzard|nuuvem|\bgames?\b/, 'Jogos'],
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
let REV = [], REV_ORIGEM = '';
const RE_NAO_MARCAR = /pagamento (recebido|da fatura|de fatura)|pgto fatura|transf(er[eê]ncia)? entre contas|aplica[cç][aã]o|resgate|\bpix (enviado|recebido) para (mim|voce)/i;
function duplicado(x) {
  return S.lanc.some(l => (x.imp && l.imp === x.imp) || (l.data === x.data && Math.abs(l.valor - x.valor) < 0.005 && l.tipo === x.tipo));
}
function revisar(itens, origem) {
  if (!itens.length) {
    alert(origem === 'print' ? 'Não encontrei nenhum valor nesse print. Tente um print mais nítido ou lance à mão.' : 'Não encontrei lançamentos nesse arquivo.');
    return;
  }
  REV_ORIGEM = origem;
  REV = itens.map(x => {
    const dup = duplicado(x);
    return { ...x, ref: sugerir(x), dup, sel: x.sel !== false && !dup && !RE_NAO_MARCAR.test(x.desc) };
  });
  const opcoes = sel => `<optgroup label="Gasto">` + S.grupos.map(g => S.cats.filter(c => c.grupo === g.id).map(c => `<option value="g:${c.id}" ${sel === 'g:' + c.id ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')).join('')
    + `</optgroup><optgroup label="Renda">` + S.fontes.map(f => `<option value="r:${f.id}" ${sel === 'r:' + f.id ? 'selected' : ''}>${esc(f.nome)}</option>`).join('') + '</optgroup>';
  abrirModal(`<h2>Confira antes de salvar</h2>
    <p class="mut">Encontrei ${REV.length} ${REV.length > 1 ? 'lançamentos' : 'lançamento'}. Desmarque o que não quer lançar e corrija o que precisar. A categoria que você escolher fica guardada para a próxima vez.${origem === 'banco' ? ' O que ficar desmarcado é descartado.' : ''}</p>
    <div class="dupla"><button onclick="marcarRev(true)">Marcar todos</button><button onclick="marcarRev(false)">Desmarcar todos</button></div>
    ${REV.map((x, i) => `<div class="cartao" data-i="${i}">
      <label style="display:flex;align-items:center;margin-bottom:8px"><input type="checkbox" data-k="sel" ${x.sel ? 'checked' : ''}><b>${x.tipo === 'r' ? 'Entrada' : 'Saída'}</b>${x.conta ? `&nbsp;<span class="mut">· ${esc(x.conta)}</span>` : ''}${x.dup ? '&nbsp;<span class="mut">· parece já lançado</span>' : ''}</label>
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
  salvar(); fecharModal();
  if (REV_ORIGEM === 'banco' && window.nuvem) nuvem.limparPendentes().catch(() => {});
  render();
  statusImp(n ? `${n} ${n > 1 ? 'lançamentos salvos' : 'lançamento salvo'}.` : 'Nada foi lançado.');
}

// ---------- banco (Meu Pluggy / Open Finance) ----------
// Um robô no GitHub busca as transações uma vez por dia e deixa em usuarios/{uid}/banco/pendentes.
const diasAte = d => d ? Math.ceil((new Date(d) - Date.now()) / 864e5) : 9999;
function textoProblema(x) {
  if (x.erro === 'USER_AUTHORIZATION_EXPIRED' || (x.expira && diasAte(x.expira) <= 0)) return 'a autorização venceu: renove no painel da Pluggy';
  if (x.expira && diasAte(x.expira) <= 15) return `a autorização vence em ${diasAte(x.expira)} ${diasAte(x.expira) > 1 ? 'dias' : 'dia'}`;
  if (x.erro) return 'erro na conexão (' + x.erro + ')';
  return 'com problema (' + x.status + ')';
}
const bancoOk = x => !x.erro && x.status !== 'LOGIN_ERROR' && x.status !== 'ERRO' && !(x.expira && diasAte(x.expira) <= 15);
function avisosBanco() {
  if (!window.nuvem) return '';
  const p = nuvem.info.pendentes || [], b = (nuvem.info.banco && nuvem.info.banco.bancos) || [];
  let h = '';
  if (p.length) h += `<div class="cartao" style="display:flex;align-items:center;justify-content:space-between;gap:12px"><span><b>${p.length} ${p.length > 1 ? 'transações' : 'transação'} do banco</b><br><span class="mut">chegaram para conferir</span></span><button class="preto" onclick="revisarBanco()">Conferir</button></div>`;
  const prob = b.filter(x => !bancoOk(x));
  if (prob.length) h += `<div class="cartao"><p class="salmao" style="margin:0"><b>${prob.length > 1 ? 'Bancos precisam' : 'Um banco precisa'} de atenção</b></p><p class="mut" style="margin:4px 0 8px">${prob.map(x => esc(x.nome) + ': ' + textoProblema(x)).join('<br>')}</p><button class="link" onclick="comoLigarBanco()">Como resolver</button></div>`;
  return h;
}
function revisarBanco() { revisar((nuvem.info.pendentes || []).map(x => ({ ...x })), 'banco'); }
function secaoBanco() {
  const e = window.nuvem && nuvem.info.banco;
  let h = `<h2>Banco (Open Finance)</h2><div class="cartao">`;
  if (e && e.bancos && e.bancos.length) {
    h += e.bancos.map(x => { const ok = bancoOk(x); return `<div class="linha"><span>${esc(x.nome)}<br><span class="${ok ? 'mut' : 'salmao'}" style="font-size:14px">${ok ? (x.expira ? 'autorização até ' + new Date(x.expira).toLocaleDateString('pt-BR') : 'conectado') : textoProblema(x)}</span></span><b class="${ok ? 'verde' : 'salmao'}">${ok ? 'ok' : '!'}</b></div>`; }).join('');
    h += `<p class="mut">Última busca: ${new Date(e.rodou).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. O robô busca uma vez por dia, às 8h.</p>`;
  } else h += `<p class="mut">Nenhum banco ligado ainda. Ligando pelo Meu Pluggy, os gastos da conta e do cartão (Pix, compras, boletos) chegam aqui sozinhos uma vez por dia, para você conferir.</p>`;
  return h + `<button style="width:100%" onclick="comoLigarBanco()">Como ligar meus bancos</button></div>`;
}
function comoLigarBanco() {
  abrirModal(`<h2>Ligar os seus bancos</h2>
    <p class="mut">Cada pessoa faz isso com as próprias contas. É grátis (uso pessoal do Meu Pluggy, até 5 bancos) e só permite ler os dados: ninguém consegue mexer no seu dinheiro.</p>
    <ol style="padding-left:20px;line-height:1.55;margin:10px 0">
      <li>Aqui no Porquinho, em <b>Ajustes → Sua conta</b>, crie a sua senha. O <b>nome</b> que você escolher liga o banco à sua conta.</li>
      <li>Entre em <b>meu.pluggy.ai</b>, crie uma conta e conecte os seus bancos. Cada banco pede a sua aprovação no app dele.</li>
      <li>Entre em <b>dashboard.pluggy.ai</b> com a mesma conta do Meu Pluggy. Em <b>Applications</b>, crie uma aplicação. Anote o <b>Client ID</b> e gere o <b>Client Secret</b> (ele aparece uma vez só).</li>
      <li>Na aplicação, abra <b>Demo → Connect Account</b> e escolha <b>MeuPluggy</b> (não o seu banco). Entre com a conta do Meu Pluggy. Cada banco vira um item: em <b>Connected Items</b>, copie o <b>itemId</b> de cada um.</li>
      <li>Passe o nome, o Client ID, o Client Secret e os itemIds para quem cuida do app, que guarda isso num cofre do GitHub (não fica no código).</li>
    </ol>
    <p class="mut"><b>Uma vez por ano</b> a autorização vence (o app avisa antes). Para renovar, repita o passo 4. Se o itemId mudar, passe o novo.</p>
    <div class="dupla"><button onclick="fecharModal()">Fechar</button></div>`);
}

// ---------- anexar no botão + (preenche o formulário sozinho) ----------
// Um lançamento só (comprovante, notificação): preenche o formulário para conferir e salvar.
// Vários (extrato, lista de gastos): abre a tela "Confira antes de salvar".
function anexar(files) {
  if (!files.length) return;
  const img = f => /^image\//.test(f.type) || /\.(png|jpe?g|heic|webp|gif)$/i.test(f.name);
  const imgs = files.filter(img);
  if (imgs.length === files.length) lerPrints(files, true);
  else if (!imgs.length) lerExtratos(files, true);
  else statusImp('Anexe os prints e os arquivos de extrato separadamente.');
}
function entregar(itens, origem, preencher) {
  const marcados = itens.filter(x => x.sel !== false);
  if (preencher && marcados.length === 1) return preencherForm(marcados[0], origem);
  revisar(itens, origem);
}
function preencherForm(x, origem) {
  const s = sugerir(x);
  rascunho = { tipo: s ? s[0] : x.tipo, ref: s ? s.slice(2) : '', valor: x.valor, data: x.data, desc: x.desc };
  aba = 'lancar'; render(); scrollTo(0, 0);
  statusImp('');
  const el = document.getElementById('impStatus');
  if (el) el.innerHTML = `<b class="verde">Preenchi com o que li no ${origem === 'print' ? 'print' : 'arquivo'}.</b> <span class="mut">Confira e toque em Salvar.</span>`
    + (duplicado(x) ? '<br><span class="salmao">Atenção: parece que esse lançamento já existe.</span>' : '');
  const v = document.querySelector('#f [name=valor]'); if (v) { v.style.outline = '2px solid var(--menta)'; setTimeout(() => v.style.outline = '', 2500); }
}
