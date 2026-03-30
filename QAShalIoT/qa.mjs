// ─────────────────────────────────────────────────────────────────────────────
//  qa.mjs — QAShal-IoT interactive menu
//
//  Run: node qa.mjs
//  Or:  npm start
// ─────────────────────────────────────────────────────────────────────────────

import { execSync } from "child_process";
import readline from "readline";

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, ans => { rl.close(); res(ans.trim()); }));
}

function run(command) {
  try {
    execSync(command, { stdio: "inherit" });
  } catch {
    // Error already printed to console via stdio: inherit
  }
}

async function main() {
  while (true) {
    console.clear();
    console.log("\n╔══════════════════════════════════════════════════════════════╗");
    console.log("║                        QAShal-IoT                           ║");
    console.log("║         AI-assisted QA framework for agile teams            ║");
    console.log("╠══════════════════════════════════════════════════════════════╣");
    console.log("║                                                              ║");
    console.log("║   [1]  Push test cases to Azure Test Plans                  ║");
    console.log("║   [2]  Log a bug to Azure Board                             ║");
    console.log("║   [3]  Classify tests and build regression suite            ║");
    console.log("║   [4]  Generate combined release report                     ║");
    console.log("║   [5]  Check failed tests and log bugs automatically        ║");
    console.log("║                                                              ║");
    console.log("║   [0]  Exit                                                  ║");
    console.log("║                                                              ║");
    console.log("╚══════════════════════════════════════════════════════════════╝\n");

    const choice = await ask("  Select an option: ");
    console.log();

    switch (choice) {
      case "1":
        console.log("  Starting — Push Test Cases\n");
        console.log("  Make sure drafts/test-draft.js is filled before continuing.\n");
        run("node scripts/push-tests.mjs");
        break;

      case "2":
        console.log("  Starting — Log Bug\n");
        console.log("  Make sure drafts/bug-draft.js is filled before continuing.\n");
        run("node scripts/log-bug.mjs");
        break;

      case "3":
        console.log("  Starting — Classify and Build Regression Suite\n");
        run("node scripts/classify-and-generate.mjs");
        break;

      case "4":
        console.log("  Starting — Generate Combined Report\n");
        run("node scripts/open-report.mjs");
        break;

      case "5":
        console.log("  Starting — Log Bugs from Failed Tests\n");
        run("node scripts/log-failed-bugs.mjs");
        break;

      case "0":
      case "q":
      case "Q":
        console.log("  Goodbye.\n");
        process.exit(0);

      default:
        console.log("  Invalid option — press Enter to try again.");
        await ask("");
    }

    console.log("\n  Press Enter to return to menu...");
    await ask("");
  }
}

main().catch(e => { console.error("Error:", e.message); process.exit(1); });
