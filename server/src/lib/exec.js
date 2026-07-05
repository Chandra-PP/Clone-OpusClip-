import { spawn } from "node:child_process";

/**
 * Jalankan proses eksternal dan kumpulkan stdout/stderr.
 * options.onLine(line, stream) dipanggil per baris untuk parsing progres.
 */
export function run(command, args, options = {}) {
  const { cwd, onLine, timeoutMs, env } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      windowsHide: true,
      env: env ? { ...process.env, ...env } : undefined,
    });
    let stdout = "";
    let stderr = "";
    let timer = null;

    if (timeoutMs) {
      timer = setTimeout(() => {
        child.kill();
        reject(new Error(`Proses ${command} melewati batas waktu ${timeoutMs}ms`));
      }, timeoutMs);
    }

    const feed = (streamName) => {
      let buffer = "";
      return (chunk) => {
        const text = chunk.toString();
        if (streamName === "stdout") stdout += text;
        else stderr += text;
        if (!onLine) return;
        buffer += text;
        // ffmpeg memakai \r untuk baris progres
        const lines = buffer.split(/\r\n|\r|\n/);
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim()) onLine(line, streamName);
        }
      };
    };

    child.stdout.on("data", feed("stdout"));
    child.stderr.on("data", feed("stderr"));
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        // buang baris progres agar pesan error tetap terbaca
        const detail = stderr
          .split(/\r\n|\r|\n/)
          .filter((l) => l.trim() && !/^(PROGRESS\s|\s*(frame|size)=)/.test(l))
          .join("\n")
          .slice(-2000);
        reject(new Error(`${command} keluar dengan kode ${code}\n${detail}`));
      }
    });
  });
}

/** Cek apakah sebuah perintah bisa dijalankan (exit code 0). */
export async function canRun(command, args = ["--version"]) {
  try {
    await run(command, args, { timeoutMs: 15000 });
    return true;
  } catch {
    return false;
  }
}
