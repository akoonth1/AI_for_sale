// Bidding amounts, shared by the rules, the AI players and the client.
export const BID_STEP = 1000

// Passing keeps half your bid (rounded down) and pays the rest.
export function passCost(bid) {
  const bills = bid / BID_STEP
  return (bills - Math.floor(bills / 2)) * BID_STEP
}
