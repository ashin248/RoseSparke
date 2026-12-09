/**
 * Idempotent Migration Script: User Privacy Avatar & Random 6-Digit User ID Backfill
 *
 * Safely updates existing client user records so that:
 * 1. Every client user's `avatar` is set to the RoseSparke website logo (`/rosesparke.logoMain.png`),
 *    removing any legacy Gmail/Google profile photo URLs.
 * 2. Every user without a valid random 6-digit `userCode` (`RSU-XXXXXX`) receives a unique one.
 * 3. Every user's `nicknameLower` index field is synchronized with their trimmed `nickname`.
 *
 * Re-running this script on an already-migrated database performs zero writes (100% idempotent).
 *
 * Usage:
 *   node src/scripts/migrateUsersPrivacyAndIds.js
 *   node src/scripts/migrateUsersPrivacyAndIds.js --dry-run
 */

import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { User } from "../models/User.js";
import {
  DEFAULT_CLIENT_AVATAR,
  USER_CODE_REGEX,
} from "../utils/validationHelper.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function assignUniqueCodeUpdate(userId, basePatch, maxRetries = 8) {
  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    const candidateCode = await User.generateUniqueUserCode();
    try {
      await User.updateOne(
        { _id: userId },
        { $set: { ...basePatch, userCode: candidateCode } }
      );
      return candidateCode;
    } catch (err) {
      const isCodeDup =
        err?.code === 11000 &&
        (err?.keyPattern?.userCode || String(err?.message || "").includes("userCode"));
      if (isCodeDup && attempt < maxRetries - 1) {
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Failed to assign unique userCode for user ${userId} after retries.`);
}

export async function runUserPrivacyAndIdMigration({
  dryRun = false,
  logger = console,
} = {}) {
  const summary = {
    scanned: 0,
    updated: 0,
    skipped: 0,
    avatarsUpdated: 0,
    userCodesAssigned: 0,
    nicknameLowerSynced: 0,
    dryRun: Boolean(dryRun),
  };

  // Query all users via cursor to stay memory-safe on large collections
  const cursor = User.collection.find(
    {},
    {
      projection: {
        _id: 1,
        role: 1,
        avatar: 1,
        userCode: 1,
        nickname: 1,
        nicknameLower: 1,
      },
    }
  );

  for await (const doc of cursor) {
    summary.scanned += 1;

    const patch = {};
    let needsCode = false;

    const isClient = doc.role !== "admin";
    if (isClient && doc.avatar !== DEFAULT_CLIENT_AVATAR) {
      patch.avatar = DEFAULT_CLIENT_AVATAR;
      summary.avatarsUpdated += 1;
    }

    const normalizedCode =
      typeof doc.userCode === "string" ? doc.userCode.trim().toUpperCase() : "";
    if (!normalizedCode || !USER_CODE_REGEX.test(normalizedCode)) {
      needsCode = true;
      summary.userCodesAssigned += 1;
    } else if (doc.userCode !== normalizedCode) {
      patch.userCode = normalizedCode;
    }

    if (typeof doc.nickname === "string" && doc.nickname.trim()) {
      const expectedLower = doc.nickname.trim().toLowerCase();
      if (doc.nicknameLower !== expectedLower) {
        patch.nicknameLower = expectedLower;
        summary.nicknameLowerSynced += 1;
      }
    }

    const hasUpdates = needsCode || Object.keys(patch).length > 0;
    if (!hasUpdates) {
      summary.skipped += 1;
      continue;
    }

    summary.updated += 1;

    if (!dryRun) {
      if (needsCode) {
        await assignUniqueCodeUpdate(doc._id, patch);
      } else {
        await User.updateOne({ _id: doc._id }, { $set: patch });
      }
    }
  }

  logger?.log?.(
    `[User Privacy & ID Migration${dryRun ? " (DRY RUN)" : ""}] ` +
      `Scanned: ${summary.scanned} | Updated: ${summary.updated} | Skipped: ${summary.skipped} | ` +
      `Avatars Reset: ${summary.avatarsUpdated} | User IDs Assigned: ${summary.userCodesAssigned} | ` +
      `Nickname Index Synced: ${summary.nicknameLowerSynced}`
  );

  return summary;
}

const isDirectCliExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectCliExecution) {
  dotenv.config({ path: path.resolve(__dirname, "../../.env") });
  const dryRun = process.argv.includes("--dry-run");
  const mongoUri =
    process.env.MONGO_URI || "mongodb://127.0.0.1:27017/rosesparke_db";

  mongoose
    .connect(mongoUri)
    .then(async () => {
      await runUserPrivacyAndIdMigration({ dryRun });
    })
    .catch((err) => {
      console.error("[Migration Error]:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect().catch(() => {});
    });
}

export default runUserPrivacyAndIdMigration;
