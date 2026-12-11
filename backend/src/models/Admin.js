import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;

const adminSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      default: "admin",
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      default: "admin",
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
    lastLogin: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

adminSchema.pre("save", async function hashAdminPassword() {
  if (this.isModified("password") && typeof this.password === "string") {
    const trimmed = this.password.trim();
    if (trimmed && !BCRYPT_HASH_REGEX.test(trimmed)) {
      this.password = await bcrypt.hash(trimmed, 12);
    }
  }
});

const stripSensitiveAdminFields = (_doc, ret) => {
  delete ret.password;
  delete ret.tokenVersion;
  return ret;
};

adminSchema.set("toJSON", { virtuals: true, transform: stripSensitiveAdminFields });
adminSchema.set("toObject", { virtuals: true, transform: stripSensitiveAdminFields });

export const Admin = mongoose.model("Admin", adminSchema);
export default Admin;
