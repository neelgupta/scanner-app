/** Backup codes, shown once: each works one time when the authenticator app isn't at hand. */
export function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join("\n");
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`NoKard backup codes (each works once)\n\n${text}\n`], { type: "text/plain" }));
    a.download = "nokard-backup-codes.txt";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <p className="muted">
        Save these somewhere safe, away from your phone. Each one works <strong>once</strong> in place of the 6-digit code, and they
        aren&apos;t shown again.
      </p>
      <ul className="backup-codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="backup-actions">
        <button type="button" onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>
          Copy
        </button>
        <button type="button" onClick={download}>
          Download
        </button>
      </div>
      <button type="button" className="primary login-submit" onClick={onDone}>
        I&apos;ve saved them
      </button>
    </>
  );
}
