import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_CATEGORIES = [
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

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseJsonArrayFromText(rawText: string | undefined): Array<{
  idx: number;
  merchant: string;
  category: string;
  confidence: 'alta' | 'media' | 'baixa';
}> {
  if (!rawText) throw new Error('Resposta vazia da IA.');
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) cleaned = fenceMatch[1].trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('A IA não retornou uma lista JSON válida.');
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1));
  if (!Array.isArray(parsed)) {
    throw new Error('Formato de resposta inválido.');
  }
  return parsed.map((item) => {
    const rawCat = String(item?.category || 'Outros').trim();
    const category = ALLOWED_CATEGORIES.includes(rawCat) ? rawCat : 'Outros';
    const rawConf = String(item?.confidence || 'media').toLowerCase();
    const confidence: 'alta' | 'media' | 'baixa' =
      rawConf === 'alta' || rawConf === 'media' || rawConf === 'baixa'
        ? rawConf
        : 'media';
    return {
      idx: Number(item?.idx),
      merchant: String(item?.merchant || '').slice(0, 120),
      category,
      confidence,
    };
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/categorize', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chave da API do Gemini não configurada no servidor. Verifique o painel Settings > Secrets.',
        });
        return;
      }

      const { items, userExamples, useSearch } = req.body ?? {};
      if (!Array.isArray(items) || items.length === 0 || items.length > 30) {
        res.status(400).json({ error: 'Envie entre 1 e 30 itens por lote.' });
        return;
      }

      const sanitizedItems = items.map((it: unknown, idx: number) => {
        const obj = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
        return {
          idx,
          sampleDesc: String(obj.sampleDesc || '').slice(0, 140),
          key: String(obj.key || '').slice(0, 100),
          totalAmount: Number(obj.totalAmount) || 0,
          count: Math.max(1, Math.min(999, Number(obj.count) || 1)),
        };
      });

      const safeExamples = Array.isArray(userExamples)
        ? userExamples
            .slice(0, 35)
            .map((e) => String(e || '').slice(0, 120))
            .filter(Boolean)
        : [];

      const itemsText = sanitizedItems
        .map(
          (g) =>
            `${g.idx}|${g.sampleDesc}|${g.key}|R$ ${g.totalAmount.toFixed(2)} (${g.count}x)`
        )
        .join('\n');

      const systemInstruction =
        'Você é um assistente financeiro brasileiro especialista em extratos bancários e faturas de cartão de crédito. ' +
        `Classifique cada lançamento em EXATAMENTE UMA das categorias permitidas: [${ALLOWED_CATEGORIES.join(', ')}]. ` +
        'Identifique estabelecimentos mesmo quando o nome vier truncado na fatura. ' +
        'Se for pessoa física sem contexto claro, CNPJ numérico ou nome impossível de identificar, mantenha "Outros" com confiança "baixa". ' +
        'Responda APENAS com um array JSON válido no formato: ' +
        '[{"idx":0,"merchant":"Nome provável do estabelecimento e breve ramo","category":"Categoria exata da lista","confidence":"alta|media|baixa"}]';

      const promptParts = [
        safeExamples.length > 0
          ? `Exemplos de como este usuário já categoriza seus gastos:\n${safeExamples.join('\n')}`
          : '',
        `Itens (formato: idx|descricao_original|nome_limpo|valor_total):\n${itemsText}`,
      ].filter(Boolean);

      const userPrompt = promptParts.join('\n\n');

      const useWebSearch = Boolean(useSearch);
      const interaction = await ai.interactions.create(
        useWebSearch
          ? {
              model: 'gemini-helium',
              input: userPrompt,
              system_instruction: systemInstruction,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: 'low' },
              store: false,
            }
          : {
              model: 'gemini-helium',
              input: userPrompt,
              system_instruction: systemInstruction,
              generation_config: { thinking_level: 'low' },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      idx: { type: 'integer' },
                      merchant: { type: 'string' },
                      category: { type: 'string' },
                      confidence: { type: 'string' },
                    },
                    required: ['idx', 'merchant', 'category', 'confidence'],
                  },
                },
              },
              store: false,
            }
      );

      const results = parseJsonArrayFromText(interaction.output_text);
      res.json({ results });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Erro ao categorizar lançamentos com IA.';
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/fx/usd-brl', async (req, res) => {
    const month = String(req.query.month || '').trim();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'Parâmetro month inválido. Use YYYY-MM.' });
      return;
    }

    const [yr, mo] = month.split('-').map(Number);
    const lastDayOfMonth = new Date(yr, mo, 0);
    const today = new Date();
    const endDate = lastDayOfMonth > today ? today : lastDayOfMonth;
    const startDate = new Date(endDate.getTime() - 10 * 86400 * 1000);

    const pad2 = (n: number) => String(n).padStart(2, '0');
    const fmtMdy = (d: Date) =>
      `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${d.getFullYear()}`;
    const fmtYmd = (d: Date) =>
      `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;

    // 1) Banco Central do Brasil (PTAX)
    try {
      const bcbUrl = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='${fmtMdy(startDate)}'&@dataFinalCotacao='${fmtMdy(endDate)}'&$format=json&$orderby=dataHoraCotacao%20desc&$top=1`;
      const resp = await fetch(bcbUrl, { signal: AbortSignal.timeout(7000) });
      if (resp.ok) {
        const data = (await resp.json()) as {
          value?: Array<{
            cotacaoVenda?: number;
            cotacaoCompra?: number;
            dataHoraCotacao?: string;
          }>;
        };
        const item = data?.value?.[0];
        const rate = Number(item?.cotacaoVenda || item?.cotacaoCompra);
        if (rate > 1) {
          const dt = String(item?.dataHoraCotacao || '').slice(0, 10);
          const [y, m, d] = dt.split('-');
          res.json({
            rate: Number(rate.toFixed(4)),
            source: `PTAX BCB (${d}/${m}/${y})`,
          });
          return;
        }
      }
    } catch {
      // Fall through to AwesomeAPI
    }

    // 2) AwesomeAPI historical window
    try {
      const url2 = `https://economia.awesomeapi.com.br/json/daily/USD-BRL/10?start_date=${fmtYmd(startDate)}&end_date=${fmtYmd(endDate)}`;
      const resp2 = await fetch(url2, { signal: AbortSignal.timeout(7000) });
      if (resp2.ok) {
        const arr = (await resp2.json()) as Array<{ bid?: string; ask?: string }>;
        const rate = Number(arr?.[0]?.bid || arr?.[0]?.ask);
        if (rate > 1) {
          res.json({
            rate: Number(rate.toFixed(4)),
            source: 'AwesomeAPI (fechamento do mês)',
          });
          return;
        }
      }
    } catch {
      // Fall through to latest quote
    }

    // 3) AwesomeAPI latest USD/BRL
    try {
      const resp3 = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL', {
        signal: AbortSignal.timeout(7000),
      });
      if (resp3.ok) {
        const obj = (await resp3.json()) as { USDBRL?: { bid?: string; ask?: string } };
        const rate = Number(obj?.USDBRL?.bid || obj?.USDBRL?.ask);
        if (rate > 1) {
          res.json({
            rate: Number(rate.toFixed(4)),
            source: 'AwesomeAPI (cotação atual)',
          });
          return;
        }
      }
    } catch {
      // Fall through to default estimate
    }

    res.json({
      rate: 5.8,
      source: 'Estimativa padrão (edite se necessário)',
    });
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GGG Financials server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
