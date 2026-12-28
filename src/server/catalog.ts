import { CodexSubprocess } from "../subprocess/manager.js";
import { CONFIG } from "./config.js";

export async function readModels(worker: Pick<CodexSubprocess, "start" | "listModels" | "kill"> = new CodexSubprocess()) {
  const ids = new Set<string>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  try {
    await worker.start({ model: CONFIG.defaultModel });
    do {
      const page = await worker.listModels(cursor);
      for (const item of page.data) {
        const id = item.model || item.id;
        if (!item.hidden && typeof id === "string" && id.trim()) ids.add(id.trim());
      }
      cursor = page.nextCursor || undefined;
      if (cursor) {
        if (seen.has(cursor) || seen.size >= 100) throw new Error("Invalid model pagination");
        seen.add(cursor);
      }
    } while (cursor);
    return [...ids];
  } finally {
    worker.kill();
  }
}

export class ModelCatalog {
  private ids = [CONFIG.defaultModel];
  private expires = 0;
  private pending?: Promise<readonly string[]>;

  constructor(private load = () => readModels(), private now = Date.now) {}

  has(id: string) {
    return id === CONFIG.defaultModel || this.ids.includes(id);
  }

  async get(): Promise<readonly string[]> {
    if (this.now() < this.expires) return this.ids;
    return this.pending ??= this.refresh().finally(() => { this.pending = undefined; });
  }

  private async refresh() {
    try {
      const ids = await this.load();
      if (!ids.length) throw new Error("Empty model list");
      this.ids = ids;
      this.expires = this.now() + 300_000;
    } catch {
      console.warn("Codex model/list unavailable, using cached or default models");
      this.expires = this.now() + 15_000;
    }
    return this.ids;
  }
}

export const catalog = new ModelCatalog();
