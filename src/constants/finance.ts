import type { BrokerName, CategorizationRule } from '../types/finance';
import { normalizeText, uid } from '../utils/formatters';

export const CATEGORIES: string[] = [
  'Alimentação',
  'Transporte',
  'Educação',
  'Saúde & Academia',
  'Assinaturas',
  'Lazer',
  'Viagens',
  'Compras',
  'Moradia & Contas',
  'Salário',
  'PIX Recebido',
  'Aporte Investimento',
  'Resgate Investimento',
  'Pagamento de Fatura',
  'Transferência Interna',
  'Outros',
];

export const AI_EXPENSE_CATEGORIES: string[] = [
  'Alimentação',
  'Transporte',
  'Educação',
  'Saúde & Academia',
  'Assinaturas',
  'Lazer',
  'Viagens',
  'Compras',
  'Moradia & Contas',
  'Outros',
];

export const INV_CLASS_ORDER: string[] = [
  'Liquidez',
  'Fundos de Investimento',
  'Renda Fixa',
  'Renda Variável',
  'Fundos Imobiliários',
  'Renda Variável (Offshore)',
  'Caixa (Offshore)',
  'Proventos a Receber',
  'Valores em Trânsito',
  'Conta Corrente',
];

export const INV_CLASS_COLORS: Record<string, string> = {
  Liquidez: '#34d399',
  'Fundos de Investimento': '#006039',
  'Renda Fixa': '#2fa06e',
  'Renda Variável': '#c9a84c',
  'Fundos Imobiliários': '#a78bfa',
  'Renda Variável (Offshore)': '#14b8a6',
  'Caixa (Offshore)': '#60a5fa',
  'Proventos a Receber': '#fbbf24',
  'Valores em Trânsito': '#fb923c',
  'Conta Corrente': '#38bdf8',
};

export const INV_BROKER_COLORS: Record<BrokerName, string> = {
  BTG: '#007a49',
  Avenue: '#c9a84c',
  Clear: '#38bdf8',
};

export const CHART_COLORS: string[] = [
  '#007a49',
  '#c9a84c',
  '#2fa06e',
  '#0ea5e9',
  '#8b5cf6',
  '#e11d48',
  '#14b8a6',
  '#eab308',
  '#3b82f6',
  '#ec4899',
  '#5ab88f',
  '#64748b',
];

export const PT_MONTHS: Record<string, string> = {
  janeiro: '01',
  fevereiro: '02',
  marco: '03',
  'março': '03',
  abril: '04',
  maio: '05',
  junho: '06',
  julho: '07',
  agosto: '08',
  setembro: '09',
  outubro: '10',
  novembro: '11',
  dezembro: '12',
};

export const EN_MONTHS: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function resolveBtgFundAssetClass(name?: string, code?: string): string {
  const normName = normalizeText(name || '');
  const cleanCode = String(code || '').trim();
  if (
    cleanCode === '29.562.673/0001-17' ||
    /BTG\s+DIGITAL\s+TESOURO\s+SELIC\s+SIMPLES|TESOURO\s+SELIC\s+SIMPLES/.test(normName)
  ) {
    return 'Liquidez';
  }
  return 'Fundos de Investimento';
}

export const BUILTIN_EXPENSE_PATTERNS: Array<{ rx: RegExp; category: string }> = [
  {
    rx: /\b(IFOOD|IFD\*|UBER EATS|RAPPI|99FOOD|PADARIA|PANIFIC|SUPERMERC|MERCADO|CARREFOUR|PAO DE ACUCAR|ASSAI|ATACADAO|SACOLAO|HORTIFRUTI|RESTAUR|PIZZ|BURGER|MCDONALD|SUBWAY|OUTBACK|STARBUCKS|CAFETERIA|CAFE\b|SUSHI|CHURRASC|ACAI|SORVET|DOCERIA|CONFEIT|LANCHON|GRILL|CANTINA|BISTRO)\b/i,
    category: 'Alimentação',
  },
  {
    rx: /\b(UBER|UBERRIDES|99APP|99POP|METRO|METR[OÔ]|CPTM|BILHETE UNICO|POSTO|AUTO POSTO|SHELL|IPIRANGA|PETROBRAS|ESTAPAR|ESTACIONAM|SEM PARAR|CONECTCAR|VELOE|PEDAGIO|ZONA AZUL|LAVA RAPIDO)\b/i,
    category: 'Transporte',
  },
  {
    rx: /\b(DROGA|DROGASIL|DROGARIA|FARMACIA|RAIA|PANVEL|PAGUE MENOS|ULTRAFARMA|TOTAL\s?PASS|SMART\s?FIT|BLUEFIT|BIO RITMO|WELLHUB|GYMPASS|LABORATORIO|FLEURY|HOSPITAL|CLINICA|ODONTO)\b/i,
    category: 'Saúde & Academia',
  },
  {
    rx: /\b(NETFLIX|SPOTIFY|HBOMAX|HBO MAX|DISNEY|APPLE\.COM|GOOGLE ONE|YOUTUBE|AMAZONPRIME|GLOBO|OPENAI|CHATGPT|CLAUDE|ICLOUD|ADOBE|MICROSOFT 365)\b/i,
    category: 'Assinaturas',
  },
  {
    rx: /\b(CINEPOLIS|CINEMARK|KINOPLEX|INGRESSO|SYMPLA|EVENTIM|ZIGPAY|CHOPP|BOTECO|POKER|KOPENHAGEN|LINDT|BACIO|HAVANNA|BAR\b)\b/i,
    category: 'Lazer',
  },
  {
    rx: /\b(MERCADOLIVRE|MERCADO LIVRE|AMAZONMKTPLC|AMAZON BR|MAGALU|MAGAZINE LUIZA|SHOPEE|SHEIN|ALIEXPRESS|RENNER|RIACHUELO|ZARA|CENTAURO|NETSHOES|RI HAPPY|KABUM|CASAS BAHIA|PONTO FRIO|FAST SHOP|PLAYSTATION)\b/i,
    category: 'Compras',
  },
  {
    rx: /\b(LATAM|AZUL LINHAS|GOL LINHAS|COPA AIRLINES|AIRBNB|BOOKING|DECOLAR|LOCALIZA|MOVIDA|UNIDAS|LOUNGEKEY|HOTEL|POUSADA)\b/i,
    category: 'Viagens',
  },
  {
    rx: /\b(INSPER|ALURA|UDEMY|COURSERA|FIAP|FGV|USP|PUC|MACKENZIE|LIVRARIA)\b/i,
    category: 'Educação',
  },
  {
    rx: /\b(ENEL|SABESP|COMGAS|VIVO|CLARO|TIM\b|ALUGUEL|CONDOMINIO|IPTU|PETZ|COBASI)\b/i,
    category: 'Moradia & Contas',
  },
];

export function getDefaultRules(): CategorizationRule[] {
  const pairs: Array<[string, string]> = [
    ['IFOOD', 'Alimentação'],
    ['IFD*', 'Alimentação'],
    ['RESTAURANTE', 'Alimentação'],
    ['PADARIA', 'Alimentação'],
    ['SUPERMERCADO', 'Alimentação'],
    ['UBER', 'Transporte'],
    ['99APP', 'Transporte'],
    ['METRO', 'Transporte'],
    ['AUTO POSTO', 'Transporte'],
    ['LOCALIZA', 'Transporte'],
    ['ALURA', 'Educação'],
    ['UDEMY', 'Educação'],
    ['COURSERA', 'Educação'],
    ['TOTAL PASS', 'Saúde & Academia'],
    ['DROGASIL', 'Saúde & Academia'],
    ['DROGARIA', 'Saúde & Academia'],
    ['FARMACIA', 'Saúde & Academia'],
    ['SPOTIFY', 'Assinaturas'],
    ['NETFLIX', 'Assinaturas'],
    ['APPLE.COM', 'Assinaturas'],
    ['GOOGLE ONE', 'Assinaturas'],
    ['YOUTUBE', 'Assinaturas'],
    ['AMAZONPRIME', 'Assinaturas'],
    ['CINEMA', 'Lazer'],
    ['INGRESSO', 'Lazer'],
    ['SYMPLA', 'Lazer'],
    ['AIRBNB', 'Viagens'],
    ['BOOKING', 'Viagens'],
    ['HOTEL', 'Viagens'],
    ['LATAM', 'Viagens'],
    ['AZUL', 'Viagens'],
    ['GOL', 'Viagens'],
    ['DECOLAR', 'Viagens'],
    ['MERCADOLIVRE', 'Compras'],
    ['AMAZONMKTPLC', 'Compras'],
    ['ENEL', 'Moradia & Contas'],
    ['SABESP', 'Moradia & Contas'],
    ['VIVO', 'Moradia & Contas'],
    ['CLARO', 'Moradia & Contas'],
    ['ALUGUEL', 'Moradia & Contas'],
    ['CONDOMINIO', 'Moradia & Contas'],
    ['REMUNERACAO/SALARIO', 'Salário'],
    ['SALARIO', 'Salário'],
  ];
  return pairs.map(([keyword, category]) => ({ id: uid(), keyword, category }));
}
