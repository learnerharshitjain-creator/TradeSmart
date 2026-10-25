/**
 * Official Indian Exchange & Brokerage Expense Engine (NSE / BSE Rules)
 * - Brokerage: Flat ₹5.00 per executed order
 * - STT: 0.1% on Options Sell; 0.02% on Futures Sell; 0.025% on Equity Intraday Sell; 0.1% on Equity Delivery
 * - Exchange Turnover Charges: 0.03503% on Options; 0.00173% on Futures; 0.00297% on Equity
 * - SEBI Charges: ₹10 per crore (0.0001% of turnover)
 * - Stamp Duty: 0.003% on Options Buy; 0.002% on Futures Buy; 0.015% on Equity Delivery Buy; 0.003% on Equity Intraday Buy
 * - GST: 18% on (Brokerage + Exchange Charges + SEBI Charges)
 */

export interface OrderChargeParams {
  symbol: string;
  transactionType: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  product?: string;
  exchange?: string;
}

export interface OrderExpenseBreakdown {
  brokerage: number;
  stt: number;
  exchangeTurnoverCharges: number;
  sebiCharges: number;
  stampDuty: number;
  gst: number;
  totalExpenses: number;
  turnover: number;
  isOption: boolean;
  isFuture: boolean;
  isEquity: boolean;
  formattedSummary: string;
}

export function calculateOrderExpenses(params: OrderChargeParams): OrderExpenseBreakdown {
  const { symbol, transactionType, quantity, price } = params;
  const isBuy = transactionType === 'BUY';
  const absQty = Math.abs(quantity);
  const turnover = Math.round(absQty * price * 100) / 100;

  // Detect instrument type
  const isOption = symbol.includes('CE') || symbol.includes('PE');
  const isFuture = symbol.includes('FUT') || (!isOption && (symbol.includes('27OCT') || symbol.includes('26NOV') || symbol.includes('29DEC')));
  const isEquity = !isOption && !isFuture;

  // 1. Brokerage: Exactly ₹5.00 per executed order
  const brokerage = 5.00;

  // 2. STT (Securities Transaction Tax)
  let stt = 0;
  if (isOption) {
    // 0.1% on Sell side premium turnover
    stt = !isBuy ? turnover * 0.001 : 0;
  } else if (isFuture) {
    // 0.02% on Sell side turnover
    stt = !isBuy ? turnover * 0.0002 : 0;
  } else {
    // Equity Delivery: 0.1% Buy & Sell; Intraday: 0.025% on Sell
    stt = !isBuy ? turnover * 0.00025 : 0;
  }
  stt = Math.round(stt * 100) / 100;

  // 3. Exchange Turnover Charges (NSE)
  let exchRate = 0.0003503; // Options: 0.03503%
  if (isFuture) exchRate = 0.0000173; // Futures: 0.00173%
  if (isEquity) exchRate = 0.0000297; // Equity: 0.00297%
  const exchangeTurnoverCharges = Math.round(turnover * exchRate * 100) / 100;

  // 4. SEBI Turnover Charges: ₹10 per crore (0.0001%)
  const sebiCharges = Math.round(Math.max(0.01, turnover * 0.000001) * 100) / 100;

  // 5. Stamp Duty (State Government): Buy side only
  let stampRate = 0.00003; // Options Buy: 0.003%
  if (isFuture) stampRate = 0.00002; // Futures Buy: 0.002%
  if (isEquity) stampRate = 0.00015; // Equity Buy: 0.015%
  const stampDuty = isBuy ? Math.round(turnover * stampRate * 100) / 100 : 0;

  // 6. GST: 18% on (Brokerage + Exchange Turnover Charges + SEBI Charges)
  const gstBase = brokerage + exchangeTurnoverCharges + sebiCharges;
  const gst = Math.round(gstBase * 0.18 * 100) / 100;

  // Total Statutory Expenses
  const totalExpenses = Math.round((brokerage + stt + exchangeTurnoverCharges + sebiCharges + stampDuty + gst) * 100) / 100;

  const formattedSummary = `Brokerage ₹${brokerage.toFixed(2)} | STT ₹${stt.toFixed(2)} | Exch ₹${exchangeTurnoverCharges.toFixed(2)} | GST ₹${gst.toFixed(2)} | SEBI ₹${sebiCharges.toFixed(2)} | Stamp ₹${stampDuty.toFixed(2)}`;

  return {
    brokerage,
    stt,
    exchangeTurnoverCharges,
    sebiCharges,
    stampDuty,
    gst,
    totalExpenses,
    turnover,
    isOption,
    isFuture,
    isEquity,
    formattedSummary,
  };
}
