import mongoose from "mongoose";

const hostInviteSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      default: "",
    },
    pin: {
      type: String,
      default: null,
      select: false,
    },
    token: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    validity: {
      type: String,
      enum: ["24h", "48h", "7d", "onetime"],
      default: "24h",
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    isUsed: {
      type: Boolean,
      default: false,
      index: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    isRevoked: {
      type: Boolean,
      default: false,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    hiddenFromAdmin: {
      type: Boolean,
      default: false,
      index: true,
    },
    createdHostId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Host",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const stripInvitePinTransform = (_doc, ret) => {
  delete ret.pin;
  return ret;
};

hostInviteSchema.set("toJSON", { transform: stripInvitePinTransform });
hostInviteSchema.set("toObject", { transform: stripInvitePinTransform });

export const HostInvite = mongoose.model("HostInvite", hostInviteSchema);
export default HostInvite;
