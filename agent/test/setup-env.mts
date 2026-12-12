import { readdirSync, rmSync } from "node:fs";

// Imported first by the tests so they never touch a real database or need a funded key.
// Each test file runs in its own process, in parallel, so each gets its own database: on Windows
// one process cannot delete a file another still has open, and a shared file failed with EPERM.
const FILE = `./earmark-dbtest-${process.pid}.db`;
const SUFFIXES = ["", "-journal", "-wal", "-shm"];

process.env.DATABASE_URL = `file:${FILE}`;
process.env.DATABASE_AUTH_TOKEN = "";
process.env.AGENT_PRIVATE_KEY ??= "0x0000000000000000000000000000000000000000000000000000000000000001";
process.env.EARMARK_ADDRESS ??= "";
// Base and Arbitrum are deployed, and a local .env may name them. Tests set them when they need them.
for (const key of ["BASE", "ARBITRUM", "POLYGON", "OPTIMISM"]) process.env[`EARMARK_ADDRESS_${key}`] = "";

function clean() {
  for (const suffix of SUFFIXES) {
    try {
      rmSync(`${FILE}${suffix}`, { force: true });
    } catch {
      // still open in this process at exit on Windows; the next run starts from a fresh name anyway
    }
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

// Sweep databases earlier runs left behind. Only a dead process's: on Linux a file another test
// process has open can be deleted, and that process's database then fails with SQLITE_READONLY.
for (const f of readdirSync(".")) {
  const m = /^earmark-dbtest-(\d+)\.db/.exec(f);
  if (!m || alive(Number(m[1]))) continue;
  try {
    rmSync(f, { force: true });
  } catch {
    // in use by another test process right now
  }
}
clean();
process.on("exit", clean);
