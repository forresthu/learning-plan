export default function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`flex justify-center gap-4 text-xs text-slate-500 ${className}`}>
      <a href="/privacy.html" className="hover:text-slate-700 hover:underline">
        Privacy Policy
      </a>
      <a href="/terms.html" className="hover:text-slate-700 hover:underline">
        Terms of Service
      </a>
    </p>
  );
}
