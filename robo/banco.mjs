// Robô diário: busca as transações novas de cada pessoa no Meu Pluggy (Open Finance)
// e deixa na conta dela no Firestore (usuarios/{uid}/banco/pendentes) para ela conferir no app.
//
// Segredos (GitHub → Settings → Secrets and variables → Actions):
//   FIREBASE_SA  JSON da conta de serviço do Firebase (Configurações do projeto → Contas de serviço)
//   PLUGGY_1, PLUGGY_2, ...  um por pessoa:
//     {"nome":"<nome usado na senha do app>","clientId":"...","clientSecret":"...","itens":["<itemId>", ...]}
//
// ATENÇÃO: o repositório é público e os registros (logs) do GitHub Actions também.
// Por isso este robô nunca escreve nomes, valores ou descrições no log, só contagens.
import admin from 'firebase-admin';

const DOMINIO = '@financas-47443.firebaseapp.com';
const DIAS = 30;          // olha as transações dos últimos 30 dias (as já vistas são ignoradas)
const GUARDAR_VISTOS = 120; // dias que o robô lembra de uma transação já enviada

let db;

const dia = (d = 0) => { const x = new Date(Date.now() + d * 864e5); return x.toISOString().slice(0, 10); };

async function pluggy(apiKey, caminho) {
  const r = await fetch('https://api.pluggy.ai' + caminho, { headers: { 'X-API-KEY': apiKey } });
  if (!r.ok) throw new Error(`Pluggy ${caminho.split('?')[0].replace(/[0-9a-f-]{36}/g, '{id}')} respondeu ${r.status}`);
  return r.json();
}

async function pessoa(cfg, rotulo) {
  if (!cfg.nome || !cfg.clientId || !cfg.clientSecret || !Array.isArray(cfg.itens)) throw new Error('faltam campos (nome, clientId, clientSecret, itens)');
  let uid;
  try { uid = (await admin.auth().getUserByEmail(cfg.nome.trim().toLowerCase() + DOMINIO)).uid; }
  catch (e) { throw new Error('não achei a conta do app com esse nome: a pessoa precisa criar a senha em Ajustes com o mesmo nome'); }

  const auth = await fetch('https://api.pluggy.ai/auth', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId: cfg.clientId, clientSecret: cfg.clientSecret })
  });
  if (!auth.ok) throw new Error(`login na Pluggy falhou (${auth.status}): confira clientId e clientSecret`);
  const { apiKey } = await auth.json();

  const refPend = db.doc(`usuarios/${uid}/banco/pendentes`), refEst = db.doc(`usuarios/${uid}/banco/estado`);
  const pend = (await refPend.get()).data() || { itens: [] };
  const est = (await refEst.get()).data() || {};
  const vistos = est.vistos || {};
  // o que a pessoa já lançou (para não oferecer de novo)
  const imps = new Set();
  try { JSON.parse((await db.doc(`usuarios/${uid}`).get()).data()?.dados || '{}').lanc?.forEach(l => l.imp && imps.add(l.imp)); } catch (e) {}

  const hoje = dia(), desde = dia(-DIAS), novos = [], bancos = [];
  for (const itemId of cfg.itens) {
    let item;
    try { item = await pluggy(apiKey, `/items/${itemId}`); }
    catch (e) { bancos.push({ nome: 'Banco', status: 'ERRO', erro: 'item não encontrado (o itemId mudou?)', expira: null }); continue; }
    const nomeBanco = item.connector?.name || 'Banco';
    bancos.push({ nome: nomeBanco, status: item.status, erro: item.error?.code || '', expira: item.consentExpiresAt || null, atualizado: item.lastUpdatedAt || null });
    const contas = (await pluggy(apiKey, `/accounts?itemId=${itemId}`)).results || [];
    for (const conta of contas) {
      const cartao = conta.type === 'CREDIT';
      let q = `/v2/transactions?accountId=${conta.id}&dateFrom=${desde}`;
      while (q) {
        const r = await pluggy(apiKey, q);
        for (const t of r.results || []) {
          const data = String(t.date).slice(0, 10);
          if (data > hoje) continue;                                    // agendado ou parcela futura
          if (cartao && t.operationType === 'PAGAMENTO_FATURA') continue; // pagamento da fatura dentro do cartão
          const valor = Math.round(Math.abs(t.amount) * 100) / 100;
          if (!valor) continue;
          const desc = String(t.merchant?.name || t.description || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          // compra parcelada no cartão: o app usa isso no alerta de parcelas
          const parc = t.creditCardMetadata?.totalInstallments > 1 ? ` parcela ${t.creditCardMetadata.installmentNumber} de ${t.creditCardMetadata.totalInstallments}` : '';
          // a Pluggy pode recriar transações do cartão com outro id: também lembramos pela data+valor+descrição
          const chave = t.providerId ? 'p:' + t.providerId : `${data}|${valor.toFixed(2)}|${desc.toLowerCase()}`;
          if (vistos[t.id] || vistos[chave] || imps.has('pluggy:' + t.id)) continue;
          vistos[t.id] = vistos[chave] = hoje;
          const gasto = cartao ? t.amount > 0 : t.type === 'DEBIT';
          const nova = { valor, tipo: gasto ? 'g' : 'r', data, desc: (desc + parc).trim(), imp: 'pluggy:' + t.id, conta: `${nomeBanco} · ${cartao ? 'cartão' : 'conta'}` };
          if (!cartao && (t.operationType === 'TRANSFERENCIA_MESMA_INSTITUICAO' || /fatura/i.test(desc))) nova.sel = false;
          novos.push(nova);
        }
        q = r.next ? '/v2/transactions' + r.next : null;
      }
    }
  }
  const limite = dia(-GUARDAR_VISTOS);
  for (const k of Object.keys(vistos)) if (vistos[k] < limite) delete vistos[k];

  if (novos.length) await refPend.set({ itens: (pend.itens || []).concat(novos), em: Date.now() });
  await refEst.set({ vistos, bancos, rodou: new Date().toISOString() });
  console.log(`${rotulo}: ${bancos.length} banco(s), ${novos.length} transação(ões) nova(s)`);
}

let falhas = 0;
const pessoas = Object.keys(process.env).filter(k => /^PLUGGY_\d+$/.test(k) && process.env[k]).sort();
if (!process.env.FIREBASE_SA || !pessoas.length) {
  console.log('Ainda faltam segredos: FIREBASE_SA e pelo menos um PLUGGY_1.');
  process.exit(0);
}
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SA)) });
db = admin.firestore();
for (const k of pessoas) {
  let cfg;
  try { cfg = JSON.parse(process.env[k]); } catch (e) { console.log(`${k}: o segredo não está no formato certo (JSON)`); falhas++; continue; }
  try { await pessoa(cfg, k); } catch (e) { console.log(`${k}: ${e.message}`); falhas++; }
}
process.exit(falhas ? 1 : 0);
