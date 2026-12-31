export interface FxRateResult {
  rate: number;
  source: string;
}

export async function fetchUsdBrlForMonth(ym: string): Promise<FxRateResult> {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) {
    return { rate: 5.8, source: 'Estimativa padrão (edite se necessário)' };
  }

  try {
    const resp = await fetch(`/api/fx/usd-brl?month=${encodeURIComponent(ym)}`);
    if (resp.ok) {
      const data = (await resp.json()) as Partial<FxRateResult>;
      if (typeof data.rate === 'number' && data.rate > 1 && data.source) {
        return { rate: data.rate, source: data.source };
      }
    }
  } catch {
    // Fallback to default estimate
  }

  return { rate: 5.8, source: 'Estimativa padrão (edite se necessário)' };
}
