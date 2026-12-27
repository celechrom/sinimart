import { useState } from 'react'
import { showMoney, typeMoney } from './typeMoney'

// The box for every amount of money: digits fill in from the sen, as in a bank app (rules in typeMoney.js).
// It is used like a plain input: `value` in, and onChange gets an event whose target.value is '50.00' or ''.
// `off` turns it into an ordinary number box (a discount that is a percentage, not an amount).
export function MoneyInput({ value, onChange, onFocus, onBlur, onSelect, off, ...rest }) {
  const [typing, setTyping] = useState(null) // { text, value, free } while this entry is being typed
  if (off)
    return (
      <input
        type="number"
        inputMode="decimal"
        step="0.01"
        {...{ value, onChange, onFocus, onBlur, onSelect }}
        {...rest}
      />
    )
  // what is being typed is shown as long as the form holds the same amount
  const same =
    typing && String(value ?? '') !== '' ? Number(value) === Number(typing.value || NaN) : typing?.value === ''
  const text = same ? typing.text : showMoney(value)
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      enterKeyHint="done"
      data-money=""
      {...rest}
      value={text}
      onChange={(e) => {
        const next = typeMoney(text, e.target.value, !!(same && typing.free))
        setTyping(next)
        onChange?.({ target: { value: next.value }, currentTarget: { value: next.value } })
      }}
      onSelect={(e) => {
        // digits always go in at the end; a selection (to replace the lot) is left alone
        const el = e.currentTarget
        const end = el.value.length
        if (el.selectionStart === el.selectionEnd && el.selectionEnd !== end) el.setSelectionRange(end, end)
        onSelect?.(e)
      }}
      onFocus={onFocus}
      onBlur={(e) => {
        setTyping(null)
        onBlur?.(e)
      }}
    />
  )
}
