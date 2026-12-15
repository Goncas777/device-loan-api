type LoanForOverdueCheck = {
  status: string;
  dueAt?: string;
};

export function isLoanOverdue(loan: LoanForOverdueCheck, now: Date): boolean {
  return (
    loan.status === "collected" &&
    loan.dueAt !== undefined &&
    now.getTime() > new Date(loan.dueAt).getTime()
  );
}
