import "dotenv/config";
import { BOOTSTRAP_E2E_PORT, deriveBootstrapConnectionString, ensureBootstrapDatabase } from "./e2e-bootstrap.mjs";
import { E2E_DIST_DIRECTORY, e2eBuildEnv, hasE2EBuild as hasExistingE2EBuild } from "./e2e-server.mjs";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DETECT_PORT_SCRIPT = join(SCRIPT_DIR, "detect-port.mjs");
const AFFECTED_SCRIPT = join(SCRIPT_DIR, "affected-e2e.mjs");

const DEFAULT_PORT = 3001;
const SERVER_MODE_KILL = "kill";
const SERVER_MODE_REUSE = "reuse";
const SUPPORTED_SERVER_MODES = [SERVER_MODE_KILL, SERVER_MODE_REUSE];
const PORT_WAIT_TIMEOUT_MS = 15_000;
const PORT_WAIT_INTERVAL_MS = 250;

function log(message) {
  console.log(`[run-e2e] ${message}`);
}

function fail(message) {
  throw new Error(message);
}

function parsePort(rawValue) {
  const parsedValue = Number(rawValue);
  if (!Number.isInteger(parsedValue) || parsedValue < 1 || parsedValue > 65535) {
    fail(`Unsupported port "${rawValue}".`);
  }
  return parsedValue;
}

export function buildRunE2EPlan(argv) {
  const plan = {
    ui: false,
    port: DEFAULT_PORT,
    serverMode: SERVER_MODE_KILL,
    affected: false,
    full: false,
    grep: undefined,
  };

  for (const arg of argv) {
    if (arg === "--ui") {
      plan.ui = true;
      continue;
    }

    if (arg === "--affected") {
      plan.affected = true;
      continue;
    }

    if (arg === "--full") {
      plan.full = true;
      continue;
    }

    if (arg.startsWith("--grep=")) {
      plan.grep = arg.slice("--grep=".length);
      continue;
    }

    if (arg.startsWith("--port=")) {
      plan.port = parsePort(arg.slice("--port=".length));
      continue;
    }

    if (arg.startsWith("--server=")) {
      const serverMode = arg.slice("--server=".length);
      if (!SUPPORTED_SERVER_MODES.includes(serverMode)) {
        fail(`Unsupported server mode "${serverMode}". Use kill or reuse.`);
      }
      plan.serverMode = serverMode;
      continue;
    }

    fail(`Unsupported argument "${arg}".`);
  }

  return plan;
}

function normalizePath(value) {
  return value.replace(/\\/g, "/").toLowerCase();
}

export function isManagedAppServer(listener, rootDir) {
  if (!listener) return false;

  const normalizedCommandLine = normalizePath(listener.commandLine ?? "");
  const normalizedRootDir = normalizePath(rootDir);

  // Next dev forks a `start-server.js` child to actually bind the port; that child's
  // command line never carries the port (it's passed via env/IPC, not argv), so the port
  // can't be part of this check. The port match is already guaranteed by the caller, which
  // only looks up listeners bound to the target port in the first place.
  return (
    listener.name?.toLowerCase() === "node.exe" &&
    normalizedCommandLine.includes(normalizedRootDir) &&
    normalizedCommandLine.includes("next")
  );
}

function runCommand(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    encoding: "utf8",
    shell: false,
    stdio: options.captureOutput ? "pipe" : "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    const details = options.captureOutput ? [result.stdout, result.stderr].filter(Boolean).join("\n").trim() : "";
    throw new Error(`Command failed: ${command} ${args.join(" ")}${details ? `\n${details}` : ""}`);
  }

  return {
    stdout: result.stdout?.trim() ?? "",
    stderr: result.stderr?.trim() ?? "",
  };
}

export function buildPackageInvocation(command, args, platform = process.platform, executable = process.execPath) {
  if (platform === "win32") {
    // Invoke npm's JS entrypoint directly: cmd.exe interprets regex pipes and spaces as shell syntax.
    const entrypoint = join(dirname(executable), "node_modules", "npm", "bin", `${command}-cli.js`);
    return { command: executable, args: [entrypoint, ...args] };
  }
  return { command, args };
}

function runPackageCommand(command, args, options = {}) {
  const invocation = buildPackageInvocation(command, args);
  return runCommand(invocation.command, invocation.args, options);
}

function wait(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function getWindowsListeningProcess(port) {
  // Delegate the pwsh query to an isolated child (detect-port.mjs). Spawning pwsh directly from
  // this process would corrupt job-object state and break the next spawn (AssignProcessToJobObject:
  // (87)); running it through a node child contains that to the short-lived helper process.
  const { stdout } = runCommand(process.execPath, [DETECT_PORT_SCRIPT, `${port}`], {
    captureOutput: true,
  });

  if (!stdout) return undefined;

  const parsedValue = JSON.parse(stdout);
  return {
    pid: Number(parsedValue.ProcessId),
    name: String(parsedValue.Name ?? ""),
    commandLine: String(parsedValue.CommandLine ?? ""),
  };
}

function getPosixListeningProcess(port) {
  try {
    const { stdout } = runCommand("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], {
      captureOutput: true,
    });

    if (!stdout) return undefined;

    const lines = stdout.split(/\r?\n/);
    let pid;
    let commandLine = "";

    for (const line of lines) {
      if (line.startsWith("p")) {
        pid = Number(line.slice(1));
      }
      if (line.startsWith("c")) {
        commandLine = line.slice(1);
      }
    }

    if (!pid) return undefined;

    return {
      pid,
      name: commandLine,
      commandLine,
    };
  } catch {
    return undefined;
  }
}

function getListeningProcess(port) {
  if (process.platform === "win32") {
    return getWindowsListeningProcess(port);
  }

  return getPosixListeningProcess(port);
}

function stopListeningProcess(processId) {
  if (process.platform === "win32") {
    // taskkill runs through cmd.exe, which (unlike pwsh) does not poison subsequent spawns. /T
    // also terminates the dev server's child workers.
    runCommand("cmd.exe", ["/d", "/s", "/c", `taskkill /PID ${processId} /T /F`], {
      captureOutput: true,
    });
    return;
  }

  runCommand("kill", ["-TERM", `${processId}`], { captureOutput: true });
}

function waitForPortToClear(port) {
  const deadline = Date.now() + PORT_WAIT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (!getListeningProcess(port)) {
      return;
    }
    wait(PORT_WAIT_INTERVAL_MS);
  }

  fail(`Timed out waiting for port ${port} to clear.`);
}

function prepareServerPort({ serverMode, port, rootDir }) {
  const listeningProcess = getListeningProcess(port);

  if (!listeningProcess) {
    log(`Port ${port} is free.`);
    return;
  }

  if (serverMode === SERVER_MODE_REUSE) {
    if (!isManagedAppServer(listeningProcess, rootDir)) {
      fail(
        `Port ${port} is occupied by pid ${listeningProcess.pid} (${listeningProcess.name}). Refusing to reuse a non-Arrivo process.`
      );
    }
    log(`Reusing existing process ${listeningProcess.pid} on port ${port}.`);
    return;
  }

  if (!isManagedAppServer(listeningProcess, rootDir)) {
    fail(
      `Port ${port} is occupied by pid ${listeningProcess.pid} (${listeningProcess.name}). Refusing to terminate a non-Arrivo process.`
    );
  }

  log(`Stopping existing Arrivo server pid ${listeningProcess.pid} on port ${port}.`);
  stopListeningProcess(listeningProcess.pid);
  waitForPortToClear(port);
}

export function buildPlaywrightArgs(ui, grep) {
  // A filtered run may select only features whose scenarios are all skipped (@fixme), for which playwright-bdd
  // generates no spec; finding no tests there is a pass.
  return ["playwright", "test", ...(ui ? ["--ui"] : []), ...(grep ? ["--grep", grep, "--pass-with-no-tests"] : [])];
}

// Interprets affected-e2e.mjs stdout into an action. "FULL" (or empty/garbage, defensively) runs
// everything; "NONE" skips Playwright entirely; anything else is a Playwright `--grep` filter.
export function interpretAffectedOutput(rawStdout) {
  const filter = (rawStdout ?? "").trim();
  if (!filter || filter === "FULL") return { mode: "full" };
  if (filter === "NONE") return { mode: "skip" };
  return { mode: "grep", grep: filter };
}

// Explicit `--grep` wins; otherwise `--affected` (unless overridden by `--full`) asks
// affected-e2e.mjs which feature tags the change set touches.
function resolveScope(plan) {
  if (plan.grep) return { mode: "grep", grep: plan.grep };
  if (!plan.affected || plan.full) return { mode: "full" };

  const { stdout } = runCommand(process.execPath, [AFFECTED_SCRIPT], { captureOutput: true });
  const result = interpretAffectedOutput(stdout);
  if (result.mode === "full") log("Affected detection selected the full suite.");
  else if (result.mode === "skip") log("Affected detection found no impacted E2E features.");
  else log(`Affected detection selected: ${result.grep}`);
  return result;
}

export function getE2EServerPorts(port) {
  if (port === BOOTSTRAP_E2E_PORT)
    throw new Error("Bootstrap E2E port 3002 must be separate from the regular app port.");
  return [port, BOOTSTRAP_E2E_PORT];
}

export function clearE2ECaches(rootDir, remove = rmSync) {
  const target = resolve(rootDir, E2E_DIST_DIRECTORY);
  if (dirname(target) !== resolve(rootDir)) throw new Error("Invalid E2E cache path");
  remove(target, { recursive: true, force: true });
}

export async function prepareE2EDatabases(source, runDatabaseCommand, ensureDatabase = ensureBootstrapDatabase) {
  const bootstrap = deriveBootstrapConnectionString(source);
  await ensureDatabase(source);
  for (const connectionString of [source, bootstrap]) {
    await runDatabaseCommand("db:reset:e2e", connectionString);
    await runDatabaseCommand("db:migrate:e2e", connectionString);
  }
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const prepareServer = dependencies.prepareServer ?? prepareServerPort;
  const runPackage = dependencies.runPackage ?? runPackageCommand;
  const ensureDatabase = dependencies.ensureDatabase ?? ensureBootstrapDatabase;
  const __filename = fileURLToPath(import.meta.url);
  const rootDir = join(dirname(__filename), "..");
  const plan = buildRunE2EPlan(argv);
  const scope = resolveScope(plan);

  if (scope.mode === "skip") {
    log("No affected E2E features — skipping Playwright.");
    return;
  }

  for (const port of getE2EServerPorts(plan.port)) {
    prepareServer({ serverMode: plan.serverMode, port, rootDir });
  }

  const env = {
    E2E_REUSE_SERVER: plan.serverMode === SERVER_MODE_REUSE ? "true" : "false",
    PORT: `${plan.port}`,
  };

  // Every E2E server runs `next start` on one production build. Kill mode rebuilds it from the current tree; reuse
  // mode keeps an existing build, since a reused server may be serving it, and builds only when there is none.
  const hasE2EBuild = dependencies.hasE2EBuild ?? hasExistingE2EBuild;
  if (plan.serverMode === SERVER_MODE_KILL) {
    (dependencies.clearE2ECaches ?? clearE2ECaches)(rootDir);
  }
  if (plan.serverMode === SERVER_MODE_KILL || !hasE2EBuild(rootDir)) {
    log("Building the production app for E2E.");
    runPackage("npm", ["run", "build"], { cwd: rootDir, env: { ...env, ...e2eBuildEnv() } });
  }

  await prepareE2EDatabases(
    process.env.E2E_DATABASE_URL,
    async (command, connectionString) => {
      runPackage("npm", ["run", command], {
        cwd: rootDir,
        env: { ...env, E2E_DATABASE_URL: connectionString },
      });
    },
    ensureDatabase
  );
  runPackage("npx", ["bddgen"], { cwd: rootDir, env });
  runPackage("npx", buildPlaywrightArgs(plan.ui, scope.mode === "grep" ? scope.grep : undefined), {
    cwd: rootDir,
    env,
  });
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectRun) {
  main().catch((error) => {
    console.error(`[run-e2e] ${error.message}`);
    process.exit(1);
  });
}
