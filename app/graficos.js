// Gráficos da Análise, alertas inteligentes e planejamento do mês.
// Cores dos gráficos: os mesmos matizes do design, em tons validados para o fundo escuro
// (faixa de luminosidade, daltonismo e contraste conferidos com o validador de paletas).
const COR_GRAF = ['#4c88d3', '#c04732', '#b39000', '#00906c']; // grupos, na ordem fixa
const COR_OUTROS = '#6E6E6A';
const COR_RENDA = '#00906c', COR_GASTO = '#c04732';

const Rk = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + (a >= 1000 ? 'R$ ' + (a / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : 'R$ ' + Math.round(a)); };
const diasNoMes = m => { const [a, b] = m.split('-').map(Number); return new Date(a, b, 0).getDate(); };

// ---------- gráficos ----------
function graficosHTML() {
  const total = gastoMes(M);
  let h = '<h2>Gastos do mês</h2>';
  if (!total) h += '<p class="mut">Nenhum gasto lançado neste mês.</p>';
  else {
    let fatias = S.grupos.map((g, i) => ({ nome: g.nome, v: S.cats.filter(c => c.grupo === g.id).reduce((s, c) => s + gastoCat(M, c.id), 0), cor: COR_GRAF[i] || null }));
    const extra = fatias.filter(f => !f.cor); fatias = fatias.filter(f => f.cor);
    const vOutros = extra.reduce((s, f) => s + f.v, 0) + soma(doMes(M).filter(l => l.tipo === 'g' && !cat(l.ref)));
    if (vOutros) fatias.push({ nome: 'Outros', v: vOutros, cor: COR_OUTROS });
    fatias = fatias.filter(f => f.v > 0);
    const r = 70, C = 2 * Math.PI * r, gap = fatias.length > 1 ? 2 : 0;
    let acc = 0;
    const segs = fatias.map(f => {
      const len = f.v / total * C, d = Math.max(0.5, len - gap);
      const s = `<circle cx="90" cy="90" r="${r}" fill="none" stroke="${f.cor}" stroke-width="22" stroke-dasharray="${d} ${C - d}" stroke-dashoffset="${-acc}" transform="rotate(-90 90 90)" data-tip="${esc(f.nome)} · ${R(f.v)} · ${pct(f.v, total)}%" style="cursor:pointer"/>`;
      acc += len; return s;
    }).join('');
    h += `<div class="cartao graf" style="display:flex;align-items:center;gap:16px;flex-wrap:wrap">
      <svg viewBox="0 0 180 180" width="160" height="160" role="img" aria-label="Gastos do mês por grupo">${segs}
        <text x="90" y="84" text-anchor="middle" fill="var(--sub)" font-size="12" font-family="inherit">Total</text>
        <text x="90" y="104" text-anchor="middle" fill="var(--texto)" font-size="17" font-weight="800" font-family="inherit">R$ ${Math.round(total).toLocaleString('pt-BR')}</text></svg>
      <div style="flex:1;min-width:150px;display:flex;flex-direction:column;gap:8px">${fatias.map(f => `
        <div style="display:flex;align-items:center;gap:8px;font-size:14px"><span style="width:10px;height:10px;border-radius:5px;background:${f.cor};flex:none"></span>
          <span style="flex:1">${esc(f.nome)}</span><span class="num" style="font-weight:700">${R(f.v)}</span><span class="mut num" style="width:38px;text-align:right">${pct(f.v, total)}%</span></div>`).join('')}</div>
      <p class="mut leitura" style="width:100%;margin:0">Toque numa fatia para ver o valor.</p></div>`;
  }

  // últimos 6 meses: renda x gastos
  const meses = []; for (let i = 5; i >= 0; i--) meses.push(moverMes(M, -i));
  const dados = meses.map(m => ({ m, r: rendaMes(m), g: gastoMes(m) }));
  const max = Math.max(1, ...dados.map(d => Math.max(d.r, d.g)));
  const W = 340, H = 170, L = 60, B = 24, T = 8, larg = (W - L) / 6;
  const y = v => T + (H - T - B) * (1 - v / max);
  const barra = (x, v, cor) => { const top = y(v), alt = H - B - top; if (alt < 0.5) return ''; const rr = Math.min(4, alt); return `<path d="M${x},${H - B} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + 10 - rr} Q${x + 10},${top} ${x + 10},${top + rr} V${H - B} Z" fill="${cor}"/>`; };
  const grade = [0, 0.5, 1].map(f => `<line x1="${L}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#2E2E2E" stroke-width="1"/><text x="${L - 6}" y="${y(max * f) + 4}" text-anchor="end" fill="var(--sub)" font-size="10" font-family="inherit">${Rk(max * f)}</text>`).join('');
  const cols = dados.map((d, i) => {
    const cx = L + larg * i + larg / 2;
    return barra(cx - 11, d.r, COR_RENDA) + barra(cx + 1, d.g, COR_GASTO)
      + `<text x="${cx}" y="${H - 6}" text-anchor="middle" fill="${d.m === M ? 'var(--texto)' : 'var(--sub)'}" font-size="11" font-weight="${d.m === M ? 700 : 400}" font-family="inherit">${MESES[d.m.slice(5) - 1].slice(0, 3)}</text>`
      + `<rect x="${L + larg * i}" y="0" width="${larg}" height="${H}" fill="transparent" style="cursor:pointer" data-tip="${mesCurto(d.m)} · Renda ${R(d.r)} · Gastos ${R(d.g)} · Saldo ${R(d.r - d.g)}"/>`;
  }).join('');
  h += `<h2>Últimos 6 meses</h2><div class="cartao graf">
    <div style="display:flex;gap:14px;font-size:13px;margin-bottom:6px"><span style="display:flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:5px;background:${COR_RENDA}"></span>Renda</span><span style="display:flex;align-items:center;gap:6px"><span style="width:10px;height:10px;border-radius:5px;background:${COR_GASTO}"></span>Gastos</span></div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Renda e gastos dos últimos 6 meses">${grade}${cols}</svg>
    <p class="mut leitura" style="margin:4px 0 0">Toque num mês para ver os números.</p>
    <details style="margin-top:6px"><summary class="mut" style="cursor:pointer">Ver em tabela</summary><div class="lista" style="padding:0;background:none">${dados.map(d => `<div class="linha" style="font-size:14px"><span>${mesCurto(d.m)}</span><span class="num">${R(d.r)} · <span class="salmao">${R(d.g)}</span></span></div>`).join('')}</div></details></div>`;

  // saldo ao longo do mês
  const atual = M === hoje().slice(0, 7), N = atual ? +hoje().slice(8) : diasNoMes(M);
  if (M <= hoje().slice(0, 7)) {
    const ls = doMes(M); let s = 0; const pts = [];
    for (let d = 1; d <= N; d++) { const dd = M + '-' + String(d).padStart(2, '0'); ls.filter(l => l.data === dd).forEach(l => s += l.tipo === 'r' ? l.valor : -l.valor); pts.push(s); }
    const lo = Math.min(0, ...pts), hi = Math.max(1, ...pts), W2 = 340, H2 = 150, L2 = 60, B2 = 20, T2 = 10, total = diasNoMes(M);
    const X = d => L2 + (W2 - L2 - 6) * (d - 1) / Math.max(1, total - 1), Y = v => T2 + (H2 - T2 - B2) * (1 - (v - lo) / (hi - lo || 1));
    const linha = pts.map((v, i) => (i ? 'L' : 'M') + X(i + 1).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
    h += `<h2>Saldo ao longo do mês</h2><div class="cartao graf saldo" data-pts="${pts.map(v => v.toFixed(2)).join(',')}" data-x0="${L2}" data-w="${W2 - L2 - 6}" data-total="${total}" data-lo="${lo}" data-hi="${hi}">
      <svg viewBox="0 0 ${W2} ${H2}" width="100%" role="img" aria-label="Saldo acumulado dia a dia" style="touch-action:pan-y">
        <line x1="${L2}" x2="${W2}" y1="${Y(0)}" y2="${Y(0)}" stroke="#3A3A3A" stroke-width="1"/>
        <text x="${L2 - 6}" y="${Y(hi) + 4}" text-anchor="end" fill="var(--sub)" font-size="10" font-family="inherit">${Rk(hi)}</text>
        <text x="${L2 - 6}" y="${Y(0) + 4}" text-anchor="end" fill="var(--sub)" font-size="10" font-family="inherit">R$ 0</text>
        ${lo < 0 ? `<text x="${L2 - 6}" y="${Y(lo) + 4}" text-anchor="end" fill="var(--sub)" font-size="10" font-family="inherit">${Rk(lo)}</text>` : ''}
        <text x="${L2}" y="${H2 - 4}" fill="var(--sub)" font-size="10" font-family="inherit">dia 1</text>
        <text x="${W2 - 6}" y="${H2 - 4}" text-anchor="end" fill="var(--sub)" font-size="10" font-family="inherit">dia ${total}</text>
        <path d="${linha}" fill="none" stroke="${COR_RENDA}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <line class="mira" x1="0" x2="0" y1="${T2}" y2="${H2 - B2}" stroke="var(--sub)" stroke-width="1" visibility="hidden"/>
        <circle class="ponto" r="5" fill="${COR_RENDA}" stroke="#1F1F1F" stroke-width="2" visibility="hidden"/>
      </svg>
      <p class="mut leitura" style="margin:4px 0 0">Saldo hoje: <b style="color:var(--texto)">${R(pts[pts.length - 1] || 0)}</b>. Arraste o dedo no gráfico para ver cada dia.</p></div>`;
  }
  return h;
}

// liga o toque/hover dos gráficos (chamado depois que a tela da Análise é desenhada)
function ligarGraficos() {
  document.querySelectorAll('.graf').forEach(g => {
    const leit = g.querySelector('.leitura');
    g.querySelectorAll('[data-tip]').forEach(el => {
      const mostrar = () => { leit.innerHTML = `<b style="color:var(--texto)">${el.dataset.tip}</b>`; g.querySelectorAll('[data-tip]').forEach(o => o.style.opacity = o === el || o.tagName === 'rect' ? '' : '.45'); };
      el.addEventListener('pointerenter', mostrar); el.addEventListener('click', mostrar);
    });
    g.addEventListener('pointerleave', () => g.querySelectorAll('[data-tip]').forEach(o => o.style.opacity = ''));
  });
  const s = document.querySelector('.graf.saldo'); if (!s) return;
  const svg = s.querySelector('svg'), pts = s.dataset.pts.split(',').map(Number), total = +s.dataset.total;
  const x0 = +s.dataset.x0, w = +s.dataset.w, lo = +s.dataset.lo, hi = +s.dataset.hi, leit = s.querySelector('.leitura');
  const mira = s.querySelector('.mira'), ponto = s.querySelector('.ponto');
  const mover = e => {
    const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * 340;
    const d = Math.min(pts.length, Math.max(1, Math.round((vx - x0) / w * (total - 1)) + 1));
    const x = x0 + w * (d - 1) / Math.max(1, total - 1), y = 10 + (150 - 10 - 20) * (1 - (pts[d - 1] - lo) / (hi - lo || 1));
    mira.setAttribute('x1', x); mira.setAttribute('x2', x); mira.setAttribute('visibility', 'visible');
    ponto.setAttribute('cx', x); ponto.setAttribute('cy', y); ponto.setAttribute('visibility', 'visible');
    leit.innerHTML = `Dia ${d}: <b style="color:var(--texto)">${R(pts[d - 1])}</b>`;
  };
  svg.addEventListener('pointermove', mover); svg.addEventListener('pointerdown', mover);
}

// ---------- alertas inteligentes ----------
function mesesAntes(m, n) { const r = []; for (let i = 1; i <= 12 && r.length < n; i++) { const x = moverMes(m, -i); if (doMes(x).length) r.push(x); } return r; }
function alertas(m) {
  const lista = [], gastos = S.lanc.filter(l => l.tipo === 'g'), doM = gastos.filter(l => l.data.slice(0, 7) === m);
  const chave = l => typeof chaveDesc === 'function' ? chaveDesc(l.desc) : '';

  // assinaturas e cobranças recorrentes: mesma descrição em 2+ dos últimos 3 meses, com valor parecido
  const janela = [m, moverMes(m, -1), moverMes(m, -2)], porChave = {};
  gastos.filter(l => janela.includes(l.data.slice(0, 7)) && l.desc && l.desc !== 'Fixo do mês').forEach(l => { const k = chave(l); if (k.length >= 3) (porChave[k] = porChave[k] || []).push(l); });
  const recorr = Object.values(porChave).filter(ls => {
    const ms = new Set(ls.map(l => l.data.slice(0, 7))); if (ms.size < 2) return false;
    const vs = ls.map(l => l.valor), mn = Math.min(...vs), mx = Math.max(...vs); return mx <= mn * 1.03; // assinatura cobra praticamente o mesmo valor
  }).map(ls => ({ nome: ls[ls.length - 1].desc, valor: ls.sort((a, b) => b.data.localeCompare(a.data))[0].valor }));
  if (recorr.length) lista.push({ tipo: 'Assinaturas', titulo: `${recorr.length} ${recorr.length > 1 ? 'cobranças recorrentes' : 'cobrança recorrente'}: ${R(recorr.reduce((s, x) => s + x.valor, 0))} por mês`,
    texto: recorr.slice(0, 6).map(x => `${esc(x.nome)} (${R(x.valor)})`).join(', ') + '. Vale conferir se você ainda usa todas.' });

  // parcelas: "parcela 3 de 10", "PARC 03/10"
  doM.forEach(l => {
    const p = String(l.desc).match(/parc\w*\.?\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})/i) || String(l.desc).match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\s*$/);
    if (!p) return; const k = +p[1], n = +p[2]; if (!(n >= 2 && n <= 60 && k >= 1 && k <= n)) return;
    lista.push({ tipo: 'Parcela', titulo: `${esc(l.desc.replace(p[0], '').trim() || 'Compra parcelada')}: parcela ${k} de ${n}`,
      texto: k < n ? `Faltam ${n - k} ${n - k > 1 ? 'parcelas' : 'parcela'} de ${R(l.valor)} (${R((n - k) * l.valor)} no total).` : 'Esta é a última parcela.' });
  });

  // cobrança repetida: mesmo valor e mesma descrição com até 2 dias de diferença
  const vistos = new Set();
  doM.forEach(a => doM.forEach(b => {
    if (a === b || a.id > b.id || !a.desc || a.desc === 'Fixo do mês' || a.valor < 5) return;
    if (Math.abs(a.valor - b.valor) > 0.005 || chave(a) !== chave(b)) return;
    if (Math.abs(new Date(a.data) - new Date(b.data)) > 2 * 864e5) return;
    const k = chave(a) + a.valor; if (vistos.has(k)) return; vistos.add(k);
    lista.push({ tipo: 'Repetida', titulo: `Possível cobrança repetida: ${esc(a.desc)}`, texto: `${R(a.valor)} em ${dm(a.data)} e em ${dm(b.data)}. Confira no extrato se foi cobrado duas vezes.` });
  }));

  // fora do padrão: categoria bem acima da média dos meses anteriores
  const ant = mesesAntes(m, 3);
  if (ant.length) S.cats.forEach(c => {
    const a = gastoCat(m, c.id), med = ant.reduce((s, x) => s + gastoCat(x, c.id), 0) / ant.length;
    const acima = med > 0 && a > med * 1.3 && a - med >= 50;
    if (acima) lista.push({ tipo: 'Fora do padrão', titulo: `${esc(c.nome)} está ${Math.round((a / med - 1) * 100)}% acima da sua média`, texto: `${R(a)} este mês contra ${R(med)} de média. Voltando à média, sobram ${R(a - med)}.` });
    // um gasto único muito maior que o normal nessa categoria
    const hist = gastos.filter(l => l.ref === c.id && ant.includes(l.data.slice(0, 7)));
    if (!acima && hist.length >= 3) { const tk = soma(hist) / hist.length; gastos.filter(l => l.ref === c.id && l.data.slice(0, 7) === m && l.valor >= 100 && l.valor >= tk * 3).forEach(l => lista.push({ tipo: 'Fora do padrão', titulo: `Gasto alto em ${esc(c.nome)}: ${R(l.valor)}`, texto: `${esc(l.desc || 'Sem descrição')} em ${dm(l.data)}. Normalmente seus gastos aqui ficam perto de ${R(tk)}.` })); }
  });

  // limites e plano
  S.metas.filter(x => x.tipo === 'limite').forEach(x => { const c = cat(x.cat), v = c ? gastoCat(m, c.id) : 0; if (c && v > x.valor) lista.push({ tipo: 'Limite', titulo: `${esc(c.nome)} passou do limite`, texto: `${R(v)} de ${R(x.valor)} (passou ${R(v - x.valor)}).` }); });
  const pl = (S.planos || {})[m];
  if (pl) S.grupos.filter(g => !ehPoupanca(g.id)).forEach(g => { const prev = (pl.grupos || {})[g.id] || 0, real = gastoGrupo(m, g.id); if (prev > 0 && real > prev) lista.push({ tipo: 'Plano', titulo: `${esc(g.nome)} passou do planejado`, texto: `${R(real)} de ${R(prev)} planejados (passou ${R(real - prev)}).` }); });
  return lista;
}
function alertaHTML(a) { return `<div class="linha" style="align-items:flex-start"><span><span class="mut" style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em">${a.tipo}</span><br><b style="font-weight:600">${a.titulo}</b><br><span class="mut">${a.texto}</span></span></div>`; }
function alertasResumoHTML() {
  const l = alertas(M); if (!l.length) return '';
  return `<h2>Atenção <span class="mut">${l.length} ${l.length > 1 ? 'alertas' : 'alerta'}</span></h2><div class="lista">${l.slice(0, 3).map(alertaHTML).join('')}</div>`
    + (l.length > 3 ? `<button style="width:100%" onclick="verAlertas()">Ver todos os alertas</button>` : '');
}
function verAlertas() { abrirModal(`<h2>Alertas de ${nomeMes(M)}</h2><div class="lista">${alertas(M).map(alertaHTML).join('') || '<p class="mut">Nada fora do normal.</p>'}</div><div class="dupla"><button onclick="fecharModal()">Fechar</button></div>`); }
function alertasAnaliseHTML() {
  const l = alertas(M);
  return `<h2>Alertas</h2>` + (l.length ? `<div class="lista">${l.map(alertaHTML).join('')}</div>` : '<p class="mut">Nada fora do normal neste mês: sem cobranças repetidas, assinaturas novas ou gastos acima do padrão.</p>');
}

// ---------- planejamento do mês ----------
const gastoGrupo = (m, gid) => S.cats.filter(c => c.grupo === gid).reduce((s, c) => s + gastoCat(m, c.id), 0);
const arred = v => Math.round(v / 10) * 10;
function sugestaoPlano(m) {
  const ant = mesesAntes(m, 3), media = f => ant.length ? ant.reduce((s, x) => s + f(x), 0) / ant.length : 0;
  const fixas = S.fontes.filter(f => f.fixa).reduce((s, f) => s + (f.valor || 0), 0);
  const grupos = {};
  S.grupos.forEach(g => {
    const fixos = S.cats.filter(c => c.grupo === g.id).reduce((s, c) => s + (c.fixo || 0), 0);
    grupos[g.id] = arred(Math.max(fixos, media(x => gastoGrupo(x, g.id))));
  });
  return { renda: arred(Math.max(fixas, media(rendaMes))), grupos };
}
function editarPlano() {
  const atual = (S.planos || {})[M] || sugestaoPlano(M), anterior = (S.planos || {})[moverMes(M, -1)];
  abrirModal(`<h2>Plano de ${nomeMes(M)}</h2>
    <p class="mut">Quanto você prevê receber e gastar em cada grupo. Já vem sugerido pelas contas fixas e pela média dos últimos meses.</p>
    <label>Renda prevista (R$)</label><input name="renda" inputmode="decimal" value="${fmtIn(atual.renda)}">
    ${S.grupos.map(g => `<label>${esc(g.nome)} (R$)</label><input name="g_${g.id}" inputmode="decimal" value="${fmtIn((atual.grupos || {})[g.id] || 0)}">`).join('')}
    ${anterior ? '<button style="width:100%;margin-bottom:8px" id="copiar">Copiar o plano do mês anterior</button>' : ''}
    <div class="dupla"><button onclick="fecharModal()">Cancelar</button>${(S.planos || {})[M] ? '<button id="apg">Apagar</button>' : ''}<button class="preto" id="slv">Salvar</button></div>`);
  const q = n => $('#modal [name="' + n + '"]');
  if (anterior) $('#copiar').onclick = () => { q('renda').value = fmtIn(anterior.renda); S.grupos.forEach(g => q('g_' + g.id).value = fmtIn((anterior.grupos || {})[g.id] || 0)); };
  $('#slv').onclick = () => {
    const p = { renda: lerValor(q('renda').value), grupos: {} };
    S.grupos.forEach(g => p.grupos[g.id] = lerValor(q('g_' + g.id).value));
    (S.planos = S.planos || {})[M] = p; salvar(); fecharModal(); render();
  };
  if ($('#apg')) $('#apg').onclick = () => { delete S.planos[M]; salvar(); fecharModal(); render(); };
}
// grupo de poupança (todas as categorias do tipo Guardar): guardar mais que o previsto é bom, e não conta como gasto
const ehPoupanca = gid => { const cs = S.cats.filter(c => c.grupo === gid); return cs.length > 0 && cs.every(c => c.regra === 'g'); };
function contasPlano(m) {
  const p = (S.planos || {})[m]; if (!p) return null;
  const gs = S.grupos.filter(g => !ehPoupanca(g.id));
  const prevGastos = gs.reduce((s, g) => s + ((p.grupos || {})[g.id] || 0), 0), real = gs.reduce((s, g) => s + gastoGrupo(m, g.id), 0);
  const prevTudo = Object.values(p.grupos || {}).reduce((s, v) => s + v, 0);
  const atual = m === hoje().slice(0, 7), restamDias = atual ? diasNoMes(m) - +hoje().slice(8) + 1 : 0;
  const pode = Math.max(0, prevGastos - real);
  return { p, prevGastos, real, pode, porDia: restamDias ? pode / restamDias : 0, restamDias, sobra: p.renda - prevTudo };
}
function planoHTML() {
  const c = contasPlano(M);
  let h = '<h2>Plano do mês</h2>';
  if (!c) return h + `<div class="cartao"><p class="mut" style="margin-top:0">Diga quanto prevê receber e gastar em ${nomeMes(M)}. O app mostra previsto contra realizado e quanto ainda dá para gastar.</p><button class="preto" style="width:100%" onclick="editarPlano()">Montar o plano</button></div>`;
  const rr = rendaMes(M);
  h += `<div class="cartao">
    <div style="display:flex;flex-direction:column;gap:2px"><span class="mut">Ainda pode gastar</span><span class="grande num" style="font-size:32px">${R(c.pode)}</span>
    ${c.porDia ? `<span class="mut">${R(c.porDia)} por dia nos ${c.restamDias} ${c.restamDias > 1 ? 'dias' : 'dia'} que faltam</span>` : ''}</div>
    <div class="linha" style="margin-top:10px"><span>Renda</span><span class="num">${R(rr)} <span class="mut">de ${R(c.p.renda)}</span></span></div>
    ${S.grupos.map((g, i) => { const prev = (c.p.grupos || {})[g.id] || 0, real = gastoGrupo(M, g.id); if (!prev && !real) return '';
      return `<div style="padding:8px 0;border-bottom:1px solid var(--linha)"><div style="display:flex;justify-content:space-between;font-size:15px"><span>${esc(g.nome)}</span><span class="num"><b>${R(real)}</b> <span class="mut">de ${R(prev)}</span></span></div>
        ${ehPoupanca(g.id)
          ? barra(pct(real, prev || real), COR_RENDA) + (real > prev ? `<span class="verde" style="font-size:13px">guardou ${R(real - prev)} a mais</span>` : '')
          : barra(pct(real, prev || real), real > prev ? COR_GASTO : (COR_GRAF[i] || COR_OUTROS)) + (real > prev ? `<span class="salmao" style="font-size:13px">passou ${R(real - prev)}</span>` : '')}</div>`; }).join('')}
    <div class="linha sem" style="padding-top:10px"><span>Sobra prevista no fim do mês</span><b class="num ${c.sobra < 0 ? 'salmao' : 'verde'}">${R(c.sobra)}</b></div>
    <button style="width:100%;margin-top:10px" onclick="editarPlano()">Editar o plano</button></div>`;
  return h;
}
function resumoPlanoHTML() {
  const c = contasPlano(M); if (!c) return '';
  return `<button class="cartao bloco" style="display:flex;flex-direction:row;justify-content:space-between;align-items:center;width:100%;padding:14px 16px;background:var(--cartao);border-radius:20px" onclick="ir('metas')">
    <span><span class="mut">Pelo plano, ainda pode gastar</span><br><b class="num" style="font-size:19px">${R(c.pode)}</b>${c.porDia ? ` <span class="mut">· ${R(c.porDia)}/dia</span>` : ''}</span><span style="color:#7A7A76">›</span></button>`;
}
