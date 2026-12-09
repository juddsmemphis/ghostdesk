import Docker from "dockerode";
import fs from "node:fs";
import path from "node:path";
import { botDir, isBotId, requireBot } from "./brain";

const IMAGE = "ghostdesk/bot-computer:2"; // bump when the Dockerfile changes (browse.js is sent with each call, so it does not need a rebuild)
const docker = new Docker(); // honours DOCKER_HOST; named pipe on Windows, socket on Linux/macOS

export const containerName = (id: string) => `ghostdesk-bot-${id}`;
const snapRepo = (id: string) => `ghostdesk-snapshot-${id}`;

export function checkId(id: string) {
  if (!isBotId(id)) throw new Error("Invalid bot id");
  return requireBot(id);
}

export type ComputerStatus = {
  docker: boolean;
  image: "missing" | "building" | "ready";
  state: "absent" | "stopped" | "running";
  vncPort: number | null;
  /** noVNC answered with a VNC handshake, so the screen can be shown. */
  screenReady: boolean;
  hasSnapshot: boolean;
  buildLog: string;
  error?: string;
};

// Image builds take minutes, so they run in the background and the UI polls status.
const g = globalThis as unknown as { __build?: { running: boolean; log: string; error?: string } };
const build = () => (g.__build ??= { running: false, log: "" });

const exists = (p: Promise<unknown>) => p.then(() => true, (e) => (e.statusCode === 404 ? false : Promise.reject(e)));

function startBuild() {
  const b = build();
  if (b.running) return;
  Object.assign(b, { running: true, log: "", error: undefined });
  (async () => {
    const stream = await docker.buildImage(
      { context: path.resolve("docker", "bot-computer"), src: ["Dockerfile", "start.sh", "browse.js"] },
      { t: IMAGE },
    );
    await new Promise<void>((res, rej) =>
      docker.modem.followProgress(
        stream,
        (e) => (e ? rej(e) : res()),
        (ev: { stream?: string; error?: string }) => {
          if (ev.error) b.error = ev.error;
          if (ev.stream) b.log = (b.log + ev.stream).slice(-2000);
        },
      ),
    );
  })()
    .catch((e) => (b.error = e.message))
    .finally(() => (b.running = false));
}

// Once a container instance has answered, don't probe again (the probe opens a VNC connection).
const ready = (globalThis as unknown as { __ready?: Set<string> });
async function screenReady(instance: string, port: number): Promise<boolean> {
  const seen = (ready.__ready ??= new Set());
  if (seen.has(instance)) return true;
  const ok = await new Promise<boolean>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/websockify`, ["binary"]);
    const done = (v: boolean) => (clearTimeout(timer), ws.close(), resolve(v));
    const timer = setTimeout(() => done(false), 1500);
    ws.onmessage = () => done(true); // the RFB banner arrives first
    ws.onerror = () => done(false);
    ws.onclose = () => done(false);
  });
  if (ok) seen.add(instance);
  return ok;
}

async function find(id: string) {
  const c = docker.getContainer(containerName(id));
  try {
    return { c, info: await c.inspect() };
  } catch (e) {
    if ((e as { statusCode?: number }).statusCode === 404) return null;
    throw e;
  }
}

export async function status(id: string): Promise<ComputerStatus> {
  checkId(id);
  const base: ComputerStatus = { docker: true, image: "missing", state: "absent", vncPort: null, screenReady: false, hasSnapshot: false, buildLog: "" };
  try {
    await docker.ping();
  } catch {
    return { ...base, docker: false, error: "Docker is not running or not reachable" };
  }
  const b = build();
  const image = b.running ? "building" : (await exists(docker.getImage(IMAGE).inspect())) ? "ready" : "missing";
  const found = await find(id);
  const port = found?.info.NetworkSettings.Ports?.["6080/tcp"]?.[0]?.HostPort;
  const vncPort = found?.info.State.Running && port ? Number(port) : null;
  return {
    ...base,
    image,
    state: !found ? "absent" : found.info.State.Running ? "running" : "stopped",
    vncPort,
    screenReady: vncPort && found ? await screenReady(found.info.Id + found.info.State.StartedAt, vncPort) : false,
    hasSnapshot: await exists(docker.getImage(`${snapRepo(id)}:latest`).inspect()),
    buildLog: b.log,
    error: b.error,
  };
}

async function create(id: string, image: string) {
  const workspace = path.join(botDir(id), "workspace");
  fs.mkdirSync(workspace, { recursive: true });
  const c = await docker.createContainer({
    name: containerName(id),
    Image: image,
    Labels: { "ghostdesk.bot": id },
    ExposedPorts: { "6080/tcp": {} },
    HostConfig: {
      // 127.0.0.1 only and a random host port: the desktop is never reachable from the network.
      PortBindings: { "6080/tcp": [{ HostIp: "127.0.0.1", HostPort: "" }] },
      // Forward slashes: Docker Desktop on Windows rejects the drive-letter colon otherwise.
      Binds: [`${workspace.replace(/\\/g, "/")}:/workspace`],
      ShmSize: 1024 * 1024 * 1024, // Chromium crashes on the default 64MB /dev/shm
      Memory: 2 * 1024 ** 3,
      PidsLimit: 512,
    },
  });
  await c.start();
}

export async function start(id: string) {
  checkId(id);
  if (!(await exists(docker.getImage(IMAGE).inspect()))) return startBuild();
  const found = await find(id);
  if (!found) return create(id, IMAGE);
  if (!found.info.State.Running) await found.c.start();
}

export async function stop(id: string) {
  const found = await find(checkId(id));
  if (found?.info.State.Running) await found.c.stop({ t: 3 });
}

/** `docker commit`: saves the container filesystem (installed packages, browser profile). /workspace is a host mount and is not included. */
export async function snapshot(id: string) {
  const found = await find(checkId(id));
  if (!found) throw new Error("Start the computer before taking a snapshot");
  await found.c.commit({ repo: snapRepo(id), tag: "latest" });
}

/** Replace the container with a fresh one from the snapshot. Running processes are not restored. */
export async function rewind(id: string) {
  checkId(id);
  const snap = `${snapRepo(id)}:latest`;
  if (!(await exists(docker.getImage(snap).inspect()))) throw new Error("No snapshot to rewind to");
  const found = await find(id);
  if (found) await found.c.remove({ force: true });
  await create(id, snap);
}

/**
 * Run a command inside the bot's container (argv array, no host shell involved). `input`, if given, is sent as one
 * line on the command's standard input: use it for secrets, because arguments are visible to every process in the
 * container (ps, /proc). The command must read a line, not wait for end of input.
 */
export async function exec(id: string, cmd: string[], timeoutMs = 60_000, input?: string): Promise<{ code: number; output: string }> {
  const found = await find(checkId(id));
  if (!found?.info.State.Running) throw new Error("The bot's computer is not running. Start it from the Computer panel.");
  const e = await found.c.exec({ Cmd: cmd, AttachStdin: input !== undefined, AttachStdout: true, AttachStderr: true, WorkingDir: "/workspace", Env: ["DISPLAY=:1"] });
  const stream = await e.start({ hijack: true, stdin: input !== undefined });
  let output = "";
  const sink = { write: (b: Buffer) => void (output.length < 20_000 && (output += b.toString("utf8"))) };
  docker.modem.demuxStream(stream, sink as never, sink as never);
  // The stream is left open after writing: half-closing it ends the whole connection on some platforms and the output is lost.
  if (input !== undefined) stream.write(input.replace(/\r?\n/g, " ") + "\n");
  const timer = setTimeout(() => stream.destroy(), timeoutMs);
  await new Promise((r) => (stream.on("end", r), stream.on("close", r), stream.on("error", r)));
  clearTimeout(timer);
  let info = await e.inspect();
  for (let i = 0; i < 30 && info.Running && info.ExitCode == null; i++) (await new Promise((r) => setTimeout(r, 100)), (info = await e.inspect())); // the stream can close a moment before the exit is recorded
  const { ExitCode } = info;
  // shortcut: a timed-out command keeps running in the container; stop the computer to kill it.
  return { code: ExitCode ?? -1, output: output.slice(0, 20_000) };
}
