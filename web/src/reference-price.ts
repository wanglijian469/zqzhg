export interface ReferencePrice {
  min_fen: number;
  max_fen?: number;
}

export interface ReferencePriceInput {
  kind: 'negotiable' | 'fixed' | 'range';
  min: string;
  max: string;
}

const yuan = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});

export function formatReferencePrice(price: ReferencePrice | null | undefined, fallback: string) {
  if (!price) return fallback;
  const min = '¥' + yuan.format(price.min_fen / 100);
  return price.max_fen == null ? min : min + '–¥' + yuan.format(price.max_fen / 100);
}

export function referencePriceInput(price?: ReferencePrice | null): ReferencePriceInput {
  return {
    kind: !price ? 'negotiable' : price.max_fen == null ? 'fixed' : 'range',
    min: price ? String(price.min_fen / 100) : '',
    max: price?.max_fen == null ? '' : String(price.max_fen / 100),
  };
}

function readFen(value: string) {
  const text = value.trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) return 0;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

// Null clears the quote and undefined means the inputs are incomplete or invalid.
export function parseReferencePrice(input: ReferencePriceInput): ReferencePrice | null | undefined {
  if (input.kind === 'negotiable') return null;
  const min = readFen(input.min);
  if (min === 0) return undefined;
  if (input.kind === 'fixed') return {min_fen: min};
  const max = readFen(input.max);
  return max > min ? {min_fen: min, max_fen: max} : undefined;
}
