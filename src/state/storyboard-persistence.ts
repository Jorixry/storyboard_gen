/**
 * Browser-local storyboard storage (D040): IndexedDB only — no backend, no
 * account, no sync. Writes resolve after the transaction COMMITS, never after
 * a request succeeds. A project and the image assets it references are
 * written in ONE transaction: if any referenced asset is missing the whole
 * write aborts and the previously committed project stays intact (P11A).
 */
import {
  referencedAssetIds,
  storyboardProjectSchema,
  type StoryboardProject,
} from "@/domain/storyboard-project";

const DATABASE_NAME = "storyboard-director-projects";
const DATABASE_VERSION = 2;
const PROJECT_STORE = "projects";
const ASSET_STORE = "assets";
const ASSET_PROJECT_INDEX = "byProject";

interface AssetRecord {
  id: string;
  projectId: string;
  bytes: Uint8Array;
}

export async function openStoryboardDatabase(
  factory: IDBFactory = indexedDB,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    let abandoned = false;
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_STORE))
        database.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      if (!database.objectStoreNames.contains(ASSET_STORE))
        database
          .createObjectStore(ASSET_STORE, { keyPath: "id" })
          .createIndex(ASSET_PROJECT_INDEX, "projectId");
    };
    request.onerror = () => reject(request.error ?? new Error("无法打开本地项目存储"));
    request.onblocked = () => {
      abandoned = true;
      reject(new Error("本地项目存储被其他窗口占用，请关闭旧窗口后重试"));
    };
    request.onsuccess = () => {
      if (abandoned) {
        request.result.close();
        return;
      }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

function completion(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("本地项目存储失败"));
    tx.onabort = () => reject(tx.error ?? new Error("本地项目保存已取消"));
  });
}

function run<T>(
  database: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  operation: (tx: IDBTransaction) => () => T,
): Promise<T> {
  const tx = database.transaction(stores, mode);
  const done = completion(tx);
  let result: () => T;
  try {
    result = operation(tx);
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Already finished; the original error is what matters.
    }
    done.catch(() => undefined);
    return Promise.reject(error);
  }
  return done.then(() => result());
}

export class MissingAssetError extends Error {
  constructor(assetId: string) {
    super(`图片资产缺失：${assetId}，项目未保存`);
    this.name = "MissingAssetError";
  }
}

/**
 * Saves the project plus any new assets atomically; deletes this project's
 * assets that are no longer referenced (evicted versions).
 */
export async function saveStoryboardProject(
  database: IDBDatabase,
  input: StoryboardProject,
  newAssets: ReadonlyMap<string, Uint8Array> = new Map(),
): Promise<void> {
  const project = storyboardProjectSchema.parse(input);
  const referenced = referencedAssetIds(project);
  let missing: string | null = null;
  let conflict: string | null = null;
  try {
    await run(database, [PROJECT_STORE, ASSET_STORE], "readwrite", (tx) => {
      const assets = tx.objectStore(ASSET_STORE);
      for (const [id, bytes] of newAssets) {
        if (!referenced.has(id)) continue;
        const existing = assets.get(id);
        existing.onsuccess = () => {
          const record = existing.result as AssetRecord | undefined;
          if (record && record.projectId !== project.id) {
            conflict = id;
            tx.abort();
            return;
          }
          assets.put({ id, projectId: project.id, bytes } satisfies AssetRecord);
        };
      }
      const owned = assets.index(ASSET_PROJECT_INDEX).getAllKeys(project.id);
      owned.onsuccess = () => {
        const ownedIds = new Set(owned.result.map(String));
        for (const id of ownedIds) if (!referenced.has(id)) assets.delete(id);
        for (const id of referenced) {
          if (!ownedIds.has(id) && !newAssets.has(id)) {
            missing = id;
            tx.abort();
            return;
          }
        }
        tx.objectStore(PROJECT_STORE).put(project);
      };
      return () => undefined;
    });
  } catch (error) {
    if (conflict !== null) throw new Error(`图片资产 ID 与其他分镜板冲突：${conflict}，项目未保存`);
    if (missing !== null) throw new MissingAssetError(missing);
    throw error;
  }
}

export async function loadStoryboardProject(
  database: IDBDatabase,
  id: string,
): Promise<StoryboardProject | null> {
  const stored = await run(database, [PROJECT_STORE], "readonly", (tx) => {
    const request = tx.objectStore(PROJECT_STORE).get(id);
    return () => request.result as unknown;
  });
  return stored === undefined ? null : storyboardProjectSchema.parse(stored);
}

export async function listStoryboardProjects(database: IDBDatabase): Promise<StoryboardProject[]> {
  const rows = await run(database, [PROJECT_STORE], "readonly", (tx) => {
    const request = tx.objectStore(PROJECT_STORE).getAll();
    return () => request.result as unknown[];
  });
  // Corrupt data is an explicit failure, not a silently discarded project.
  return rows.map((row: unknown) => storyboardProjectSchema.parse(row));
}

/** Home-page listing: valid projects plus the ids of records that failed validation. */
export async function listStoryboardProjectsReport(
  database: IDBDatabase,
): Promise<{ projects: StoryboardProject[]; corruptIds: string[] }> {
  const rows = await run(database, [PROJECT_STORE], "readonly", (tx) => {
    const request = tx.objectStore(PROJECT_STORE).getAll();
    return () => request.result as unknown[];
  });
  const projects: StoryboardProject[] = [];
  const corruptIds: string[] = [];
  for (const row of rows) {
    const result = storyboardProjectSchema.safeParse(row);
    if (result.success) projects.push(result.data);
    else corruptIds.push(String((row as { id?: unknown })?.id ?? "?"));
  }
  return { projects, corruptIds };
}

export async function loadProjectAssets(
  database: IDBDatabase,
  project: StoryboardProject,
): Promise<Map<string, Uint8Array>> {
  const ids = [...referencedAssetIds(project)];
  const records = await run(database, [ASSET_STORE], "readonly", (tx) => {
    const store = tx.objectStore(ASSET_STORE);
    const requests = ids.map((id) => store.get(id));
    return () => requests.map((request) => request.result as AssetRecord | undefined);
  });
  const assets = new Map<string, Uint8Array>();
  records.forEach((record, index) => {
    if (!record || record.projectId !== project.id) throw new MissingAssetError(ids[index]);
    assets.set(record.id, new Uint8Array(record.bytes));
  });
  return assets;
}

export async function deleteStoryboardProject(database: IDBDatabase, id: string): Promise<void> {
  await run(database, [PROJECT_STORE, ASSET_STORE], "readwrite", (tx) => {
    tx.objectStore(PROJECT_STORE).delete(id);
    const assets = tx.objectStore(ASSET_STORE);
    const owned = assets.index(ASSET_PROJECT_INDEX).getAllKeys(id);
    owned.onsuccess = () => {
      for (const key of owned.result) assets.delete(key);
    };
    return () => undefined;
  });
}
