import { Link } from "react-router-dom";

const items = [
  { icon: "🏠", label: "Beranda", to: "/" },
  { icon: "🧩", label: "Tools" },
  { icon: "📁", label: "Project" },
  { icon: "📅", label: "Jadwal" },
  { icon: "📊", label: "Analitik" },
  { icon: "🔗", label: "Sosial" },
];

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <Link to="/" className="sidebar-logo" title="ClipForge">
        🎬
      </Link>
      <nav>
        {items.map((item) =>
          item.to ? (
            <Link key={item.label} to={item.to} className="sidebar-item" title={item.label}>
              {item.icon}
            </Link>
          ) : (
            <span key={item.label} className="sidebar-item disabled" title={`${item.label} (dekorasi)`}>
              {item.icon}
            </span>
          )
        )}
      </nav>
    </aside>
  );
}
