// Money helpers shared by pages and the server. Amounts are whole rupees.

export const MAX_CONSULTATION_FEE = 100_000;

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** 1500 -> "₹1,500" */
export const formatINR = (rupees: number): string => inr.format(rupees);
