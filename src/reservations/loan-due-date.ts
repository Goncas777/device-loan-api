const LOAN_DURATION_MS = 2 * 24 * 60 * 60 * 1000;

export function calculateLoanDueDate(collectedAt: Date): Date {
  return new Date(collectedAt.getTime() + LOAN_DURATION_MS);
}
