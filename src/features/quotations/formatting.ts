/**
 * INR currency formatting with Indian number grouping.
 *
 * Indian grouping: the rightmost group is 3 digits, then groups of 2 digits.
 * Examples:
 *   999       → ₹999.00
 *   1000      → ₹1,000.00
 *   10000     → ₹10,000.00
 *   100000    → ₹1,00,000.00
 *   1234567   → ₹12,34,567.00
 *   123456789 → ₹12,34,56,789.00
 *
 * Negative values are formatted as ₹−1,23,456.00 (with the minus sign
 * between the symbol and the digits) so they read naturally in a ledger.
 */

/**
 * Format a numeric rupee amount using Indian number grouping.
 * Always shows exactly 2 decimal places.
 *
 * @param amount - Finite number representing rupees. NaN and Infinity
 *   are treated as 0 and log a warning in development.
 */
export function formatINR(amount: number): string {
  if (!Number.isFinite(amount)) {
    if (__DEV__) {
      console.warn('formatINR received non-finite value:', amount);
    }
    amount = 0;
  }

  const negative = amount < 0;
  const abs = Math.abs(amount);

  // Split into integer and decimal parts, rounding to 2dp.
  const rounded = Math.round(abs * 100) / 100;
  const [intPart, decPart = '00'] = rounded.toFixed(2).split('.');

  const grouped = applyIndianGrouping(intPart);
  const formatted = `₹${negative ? '−' : ''}${grouped}.${decPart}`;
  return formatted;
}

/**
 * Apply Indian number grouping to a string of digits.
 * The last group has 3 digits; every preceding group has 2 digits.
 */
function applyIndianGrouping(digits: string): string {
  if (digits.length <= 3) return digits;

  // Last 3 digits form the first group from the right.
  const tail = digits.slice(-3);
  const head = digits.slice(0, -3);

  // Every 2 digits from the right of the head get a comma.
  const groups: string[] = [];
  let remaining = head;
  while (remaining.length > 2) {
    groups.unshift(remaining.slice(-2));
    remaining = remaining.slice(0, -2);
  }
  if (remaining.length > 0) {
    groups.unshift(remaining);
  }

  return [...groups, tail].join(',');
}

/**
 * Format a percentage value for display.
 * Shows up to 2 decimal places, stripping trailing zeros.
 *
 * @example formatPercent(10)   → "10%"
 * @example formatPercent(2.5)  → "2.5%"
 * @example formatPercent(0)    → "0%"
 */
export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  // Strip trailing zeros after decimal point.
  const formatted = parseFloat(value.toFixed(2)).toString();
  return `${formatted}%`;
}
