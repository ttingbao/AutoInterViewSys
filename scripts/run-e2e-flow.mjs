import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const requestPath = process.argv[2];

if (!requestPath) {
  console.log(
    JSON.stringify({
      success: false,
      summary: "Missing request file path.",
      debug: {
        steps: [],
        console: [],
        page_errors: [],
        network_failures: [],
        artifact_paths: [],
      },
    }),
  );
  process.exit(0);
}

const request = JSON.parse(await fs.readFile(requestPath, "utf-8"));
const frontendUrl = request.frontend_url ?? "http://127.0.0.1:4173";
const backendUrl = new URL(frontendUrl);
backendUrl.port = "8000";
const backendBase = `${backendUrl.protocol}//${backendUrl.hostname}:${backendUrl.port}`;
const artifactDir = path.resolve(request.artifact_dir ?? "test-artifacts");
await fs.mkdir(artifactDir, { recursive: true });

const defaultAnswers = [
  "I am a software engineering student who enjoys turning open-ended problems into clear delivery steps.",
  "I worked on a campus scheduling system and contributed to requirement analysis, backend rules, and interface delivery.",
  "The school relied on manual scheduling before. I owned the backend rule model and translated teacher, room, and course constraints into configurable logic.",
  "I prioritized the core scheduling rules first, aligned milestones with teammates, and handled conflict cases by protecting high-priority courses before optimizing the rest.",
  "The final tool reduced manual scheduling time and cut conflicts significantly. If I repeated the project, I would add monitoring and alerting earlier.",
  "My strongest trait is structured execution. I break complex work down quickly and keep moving until the result is stable.",
  "During one deadline-heavy competition, the API started failing while requirements were still changing. I first stabilized the core path and split the incident into smaller tracks.",
  "I paused lower-priority work, coordinated log review with teammates, and made one decision point explicit: recover the critical submit flow before reopening feature requests.",
  "After recovery, we documented the root cause, added fallback handling, and improved our regression checklist so the next incident was much faster to resolve.",
];

const answers = request.answers?.length ? request.answers : defaultAnswers;
const debug = {
  steps: [],
  console: [],
  page_errors: [],
  network_failures: [],
  artifact_paths: [],
};

let browser;
let context;
let page;

try {
  const registerPayload = {
    username: request.candidate?.username ?? "e2e_user_2026",
    name: request.candidate?.name ?? "Test Candidate",
    major: request.candidate?.major ?? "Software Engineering",
    age: request.candidate?.age ?? 21,
    student_id: request.candidate?.student_id ?? "20260001",
    gender: request.candidate?.gender ?? "other",
    education_level: request.candidate?.education_level ?? "undergraduate",
    password: "123456",
  };
  const registerResp = await fetch(`${backendBase}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(registerPayload),
  });
  debug.steps.push(`Register API status: ${registerResp.status}`);

  browser = await chromium.launch({
    headless: true,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });

  context = await browser.newContext({
    permissions: ["microphone"],
  });
  page = await context.newPage();

  page.on("console", (message) => {
    debug.console.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    debug.page_errors.push(String(error));
  });
  page.on("requestfailed", (requestItem) => {
    debug.network_failures.push(
      `${requestItem.method()} ${requestItem.url()} -> ${requestItem.failure()?.errorText ?? "unknown"}`,
    );
  });

  debug.steps.push(`Open login page: ${frontendUrl}`);
  await page.goto(frontendUrl, { waitUntil: "networkidle" });

  await page.getByTestId("input-username").fill(request.candidate?.username ?? "e2e_user_2026");
  await page.getByTestId("input-password").fill("123456");
  const projectSelect = page.getByTestId("input-project-name");
  if (await projectSelect.count()) {
    await projectSelect.selectOption({ index: 0 });
  }
  await page.getByTestId("login-submit").click();

  await page.waitForURL("**/microphone");
  debug.steps.push("Login complete. Microphone check page opened.");

  await page.getByTestId("microphone-status").waitFor({ timeout: 10000 });
  await page.waitForFunction(
    () => {
      const element = document.querySelector('[data-testid="microphone-status"]');
      return (
        element &&
        (element.textContent?.includes("麦克风可用") ||
          element.textContent?.includes("麦克风不可用"))
      );
    },
    {},
    { timeout: 10000 },
  );
  const microphoneStatus = await page.getByTestId("microphone-status").innerText();
  if (!microphoneStatus.includes("麦克风可用")) {
    throw new Error(`Microphone check failed: ${microphoneStatus}`);
  }

  await page.getByTestId("enter-interview").click();
  await page.waitForURL("**/interview");
  debug.steps.push("Interview page opened.");

  let answerIndex = 0;
  for (let loop = 0; loop < 12; loop += 1) {
    const completionBanner = page.getByTestId("interview-complete");
    if ((await completionBanner.count()) && (await completionBanner.isVisible())) {
      debug.steps.push("Interview completion state detected.");
      break;
    }

    const prompt = await page.getByTestId("current-question").innerText();
    debug.steps.push(`Answer prompt: ${prompt}`);

    const answer = answers[Math.min(answerIndex, answers.length - 1)];
    answerIndex += 1;

    await page.getByTestId("transcript-textarea").fill(answer);
    await page.getByTestId("submit-answer").waitFor({ state: "visible", timeout: 10000 });
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="submit-answer"]');
      return btn && !btn.hasAttribute("disabled");
    });
    await page.getByTestId("submit-answer").click();
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="submit-answer"]');
      return btn && !btn.hasAttribute("disabled");
    });
    await page.waitForFunction(
      (previousPrompt) => {
        const completion = document.querySelector('[data-testid="interview-complete"]');
        if (completion) return true;
        const promptNode = document.querySelector('[data-testid="current-question"]');
        const promptText = promptNode?.textContent?.trim();
        return Boolean(promptText && promptText !== previousPrompt);
      },
      prompt,
      { timeout: 10000 },
    );
    await page.waitForTimeout(200);
  }

  const completedText = await page.getByTestId("status-chip").innerText();
  const finalScreenshot = path.join(artifactDir, `e2e-success-${Date.now()}.png`);
  await page.screenshot({ path: finalScreenshot, fullPage: true });
  debug.artifact_paths.push(finalScreenshot);

  const success = completedText.includes("已完成");
  const summary = success
    ? "End-to-end interview flow completed successfully."
    : `Interview flow did not finish. Current status: ${completedText}`;

  console.log(JSON.stringify({ success, summary, debug }));
} catch (error) {
  debug.page_errors.push(String(error));

  if (page) {
    const failureScreenshot = path.join(artifactDir, `e2e-failure-${Date.now()}.png`);
    await page.screenshot({ path: failureScreenshot, fullPage: true }).catch(() => {});
    debug.artifact_paths.push(failureScreenshot);
  }

  console.log(
    JSON.stringify({
      success: false,
      summary: "End-to-end interview flow failed.",
      debug,
    }),
  );
} finally {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
}
