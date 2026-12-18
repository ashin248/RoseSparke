import mongoose from "mongoose";
import { setRuntimePlatformConfig } from "../config/runtimePlatformConfig.js";

const coinPackageSchema = new mongoose.Schema(
  {
    id: { type: Number, required: true },
    priceINR: { type: Number, required: true, min: 1 },
    coins: { type: Number, required: true, min: 1 },
    label: { type: String, required: true, trim: true, maxlength: 32 },
    highlight: { type: Boolean, default: false },
  },
  { _id: false }
);

const platformConfigSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: "main",
      index: true,
    },
    audioCoinsPerMinute: {
      type: Number,
      default: null,
    },
    videoCoinsPerMinute: {
      type: Number,
      default: null,
    },
    mobileOnlyMode: {
      type: Boolean,
      default: null,
    },
    screenProtectionEnabled: {
      type: Boolean,
      default: null,
    },
    payoutMinEnabled: {
      type: Boolean,
      default: null,
    },
    payoutMinAmount: {
      type: Number,
      default: null,
    },
    dailyAutoLimitINR: {
      type: Number,
      default: null,
    },
    coinPackages: {
      type: [coinPackageSchema],
      default: undefined,
    },
    updatedBy: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export const PlatformConfig = mongoose.model("PlatformConfig", platformConfigSchema);

export async function loadPlatformConfigCache() {
  const doc = await PlatformConfig.findOne({ key: "main" }).lean();
  setRuntimePlatformConfig(doc || null);
  return doc || null;
}

export async function savePlatformConfig(updates = {}, adminIdentity = "admin") {
  const setFields = {
    updatedBy: String(adminIdentity || "admin"),
  };
  const unsetFields = {};

  const scalarKeys = [
    "audioCoinsPerMinute",
    "videoCoinsPerMinute",
    "mobileOnlyMode",
    "screenProtectionEnabled",
    "payoutMinEnabled",
    "payoutMinAmount",
    "dailyAutoLimitINR",
  ];

  for (const key of scalarKeys) {
    if (updates[key] === undefined) continue;
    if (updates[key] === null) {
      setFields[key] = null;
    } else {
      setFields[key] = updates[key];
    }
  }

  if (updates.coinPackages !== undefined) {
    if (updates.coinPackages === null || (Array.isArray(updates.coinPackages) && updates.coinPackages.length === 0)) {
      unsetFields.coinPackages = 1;
    } else {
      setFields.coinPackages = updates.coinPackages;
    }
  }

  const updateDoc = { $set: setFields };
  if (Object.keys(unsetFields).length > 0) {
    updateDoc.$unset = unsetFields;
  }

  const doc = await PlatformConfig.findOneAndUpdate(
    { key: "main" },
    updateDoc,
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  setRuntimePlatformConfig(doc);
  return doc;
}

export default PlatformConfig;
