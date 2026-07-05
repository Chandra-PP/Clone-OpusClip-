import { useEffect, useState } from "react";
import { api } from "../api.js";
import Header from "../components/Header.jsx";
import LinkCard from "../components/LinkCard.jsx";
import WatchersPanel from "../components/WatchersPanel.jsx";
import MatchCapturePanel from "../components/MatchCapturePanel.jsx";
import FocusClipPanel from "../components/FocusClipPanel.jsx";
import ToolsRow from "../components/ToolsRow.jsx";
import ProjectCard from "../components/ProjectCard.jsx";
import SystemBanner from "../components/SystemBanner.jsx";

export default function Dashboard() {
  const [projects, setProjects] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .listProjects()
        .then((data) => alive && setProjects(data))
        .catch(() => {});
    load();
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  async function handleDelete(id) {
    if (!confirm("Hapus project ini beserta semua klipnya?")) return;
    await api.deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <>
      <Header />
      <SystemBanner />
      <div className="hero">
        <div className="hero-watermark">ClipForge</div>
        <LinkCard />
        <WatchersPanel />
        <MatchCapturePanel />
        <FocusClipPanel />
        <ToolsRow />
      </div>

      <section className="projects-section">
        <div className="projects-head">
          <h2>
            Semua project <span className="muted">({projects.length})</span>
          </h2>
        </div>
        {projects.length === 0 ? (
          <p className="muted empty-state">
            Belum ada project. Tempel link YouTube/Twitch di atas, lalu klik
            <b> Get clips in 1 click</b>.
          </p>
        ) : (
          <div className="projects-grid">
            {projects.map((project) => (
              <ProjectCard key={project.id} project={project} onDelete={handleDelete} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}
