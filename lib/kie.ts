import {
  editPrompt,
  Nb3Error,
  type Nb3Image,
  type Nb3Request,
  type Nb3Result,
} from "./nb3";

const UPLOAD_URL = "https://kieai.redpandaai.co/api/file-base64-upload";
const CREATE_TASK_URL = "https://api.kie.ai/api/v1/jobs/createTask";
const RECORD_INFO_URL = "https://api.kie.ai/api/v1/jobs/recordInfo";
const CREDIT_USD = 0.005;
const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 10 * 60_000;
const MAX_POLL_FAILURES = 5; // in a row
const DOWNLOAD_ATTEMPTS = 3;
const POLL_REQUEST_TIMEOUT_MS = 30_000;
const DOWNLOAD_REQUEST_TIMEOUT_MS = 120_000;

type KieResolution = "1K" | "2K" | "4K";

export type KieTaskBody = {
  model: "nano-banana-3" | "nano-banana-3-layer-decomposition";
  input: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function apiKey(): string {
  const key = process.env.KIE_API_KEY;
  if (!key) throw new Nb3Error("KIE_API_KEY is not set", 500);
  return key;
}

// Kie supports 1K-4K; the editor only offers those, so API-only 8K is capped.
function toResolution(size: Nb3Request["imageSize"]): KieResolution {
  return size === "8K" ? "4K" : (size ?? "2K");
}

export function buildKieInput(req: Nb3Request, imageUrls: string[]): KieTaskBody {
  const resolution = toResolution(req.imageSize);

  if (req.op === "transparent") {
    return {
      model: "nano-banana-3",
      input: {
        prompt: req.prompt,
        resolution,
        aspect_ratio: req.aspectRatio ?? "auto",
        background: "transparent",
        ...(req.image ? { image_input: imageUrls } : {}),
      },
    };
  }

  if (req.op === "layers") {
    if (!req.image) throw new Nb3Error("layers requires image", 400);
    const imageUrl = imageUrls[0];
    if (!imageUrl) throw new Nb3Error("layers requires an uploaded image", 502);
    return {
      model: "nano-banana-3-layer-decomposition",
      input: { image_url: imageUrl, prompt: req.prompt, resolution },
    };
  }

  if (req.op === "edit") {
    if (imageUrls.length === 0) throw new Nb3Error("edit requires an uploaded image", 502);
    return {
      model: "nano-banana-3",
      input: {
        prompt: editPrompt(req.prompt, imageUrls.length - 1),
        image_input: imageUrls,
        resolution,
        aspect_ratio: req.aspectRatio ?? "auto",
      },
    };
  }

  throw new Nb3Error(`Kie does not support op "${req.op}"`, 400);
}

async function kieFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    throw new Nb3Error(`Kie request failed: ${message}`, 502);
  }
}

async function readJson(response: Response, label: string): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    throw new Nb3Error(`${label} response could not be read`, 502);
  }
  if (!text.trim()) throw new Nb3Error(`${label} returned an empty response`, 502);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Nb3Error(`${label} returned invalid JSON`, 502);
  }
}

function apiError(payload: unknown, fallback: string): string {
  return isRecord(payload) && typeof payload.msg === "string" && payload.msg.trim()
    ? payload.msg
    : fallback;
}

function fileExtension(mime: string): string {
  const subtype = mime.split("/")[1]?.split("+")[0]?.toLowerCase() ?? "";
  if (subtype === "jpeg") return "jpg";
  return subtype.replace(/[^a-z0-9]/g, "") || "png";
}

export function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

const KIE_MIMES = new Set(["image/png", "image/jpeg"]);

export function assertKieMime(image: Nb3Image): void {
  if (!KIE_MIMES.has(image.mime)) {
    throw new Nb3Error(
      `Kie only accepts image/png and image/jpeg, got ${image.mime}`,
      400,
    );
  }
}

async function uploadImage(image: Nb3Image, key: string): Promise<string> {
  const response = await kieFetch(UPLOAD_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      base64Data: `data:${image.mime};base64,${image.data}`,
      uploadPath: "pentimento",
      fileName: `pentimento-${crypto.randomUUID()}.${fileExtension(image.mime)}`,
    }),
  });
  const payload = await readJson(response, "Kie upload");
  if (!response.ok || !isRecord(payload) || payload.code !== 200) {
    throw new Nb3Error(
      `Kie upload failed: ${apiError(payload, `HTTP ${response.status}`)}`,
      502,
    );
  }
  const data = payload.data;
  const downloadUrl = isRecord(data) && typeof data.downloadUrl === "string"
    ? data.downloadUrl
    : null;
  if (!downloadUrl) throw new Nb3Error("Kie upload returned no download URL", 502);
  return downloadUrl;
}

async function createTask(body: KieTaskBody, key: string): Promise<string> {
  let response: Response;
  try {
    response = await kieFetch(CREATE_TASK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // Never retried: Kie may have started (and billed) the task already.
    throw new Nb3Error(messageOf(e), 502, true);
  }
  // 4xx is a refusal; anything else unreadable may still have started a task.
  const refused = response.status >= 400 && response.status < 500;
  let payload: unknown;
  try {
    payload = await readJson(response, "Kie task creation");
  } catch (e) {
    throw new Nb3Error(messageOf(e), 502, !refused);
  }
  if (!response.ok || !isRecord(payload) || payload.code !== 200) {
    throw new Nb3Error(
      `Kie task creation failed: ${apiError(payload, `HTTP ${response.status}`)}`,
      502,
    );
  }
  const data = payload.data;
  const taskId = isRecord(data) && typeof data.taskId === "string" ? data.taskId : null;
  if (!taskId) throw new Nb3Error("Kie task creation returned no task id", 502, true);
  return taskId;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type StatusReply =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; message: string; retry: boolean };

async function readStatus(taskId: string, key: string): Promise<StatusReply> {
  let response: Response;
  let payload: unknown;
  try {
    response = await kieFetch(
      `${RECORD_INFO_URL}?taskId=${encodeURIComponent(taskId)}`,
      {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(POLL_REQUEST_TIMEOUT_MS),
      },
    );
    payload = await readJson(response, "Kie status");
  } catch (e) {
    return { ok: false, message: messageOf(e), retry: true };
  }
  if (response.ok && isRecord(payload) && payload.code === 200 && isRecord(payload.data)) {
    return { ok: true, data: payload.data };
  }
  // Kie can report the real status in the body of an HTTP 200.
  const code =
    response.ok && isRecord(payload) && typeof payload.code === "number"
      ? payload.code
      : response.status;
  const refused = code >= 400 && code < 500 && code !== 408 && code !== 429;
  return {
    ok: false,
    message: `Kie status request failed: ${apiError(payload, `HTTP ${code}`)}`,
    retry: !refused,
  };
}

// The task is already paid for, so a failed status request is retried: only a
// refusal or several failures in a row give up.
async function pollTask(taskId: string, key: string): Promise<Record<string, unknown>> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let failures = 0;

  for (;;) {
    const reply = await readStatus(taskId, key);
    if (reply.ok) {
      failures = 0;
      const { data } = reply;
      if (data.state === "fail") {
        const message = typeof data.failMsg === "string" && data.failMsg.trim()
          ? data.failMsg
          : "unknown error";
        throw new Nb3Error(`Kie task failed: ${message}`, 502);
      }
      if (data.state === "success") return data;
    } else {
      failures += 1;
      if (!reply.retry || failures >= MAX_POLL_FAILURES) {
        throw new Nb3Error(reply.message, 502);
      }
    }
    if (Date.now() >= deadline) {
      throw new Nb3Error("Kie task timed out after 10 minutes", 504);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

function readResultUrls(data: Record<string, unknown>): string[] {
  const { resultJson } = data;
  if (typeof resultJson !== "string" || !resultJson.trim()) {
    throw new Nb3Error("Kie returned no result data", 502);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(resultJson) as unknown;
  } catch {
    throw new Nb3Error("Kie returned an invalid result payload", 502);
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.resultUrls)) {
    throw new Nb3Error("Kie returned an invalid result payload", 502);
  }

  const urls = parsed.resultUrls.filter(
    (url): url is string => typeof url === "string" && url.length > 0,
  );
  if (urls.length === 0) throw new Nb3Error("Kie returned no images", 502);
  return urls;
}

async function downloadImage(url: string): Promise<Nb3Image> {
  if (!isHttpsUrl(url)) {
    throw new Nb3Error("Kie returned a non-https result URL", 502);
  }
  const response = await kieFetch(url, {
    signal: AbortSignal.timeout(DOWNLOAD_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Nb3Error(`Kie result download failed (HTTP ${response.status})`, 502);
  }
  const contentType = response.headers.get("content-type");
  const mime = contentType?.split(";")[0]?.trim() || "image/png";
  const buffer = Buffer.from(await response.arrayBuffer());
  return { mime, data: buffer.toString("base64") };
}

async function downloadWithRetry(url: string): Promise<Nb3Image> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await downloadImage(url);
    } catch (e) {
      if (attempt >= DOWNLOAD_ATTEMPTS || !isHttpsUrl(url)) throw e;
      await sleep(attempt * 1_000);
    }
  }
}

// Fetches a task's result. Images that arrive are kept even when others fail;
// the warning carries the failed links so they can still be saved by hand.
async function collectResult(taskId: string, key: string): Promise<Nb3Result> {
  const record = await pollTask(taskId, key);
  const urls = readResultUrls(record);

  const images: Nb3Image[] = [];
  const failed: string[] = [];
  for (const url of urls) {
    try {
      images.push(await downloadWithRetry(url));
    } catch {
      failed.push(url);
    }
  }
  if (images.length === 0) {
    throw new Nb3Error(
      `Kie finished, but no image could be downloaded: ${failed.join(" ")}`,
      502,
    );
  }

  const credits = record.creditsConsumed;
  return {
    images,
    usage: null,
    ...(typeof credits === "number" && Number.isFinite(credits)
      ? { costUsd: credits * CREDIT_USD }
      : {}),
    ...(failed.length > 0
      ? {
          warning: `${failed.length} of ${urls.length} images could not be downloaded from Kie (task ${taskId}). Try the links: ${failed.join(" ")}`,
        }
      : {}),
  };
}

export async function runKie(req: Nb3Request): Promise<Nb3Result> {
  if (req.op !== "transparent" && req.op !== "layers" && req.op !== "edit") {
    throw new Nb3Error(`Kie does not support op "${req.op}"`, 400);
  }

  const key = apiKey();
  const imageUrls: string[] = [];
  if (req.op === "edit") {
    if (!req.image) throw new Nb3Error("edit requires image", 400);
    const inputs = [req.image, ...(req.references ?? [])];
    for (const input of inputs) assertKieMime(input);
    for (const input of inputs) imageUrls.push(await uploadImage(input, key));
  } else if (req.image) {
    imageUrls.push(await uploadImage(req.image, key));
  }

  const taskId = await createTask(buildKieInput(req, imageUrls), key);
  try {
    return await collectResult(taskId, key);
  } catch (e) {
    // From here on the task exists at Kie: name it, and count it as billable.
    throw new Nb3Error(
      `${messageOf(e)} (Kie task ${taskId})`,
      e instanceof Nb3Error ? e.status : 502,
      true,
    );
  }
}
