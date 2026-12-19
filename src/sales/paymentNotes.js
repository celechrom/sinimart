// Extra lines under the payments on a receipt, as [label, amount] pairs (the printed, on-screen, WhatsApp and e-mail receipts share them):
// the final receipt lists what was paid earlier on the saved ticket; a part-payment receipt says what is left on the ticket.
export function paymentNotes(r, t, m) {
  if (r.type === 'ticket_payment')
    return r.balanceAfter != null ? [[t('Balance left on the ticket'), m(r.balanceAfter)]] : []
  return (r.priorPayments || []).map((p) => [`${t('Paid earlier')} #${p.no}`, m(p.amount)])
}
