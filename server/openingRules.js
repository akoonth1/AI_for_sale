// Who bids first after each auction. Shared by the server and the lobby, so keep it free of imports.
export const OPENING_RULES = [
  { id: 'winner', label: 'Winner opens', description: 'Whoever takes the last item bids first next round.' },
  { id: 'afterWinner', label: 'Next after the winner', description: 'The player seated after the winner bids first next round.' },
  { id: 'rotate', label: 'Take turns', description: 'The opening bid moves on one seat every round, whoever wins.' },
]
