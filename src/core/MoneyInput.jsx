import { useRef, useState } from 'react'
import { showMoney, typeKeys, typeMoney } from './typeMoney'

// The box for every amount of money: digits fill in from the sen, as in a bank app (rules in typeMoney.js).
// It is used like a plain input: `value` in, and onChange gets an event whose target.value is '50.00' or ''.
// `off` turns it into an ordinary number box (a discount that is a percentage, not an amount).
export function MoneyInput({ value, onChange, onFocus, onBlur, onSelect, off, ...rest }) {
  const [typing, setTyping] = useState(null) // { text, value, free } while this entry is being typed
  const word = useRef(null) // what the box held when the keyboard began a word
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
  const freeNow = !!(same && typing.free)
  const tell = (next) => {
    setTyping(next)
    onChange?.({ target: { value: next.value }, currentTarget: { value: next.value } })
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="done"
      data-money=""
      {...rest}
      value={text}
      onChange={(e) => {
        const raw = e.target.value
        const { data, inputType = '', isComposing } = e.nativeEvent || {}
        // Some phone keyboards write a number as a word that is still being changed. Rewriting the box then would double
        // the digits, so it is left as the keyboard shows it and only the amount is worked out; it is put right at the end.
        if (isComposing && word.current) {
          const { text: from, free } = word.current
          const added = raw.startsWith(from) ? raw.slice(from.length) : raw
          tell({ ...typeKeys(raw.startsWith(from) ? from : '', added, free), text: raw })
          return
        }
        tell(typeMoney(text, raw, freeNow, inputType.startsWith('delete') ? 'delete' : data))
      }}
      onCompositionStart={() => {
        word.current = { text, free: freeNow }
      }}
      onCompositionEnd={(e) => {
        const raw = e.currentTarget.value
        const { text: from, free } = word.current || { text, free: freeNow }
        word.current = null
        if (raw === from) return
        const goesOn = raw.startsWith(from)
        tell(typeKeys(goesOn ? from : '', goesOn ? raw.slice(from.length) : raw, free))
      }}
      onSelect={(e) => {
        // digits always go in at the end; a selection (to replace the lot) is left alone
        const el = e.currentTarget
        const end = el.value.length
        if (!word.current && el.selectionStart === el.selectionEnd && el.selectionEnd !== end)
          el.setSelectionRange(end, end)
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
