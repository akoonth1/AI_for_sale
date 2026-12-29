// The AI styles a host can pick. Shared by the server and the lobby, so keep it free of imports.
export const AI_STYLES = [
  { id: 'normal', label: 'Normal', description: 'The balanced all-rounder.' },
  { id: 'easy', label: 'Easy', description: 'Bids and sells more or less at random.' },
  { id: 'hard', label: 'Hard', description: 'Budgets its coins and weighs the odds before selling.' },
  { id: 'frugal', label: 'Frugal investor', description: 'Passes early and hoards coins.' },
  { id: 'premium', label: 'Premium investor', description: 'Chases items 26–30 and saves them for a big top payout.' },
  { id: 'middle', label: 'Middle class', description: 'Builds a hand of 12–24 and aims for second or third.' },
  { id: 'manipulator', label: 'Price manipulator', description: 'Pushes up the price against eager bidders.' },
  { id: 'halfbid', label: 'Half-bid exploiter', description: 'Bids even amounts, which cost no extra to pass on.' },
  { id: 'opportunist', label: 'Opportunity investor', description: 'Bids only when the upgrade is worth its cost.' },
  { id: 'counter', label: 'Card counter', description: 'Tracks what has sold and saves unbeatable cards.' },
  { id: 'sacrificial', label: 'Sacrificial', description: 'Dumps low cards when payouts are close.' },
  { id: 'contrarian', label: 'Contrarian', description: 'Ducks the big rounds and contests the quiet ones.' },
]
