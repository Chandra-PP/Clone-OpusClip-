const tools = [
  { icon: "✨", label: "Long to shorts", active: true },
  { icon: "💬", label: "AI Captions", active: true },
  { icon: "✂️", label: "Video editor" },
  { icon: "🎙️", label: "Enhance speech", badge: "New" },
  { icon: "🎵", label: "AI Sound Effect", badge: "New" },
  { icon: "🖼️", label: "AI Reframe", active: true },
  { icon: "🎞️", label: "AI B-Roll" },
  { icon: "🪝", label: "AI hook", active: true },
  { icon: "📜", label: "Script to video", badge: "New" },
];

export default function ToolsRow() {
  return (
    <div className="tools-row">
      {tools.map((tool) => (
        <div
          key={tool.label}
          className={`tool ${tool.active ? "" : "tool-soon"}`}
          title={
            tool.active
              ? "Termasuk dalam pipeline 'Get clips in 1 click'"
              : "Segera hadir"
          }
        >
          {tool.badge && <span className="tool-badge">{tool.badge}</span>}
          <div className="tool-icon">{tool.icon}</div>
          <div className="tool-label">{tool.label}</div>
        </div>
      ))}
    </div>
  );
}
