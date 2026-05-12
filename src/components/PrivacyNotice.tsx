interface Props {
  className?: string;
}

export function PrivacyNotice({ className }: Props) {
  return (
    <div
      className={`text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed ${
        className ?? ""
      }`}
    >
      <strong className="text-neutral-700 dark:text-neutral-300">
        Privacy:
      </strong>{" "}
      Everything happens in your browser. No file, sample, or summary is sent
      to any server. Parsed data is cached only in your browser&rsquo;s local
      storage (scoped to this domain) so you don&rsquo;t need to re-upload on
      every visit. You can verify this by opening DevTools → Network and
      confirming there are no outbound requests during parsing.
    </div>
  );
}
