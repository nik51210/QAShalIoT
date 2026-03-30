// ─────────────────────────────────────────────────────────────────────────────
//  open-report.mjs
//
//  Combined report: Azure Test Plans (manual) + GitHub Actions (automated)
//
//  Fixes applied:
//    1. Prompts for release plan selection — no bleed from previous releases
//    2. Reads test title from multiple API fields — fixes "Unknown"
//    3. Reads tester name from multiple API fields
//    4. Excludes automated suites from the manual section
//
//  Usage: node open-report.mjs
// ─────────────────────────────────────────────────────────────────────────────

import https from "https";
import fs from "fs";
import readline from "readline";
import { execSync, exec } from "child_process";
import { PAT } from "./pat.js";
import { ORG, PROJECT } from "./config.js";
import { GITHUB_TOKEN, GITHUB_OWNER, REPOS } from "./github-config.js";

const FUNCTIONAL_SUITE_NAME = "Functional Testing";
const REGRESSION_SUITE_NAME = "Regression";
const MANUAL_SUITE_NAME     = "Regression – Manual";
// Note: Regression – Automated is handled by GitHub Actions, not shown in Azure section

// ─── Azure helper ─────────────────────────────────────────────────────────────
function azureGet(path) {
  return new Promise((resolve, reject) => {
    const auth = Buffer.from(":" + PAT).toString("base64");
    const options = {
      hostname: "dev.azure.com", port: 443,
      path: `/${ORG}/${encodeURIComponent(PROJECT)}/_apis/${path}`,
      method: "GET",
      headers: { "Authorization": "Basic " + auth, "Content-Type": "application/json" },
    };
    const req = https.request(options, (res) => {
      let b = "";
      res.on("data", c => (b += c));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(b);
          res.statusCode < 300 ? resolve(parsed) : reject(new Error(parsed.message || `HTTP ${res.statusCode}`));
        } catch { reject(new Error(`HTTP ${res.statusCode}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function normaliseOutcome(raw) {
  if (!raw) return "NotRun";
  const v = raw.toString().toLowerCase().trim();
  if (v === "passed"      || v === "1" || v === "pass")        return "Passed";
  if (v === "failed"      || v === "2" || v === "fail")        return "Failed";
  if (v === "blocked"     || v === "3")                        return "Blocked";
  if (v === "unspecified" || v === "0" || v === "none")        return "NotRun";
  return "NotRun";
}

// ── Fix 1: Ask user to pick release plan ──────────────────────────────────────
function askQuestion(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(res => rl.question(q, ans => { rl.close(); res(ans.trim()); }));
}

async function selectPlan(plans) {
  // Show latest 10 plans only, most recent first
  const latest = [...plans].reverse().slice(0, 10);
  console.log("\n  Latest release plans:\n");
  latest.forEach((p) => console.log(`    · ${p.name}`));
  console.log();
  const answer = await askQuestion("  Type the release name: ");
  // Search across ALL plans not just the displayed 10
  const match  = plans.find(p => p.name.toLowerCase() === answer.toLowerCase());
  if (!match) {
    const partial = plans.find(p => p.name.toLowerCase().includes(answer.toLowerCase()));
    if (partial) {
      console.log(`  Matched: "${partial.name}"`);
      return partial;
    }
    console.log(`  No match found for "${answer}" — using most recent plan.`);
    return plans[plans.length - 1];
  }
  return match;
}

// ── Fix 2: Read title from multiple possible API fields ───────────────────────
function extractTitle(p) {
  // Debug confirmed: testCaseReference.name is the correct field
  return (
    p.testCaseReference?.name ||
    p.testCase?.name          ||
    p.testCase?.title         ||
    p.title                   ||
    p.name                    ||
    "No title"
  );
}

// ── Fix 3: Read tester from multiple possible API fields ─────────────────────
function extractTester(p) {
  return (
    p.tester?.displayName                          ||
    p.assignedTo?.displayName                      ||
    p.testPointAssignment?.assignedTo?.displayName ||
    p.lastUpdatedBy?.displayName                   ||
    null
  );
}

async function fetchManualResults(selectedPlan) {
  const suitesRes = await azureGet(`testplan/plans/${selectedPlan.id}/suites?api-version=7.0`);
  const allSuites = suitesRes.value || [];

  // Find Functional Testing suite
  const funcSuite = allSuites.find(s => s.name === FUNCTIONAL_SUITE_NAME);
  if (!funcSuite) return { planName: selectedPlan.name, suites: [], summary: { total:0,passed:0,failed:0,blocked:0,notRun:0 } };

  // Read all sub-suites under Functional Testing (feature/story level)
  const testSuites = allSuites.filter(s =>
    s.parentSuite?.id === funcSuite.id &&
    s.suiteType === "staticTestSuite"
  );

  const suites = [];
  let passed = 0, failed = 0, blocked = 0, notRun = 0;
  for (const suite of testSuites) {
    try {
      const pointsRes = await azureGet(
        `testplan/plans/${selectedPlan.id}/suites/${suite.id}/TestPoint?api-version=7.0`
      );
      const points = pointsRes.value || [];



      const cases = points.map(p => {
        const outcome = normaliseOutcome(p.outcome || p.results?.outcome || p.lastResultState);
        if      (outcome === "Passed")  passed++;
        else if (outcome === "Failed")  failed++;
        else if (outcome === "Blocked") blocked++;
        else                            notRun++;
        return {
          title:      extractTitle(p),
          outcome,
          assignedTo: extractTester(p) || "—",
        };
      });
      suites.push({ name: suite.name, cases });
    } catch (e) {
      suites.push({ name: suite.name, cases: [], error: e.message });
    }
  }

  const total = passed + failed + blocked + notRun;
  return { planName: selectedPlan.name, suites, summary: { total, passed, failed, blocked, notRun } };
}

// ─── Fetch Regression – Manual results from permanent Regression plan ────────

async function fetchRegressionResults(selectedPlan) {
  try {
    const suitesRes      = await azureGet(`testplan/plans/${selectedPlan.id}/suites?api-version=7.0`);
    const allSuites      = suitesRes.value || [];

    // Find Regression suite inside this release
    const regressionSuite = allSuites.find(s => s.name === REGRESSION_SUITE_NAME);
    if (!regressionSuite) {
      console.log("  No Regression suite found in this release — run classify-and-generate.mjs first.");
      return { suites: [], summary: { total:0, passed:0, failed:0, blocked:0, notRun:0 } };
    }

    // Find Regression – Manual sub-suite
    const manualSuite = allSuites.find(s =>
      s.name === MANUAL_SUITE_NAME && s.parentSuite?.id === regressionSuite.id
    );

    const suites = [];
    let passed = 0, failed = 0, blocked = 0, notRun = 0;

    for (const suite of [manualSuite].filter(Boolean)) {
      const pointsRes = await azureGet(
        `testplan/plans/${selectedPlan.id}/suites/${suite.id}/TestPoint?api-version=7.0`
      );
      const cases = (pointsRes.value || []).map(p => {
        const outcome = normaliseOutcome(p.outcome || p.results?.outcome || p.lastResultState);
        if      (outcome === "Passed")  passed++;
        else if (outcome === "Failed")  failed++;
        else if (outcome === "Blocked") blocked++;
        else                            notRun++;
        return { title: extractTitle(p), outcome, assignedTo: extractTester(p) || "—" };
      });
      suites.push({ name: suite.name, cases });
    }

    const total = passed + failed + blocked + notRun;
    return { suites, summary: { total, passed, failed, blocked, notRun } };
  } catch (e) {
    console.log(`  Regression fetch error: ${e.message}`);
    return { suites: [], summary: { total:0, passed:0, failed:0, blocked:0, notRun:0 } };
  }
}

// ─── GitHub helpers ───────────────────────────────────────────────────────────
function githubGet(path) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "api.github.com", port: 443, path,
      method: "GET",
      headers: {
        "Authorization": `Bearer ${GITHUB_TOKEN}`,
        "Accept":        "application/vnd.github+json",
        "User-Agent":    "pos-copilot",
      },
    };
    const req = https.request(options, (res) => {
      let b = "";
      res.on("data", c => (b += c));
      res.on("end", () => {
        try {
          const parsed = JSON.parse(b);
          res.statusCode < 300 ? resolve(parsed) : reject(new Error(parsed.message || `HTTP ${res.statusCode}`));
        } catch { reject(new Error(`HTTP ${res.statusCode}`)); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

function downloadWithCurl(url, destPath) {
  const cmd = `curl -L -s -o "${destPath}" -H "Authorization: Bearer ${GITHUB_TOKEN}" -H "Accept: application/vnd.github+json" "${url}"`;
  try { execSync(cmd, { stdio: "pipe" }); return true; } catch { return false; }
}

function extractFromZip(zipPath, destDir) {
  try {
    if (process.platform === "win32") {
      execSync(`powershell -command "Expand-Archive -Force -Path '${zipPath}' -DestinationPath '${destDir}'"`, { stdio: "pipe" });
    } else {
      if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
      execSync(`unzip -o "${zipPath}" -d "${destDir}"`, { stdio: "pipe" });
    }
    return true;
  } catch { return false; }
}

function findJsonFile(dir) {
  if (!fs.existsSync(dir)) return null;
  const f = fs.readdirSync(dir).find(f => f.endsWith(".json"));
  return f ? `${dir}/${f}` : null;
}

function parseMochawesome(jsonContent) {
  const data = JSON.parse(jsonContent);
  const tests = [];
  function walk(suite) {
    if (suite.tests) for (const t of suite.tests) {
      tests.push({ title: t.fullTitle || t.title || "", passed: t.pass || t.state === "passed", failed: t.fail || t.state === "failed", pending: t.pending || t.state === "pending" });
    }
    if (suite.suites)  suite.suites.forEach(walk);
    if (suite.results) suite.results.forEach(walk);
  }
  (data.results || data.suites || [data]).forEach(walk);
  return tests;
}

async function fetchRepoResults(repoConfig) {
  const { label, repo, workflowFile, branch } = repoConfig;
  console.log(`  Fetching "${label}" (${repo})...`);
  const tmpZip = `tmp-${repo}.zip`;
  const tmpDir = `tmp-${repo}-extract`;
  try {
    const runsRes  = await githubGet(`/repos/${GITHUB_OWNER}/${repo}/actions/workflows/${workflowFile}/runs?branch=${branch}&per_page=1`);
    const run      = runsRes.workflow_runs?.[0];
    if (!run) return { label, repo, status: "no_runs", tests: [], runUrl: null, runAt: null, conclusion: null };

    const artRes   = await githubGet(`/repos/${GITHUB_OWNER}/${repo}/actions/runs/${run.id}/artifacts`);
    const artifact = artRes.artifacts?.find(a => a.name === "cypress-results");
    if (!artifact) return { label, repo, status: "no_artifact", tests: [], runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion };

    const downloaded = downloadWithCurl(artifact.archive_download_url, tmpZip);
    if (!downloaded) return { label, repo, status: "error", error: "curl download failed", tests: [], runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion };

    const firstBytes = fs.readFileSync(tmpZip).slice(0, 4).toString("utf8");
    if (firstBytes.includes("<") || firstBytes.includes("ï»¿")) {
      if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
      return { label, repo, status: "error", error: "Got XML instead of zip — check GitHub token permissions", tests: [], runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion };
    }

    if (!extractFromZip(tmpZip, tmpDir)) {
      if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
      return { label, repo, status: "error", error: "Could not extract zip", tests: [], runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion };
    }

    const jsonPath = findJsonFile(tmpDir);
    if (!jsonPath) { cleanup(tmpZip, tmpDir); return { label, repo, status: "error", error: "No JSON file found in artifact", tests: [], runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion }; }

    const tests = parseMochawesome(fs.readFileSync(jsonPath, "utf8"));
    cleanup(tmpZip, tmpDir);
    console.log(`    ✓  ${tests.length} tests — ${tests.filter(t=>t.passed).length} passed  ${tests.filter(t=>t.failed).length} failed`);
    return { label, repo, status: "ok", tests, runUrl: run.html_url, runAt: run.created_at, conclusion: run.conclusion };
  } catch (e) {
    cleanup(tmpZip, tmpDir);
    console.log(`    ✗  ${e.message}`);
    return { label, repo, status: "error", error: e.message, tests: [], runUrl: null, runAt: null, conclusion: null };
  }
}

function cleanup(zipPath, dirPath) {
  try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch {}
  try { if (fs.existsSync(dirPath)) { fs.readdirSync(dirPath).forEach(f => fs.unlinkSync(`${dirPath}/${f}`)); fs.rmdirSync(dirPath); } } catch {}
}

// ─── Report builder ───────────────────────────────────────────────────────────
function pct(n, total) { return total === 0 ? 0 : Math.round((n / total) * 100); }

function badge(outcome) {
  const map = { Passed:["#E1F5EE","#085041","✓"], Failed:["#FCEBEB","#791F1F","✗"], Blocked:["#FAEEDA","#633806","⊘"], NotRun:["#F1EFE8","#444441","–"] };
  const [bg,color,icon] = map[outcome] || map.NotRun;
  return `<span style="background:${bg};color:${color};padding:2px 10px;border-radius:12px;font-size:11px;font-weight:500">${icon} ${outcome==="NotRun"?"Not run":outcome}</span>`;
}

function buildHTML(manual, regression, repoResults, generatedAt) {
  const PASS="#1D9E75",FAIL="#E24B4A",BLOCK="#BA7517",GRAY="#888780",BLUE="#0078d4";
  const autoTests=repoResults.flatMap(r=>r.tests), autoPassed=autoTests.filter(t=>t.passed).length, autoFailed=autoTests.filter(t=>t.failed).length, autoTotal=autoTests.length;
  const grandTotal=manual.summary.total+regression.summary.total+autoTotal;
  const grandPassed=manual.summary.passed+regression.summary.passed+autoPassed;
  const grandFailed=manual.summary.failed+regression.summary.failed+autoFailed;

  const manualRows = manual.suites.flatMap(suite => [
    `<tr style="background:#f8f7f2"><td colspan="3" style="padding:8px 16px;font-size:11px;font-weight:600;color:#5f5e5a;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #e8e6de">${suite.name}</td></tr>`,
    ...suite.cases.map((tc,i) => `<tr style="border-bottom:1px solid #f0efe8;background:${i%2===0?"#fff":"#faf9f5"}"><td style="padding:9px 16px;font-size:13px;color:#3d3d3a">${tc.title}</td><td style="padding:9px 16px;text-align:center">${badge(tc.outcome)}</td><td style="padding:9px 16px;font-size:12px;color:#888">${tc.assignedTo}</td></tr>`),
  ]).join("");

  const regressionRows = regression.suites.flatMap(suite => [
    `<tr style="background:#f0f4f8"><td colspan="3" style="padding:8px 16px;font-size:11px;font-weight:600;color:#2c4a6e;text-transform:uppercase;letter-spacing:.05em;border-bottom:1px solid #e8e6de">${suite.name}</td></tr>`,
    ...suite.cases.map((tc,i) => `<tr style="border-bottom:1px solid #f0efe8;background:${i%2===0?"#fff":"#faf9f5"}"><td style="padding:9px 16px;font-size:13px;color:#3d3d3a">${tc.title}</td><td style="padding:9px 16px;text-align:center">${badge(tc.outcome)}</td><td style="padding:9px 16px;font-size:12px;color:#888">${tc.assignedTo}</td></tr>`),
  ]).join("");

  const autoSections = repoResults.map(r => {
    if (r.status==="no_runs") return `<div style="padding:14px 16px;background:#fff;border-radius:10px;border:1px solid #e8e6de;margin-bottom:12px;font-size:13px;color:#888">No workflow runs found for <strong>${r.label}</strong></div>`;
    if (r.status==="no_artifact") return `<div style="padding:14px 16px;background:#fff;border-radius:10px;border:1px solid #FCEBEB;margin-bottom:12px"><div style="font-size:13px;font-weight:500;color:#E24B4A">⚠ ${r.label} — cypress-results artifact not found</div><div style="font-size:12px;color:#888;margin-top:4px">${r.runUrl?`<a href="${r.runUrl}" style="color:${BLUE}">View run →</a>`:""}</div></div>`;
    if (r.status==="error") return `<div style="padding:14px 16px;background:#fff;border-radius:10px;border:1px solid #e8e6de;margin-bottom:12px;font-size:13px;color:#888">Could not fetch results for <strong>${r.label}</strong>: ${r.error}</div>`;
    const rPassed=r.tests.filter(t=>t.passed).length, rFailed=r.tests.filter(t=>t.failed).length;
    const sColor=r.conclusion==="success"?PASS:r.conclusion==="failure"?FAIL:GRAY;
    const sText=r.conclusion==="success"?"✓ Passed":r.conclusion==="failure"?"✗ Failed":r.conclusion||"Pending";
    const rows=r.tests.map((t,i)=>`<tr style="border-bottom:1px solid #f0efe8;background:${i%2===0?"#fff":"#faf9f5"}"><td style="padding:8px 16px;font-size:13px;color:#3d3d3a">${t.title.length>90?t.title.substring(0,90)+"…":t.title}</td><td style="padding:8px 16px;text-align:center">${badge(t.passed?"Passed":t.failed?"Failed":"NotRun")}</td><td style="padding:8px 16px;font-size:12px;color:#888">Cypress</td></tr>`).join("");
    return `<div style="border-radius:10px;border:1px solid #e8e6de;overflow:hidden;margin-bottom:16px"><div style="background:#faf9f5;padding:12px 16px;border-bottom:1px solid #e8e6de;display:flex;align-items:center;justify-content:space-between"><div><span style="font-size:14px;font-weight:600;color:#1a1a18">${r.label}</span><span style="font-size:12px;color:#aaa;margin-left:8px">${r.repo}</span>${r.runAt?`<span style="font-size:11px;color:#bbb;margin-left:8px">· ${new Date(r.runAt).toLocaleString("en-GB")}</span>`:""}</div><div style="display:flex;align-items:center;gap:14px"><span style="font-size:12px;color:${sColor};font-weight:500">${sText}</span><span style="font-size:12px;color:#888">Pass rate: <strong style="color:${PASS}">${pct(rPassed,r.tests.length)}%</strong></span>${r.runUrl?`<a href="${r.runUrl}" style="font-size:12px;color:${BLUE}" target="_blank">View run →</a>`:""}</div></div>${r.tests.length?`<table style="width:100%;border-collapse:collapse"><thead><tr style="background:#faf9f5"><th style="padding:8px 16px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:#888;text-align:left;border-bottom:1px solid #e8e6de">Test</th><th style="padding:8px 16px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:#888;text-align:center;width:120px;border-bottom:1px solid #e8e6de">Result</th><th style="padding:8px 16px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:#888;width:100px;border-bottom:1px solid #e8e6de">Run by</th></tr></thead><tbody>${rows}</tbody></table>`:`<div style="padding:14px 16px;font-size:13px;color:#888">No test results in artifact.</div>`}</div>`;
  }).join("");

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>QA Report — ${manual.planName}</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f8f7f2;color:#2c2c2a;-webkit-print-color-adjust:exact}.page{max-width:1000px;margin:0 auto;padding:40px 28px}h1{font-size:22px;font-weight:600;color:#1a1a18;margin-bottom:4px}.meta{font-size:13px;color:#888;margin-bottom:28px}.logo{display:flex;align-items:center;gap:10px;margin-bottom:20px}.logo-box{width:32px;height:32px;background:${BLUE};border-radius:8px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:13px}.metrics{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:20px}.metric{background:#fff;border-radius:10px;border:1px solid #e8e6de;padding:16px 12px;text-align:center}.metric-num{font-size:28px;font-weight:600;line-height:1}.metric-lbl{font-size:11px;color:#888;text-transform:uppercase;letter-spacing:.06em;margin-top:5px}.progress{height:8px;background:#e8e6de;border-radius:4px;overflow:hidden;display:flex;margin-bottom:20px}.section-title{font-size:15px;font-weight:600;color:#1a1a18;margin:24px 0 12px;padding-bottom:8px;border-bottom:2px solid #e8e6de}.table-wrap{background:#fff;border-radius:12px;border:1px solid #e8e6de;overflow:hidden;margin-bottom:20px}.table-head{padding:12px 16px;background:#faf9f5;border-bottom:1px solid #e8e6de;display:flex;align-items:center;justify-content:space-between}table{width:100%;border-collapse:collapse}th{padding:9px 16px;background:#faf9f5;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#888;text-align:left;border-bottom:1px solid #e8e6de}.footer{text-align:center;font-size:12px;color:#aaa;margin-top:24px;padding-bottom:20px}@media print{body{background:#fff}.page{padding:20px}}</style></head><body><div class="page"><div class="logo"><div class="logo-box">QA</div><span style="font-size:14px;font-weight:600;color:#3d3d3a">QAShal-IoT</span></div><h1>Combined Test Execution Report</h1><div class="meta">Plan: <strong>${manual.planName}</strong> &nbsp;·&nbsp; Generated: ${generatedAt} &nbsp;·&nbsp; Project: ${PROJECT}</div><div class="metrics"><div class="metric"><div class="metric-num" style="color:#1a1a18">${grandTotal}</div><div class="metric-lbl">Total</div></div><div class="metric"><div class="metric-num" style="color:${PASS}">${grandPassed}</div><div class="metric-lbl">Passed</div></div><div class="metric"><div class="metric-num" style="color:${FAIL}">${grandFailed}</div><div class="metric-lbl">Failed</div></div><div class="metric"><div class="metric-num" style="color:${GRAY}">${manual.summary.total}</div><div class="metric-lbl">Manual</div></div><div class="metric"><div class="metric-num" style="color:${BLUE}">${autoTotal}</div><div class="metric-lbl">Automated</div></div></div><div class="progress"><div style="width:${pct(grandPassed,grandTotal)}%;background:${PASS};height:100%"></div><div style="width:${pct(grandFailed,grandTotal)}%;background:${FAIL};height:100%"></div><div style="width:${pct(manual.summary.blocked,grandTotal)}%;background:${BLOCK};height:100%"></div></div><div class="section-title">Functional tests — ${manual.planName}</div><div class="table-wrap"><div class="table-head"><h2>New feature test results</h2><span style="font-size:13px;color:#888">Pass rate: <strong style="color:${PASS}">${pct(manual.summary.passed,manual.summary.total)}%</strong></span></div><table><thead><tr><th>Test case</th><th style="width:120px;text-align:center">Result</th><th style="width:140px">Tester</th></tr></thead><tbody>${manualRows||"<tr><td colspan='3' style='padding:14px 16px;color:#888;font-size:13px'>No functional test results yet</td></tr>"}</tbody></table></div><div class="section-title">Regression — Manual</div><div class="table-wrap"><div class="table-head"><h2>Manual regression results</h2><span style="font-size:13px;color:#888">Pass rate: <strong style="color:${PASS}">${pct(regression.summary.passed,regression.summary.total)}%</strong></span></div><table><thead><tr><th>Test case</th><th style="width:120px;text-align:center">Result</th><th style="width:140px">Tester</th></tr></thead><tbody>${regressionRows||"<tr><td colspan='3' style='padding:14px 16px;color:#888;font-size:13px'>No regression results yet — execute regression suite in Azure Test Plans</td></tr>"}</tbody></table></div><div class="section-title">Automated tests — GitHub Actions</div>${autoSections||"<div style='padding:14px;color:#888;font-size:13px'>No automation results yet</div>"}<div class="footer">Generated by QAShal-IoT &nbsp;·&nbsp; ${generatedAt}</div></div></body></html>`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────
function openBrowser(filePath) {
  const url = `file://${filePath.replace(/\\/g, "/")}`;
  const cmd = process.platform==="win32" ? `start "" "${url}"` : process.platform==="darwin" ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

async function main() {
  console.log("\n╔══════════════════════════════════════════════════════════════╗");
  console.log("║   QAShal-IoT — Combined Report                              ║");
  console.log(`║   Project: ${PROJECT.padEnd(49)}║`);
  console.log("╚══════════════════════════════════════════════════════════════╝\n");

  try { execSync("curl --version", { stdio: "pipe" }); } catch { console.error("  ✗  curl not available.\n"); process.exit(1); }

  // Step 1 — Ask tester to type the release name directly
  let manual;
  let selectedPlan = null;
  try {
    const releaseName = await askQuestion("  Enter release name (e.g. Release03222026): ");
    if (!releaseName.trim()) { console.log("  No release name entered.\n"); process.exit(0); }

    console.log("\n  Looking up release in Azure Test Plans...");
    // Paginate through all plans — handles projects with 100+ test plans
    const allPlans = [];
    let skip = 0;
    while (true) {
      const r = await azureGet(`testplan/plans?api-version=7.0&$top=100&$skip=${skip}`);
      const batch = r.value || [];
      allPlans.push(...batch);
      if (batch.length < 100) break;
      skip += 100;
    }

    // Exact match first, then partial
    selectedPlan = allPlans.find(p => p.name.toLowerCase() === releaseName.trim().toLowerCase())
                || allPlans.find(p => p.name.toLowerCase().includes(releaseName.trim().toLowerCase()));

    if (!selectedPlan) {
      throw new Error(`Release plan "${releaseName.trim()}" not found. Check the name matches Azure Test Plans exactly.`);
    }

    console.log(`  ✓  Found: "${selectedPlan.name}"\n`);
    console.log("Fetching manual test results...");
    manual = await fetchManualResults(selectedPlan);
    console.log(`  ✓  ${manual.summary.total} test points  (${manual.summary.passed} passed  ${manual.summary.failed} failed  ${manual.summary.notRun} not run)\n`);
  } catch (e) {
    console.log(`  ✗  Azure error: ${e.message}\n`);
    manual = { planName: "Azure Error", suites: [], summary: { total:0,passed:0,failed:0,blocked:0,notRun:0 } };
  }

  // Step 2 — GitHub automation results
  console.log("Fetching automation results from GitHub...");
  const repoResults = [];
  for (const repo of REPOS) repoResults.push(await fetchRepoResults(repo));

  // Step 3 — Fetch regression results from within the selected release
  let regression = { suites: [], summary: { total:0,passed:0,failed:0,blocked:0,notRun:0 } };
  if (selectedPlan) {
    console.log("Fetching regression results...");
    regression = await fetchRegressionResults(selectedPlan);
    console.log(`  ✓  ${regression.summary.total} regression tests  (${regression.summary.passed} passed  ${regression.summary.failed} failed  ${regression.summary.notRun} not run)\n`);
  }

  const generatedAt = new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });

  const html        = buildHTML(manual, regression, repoResults, generatedAt);
  const filename    = `report-${manual.planName.replace(/[^a-z0-9]/gi,"-")}-${Date.now()}.html`;
  fs.writeFileSync(filename, html, "utf8");

  const autoTotal  = repoResults.reduce((a,r)=>a+r.tests.length,0);
  const autoPassed = repoResults.reduce((a,r)=>a+r.tests.filter(t=>t.passed).length,0);
  const autoFailed = repoResults.reduce((a,r)=>a+r.tests.filter(t=>t.failed).length,0);

  console.log(`\n${"─".repeat(64)}`);
  console.log("  SUMMARY\n");
  console.log(`  Functional: ${manual.summary.total} total  (${manual.summary.passed} passed  ${manual.summary.failed} failed  ${manual.summary.notRun} not run)`);
  console.log(`  Regression: ${regression.summary.total} total  (${regression.summary.passed} passed  ${regression.summary.failed} failed  ${regression.summary.notRun} not run)`);
  console.log(`  Automated : ${autoTotal} total  (${autoPassed} passed  ${autoFailed} failed)`);
  console.log(`  Overall   : ${autoPassed+manual.summary.passed} passed / ${autoTotal+manual.summary.total} total`);
  console.log(`\n  Report    : ${filename}`);
  console.log("  Opening in browser...\n");

  openBrowser(`${process.cwd()}\\${filename}`);
}

main().catch(e => { console.error("\nError:", e.message); process.exit(1); });
