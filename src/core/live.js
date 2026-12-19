// The newest copy of the shop data and whether a payment is on screen, for code outside React
// (error reports, owner alerts, the auto sign-out timer). Set by the data store and the till.
let latest = null,
  paying = false
export const latestDb = () => latest
export const setLatestDb = (db) => {
  latest = db
}
export const paymentOpen = () => paying
export const setPaymentOpen = (on) => {
  paying = !!on
}
