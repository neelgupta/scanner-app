/**
 * A 6-digit code shown as six boxes. Underneath it's one input, so pasting and the phone's code autofill work.
 */
export function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <span className="otp">
      <input
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
      />
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} aria-hidden="true" className={i === Math.min(value.length, 5) ? "otp-cell next" : "otp-cell"}>
          {value[i] ?? ""}
        </span>
      ))}
    </span>
  );
}
