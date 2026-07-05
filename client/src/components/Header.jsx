import { useCredits } from "../hooks/useCredits.js";

export default function Header() {
  const { credits, addCredits } = useCredits();
  return (
    <header className="header">
      <div className="header-right">
        <span className="credits" title="Kredit (simulasi, disimpan di browser)">
          ⚡ {credits}
        </span>
        <button className="btn btn-light" onClick={() => addCredits(100)}>
          Add more credits
        </button>
      </div>
    </header>
  );
}
