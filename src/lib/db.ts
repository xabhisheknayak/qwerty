import Dexie, { type Table } from "dexie";
import type { LectureRecord } from "../types/qwerty";

/**
 * Extension-origin IndexedDB store for Qwerty lecture notebooks and screenshots.
 * Accessed from `chrome-extension://` contexts (background, popup, notes).
 */
export class QwertyDB extends Dexie {
  lectures!: Table<LectureRecord, string>;

  constructor() {
    super("QwertyDB");
    this.version(1).stores({
      lectures: "videoId, updatedAt"
    });
  }
}

export const db = new QwertyDB();

export type LectureSaveInput = Omit<LectureRecord, "updatedAt"> & {
  updatedAt?: number;
};

/**
 * Inserts or updates a lecture notebook keyed by `videoId`.
 */
export async function saveLecture(
  record: LectureSaveInput
): Promise<LectureRecord> {
  const nextRecord: LectureRecord = {
    ...record,
    updatedAt:
      typeof record.updatedAt === "number" && record.updatedAt > 0
        ? record.updatedAt
        : Date.now()
  };

  await db.lectures.put(nextRecord);
  return nextRecord;
}

/**
 * Retrieves a single lecture notebook by YouTube `videoId`.
 */
export async function getLecture(
  videoId: string
): Promise<LectureRecord | undefined> {
  return db.lectures.get(videoId);
}

/**
 * Deletes a persisted lecture notebook by YouTube `videoId`.
 */
export async function deleteLecture(videoId: string): Promise<void> {
  await db.lectures.delete(videoId);
}

/**
 * Lists all persisted lecture notebooks sorted newest `updatedAt` first.
 */
export async function listLectures(): Promise<LectureRecord[]> {
  return db.lectures.orderBy("updatedAt").reverse().toArray();
}
