import React, { useEffect, useState } from "react";
import {
  Mail,
  MapPin,
  Clock,
  Send,
  CheckCircle2,
  AlertTriangle,
  Building2,
} from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { COMPLIANCE_INFO } from "../config/compliance";
import { useRoseSparkeStore } from "../context/RoseSparkeStore";

const CONTACT_TOPICS = [
  "Payment / Coin Credit Support",
  "Refund & Billing Inquiry",
  "Account & Login Help",
  "Host Onboarding Inquiry",
  "Safety / Privacy Concern",
  "General Inquiry",
];

export default function ContactPage() {
  const { authUser } = useRoseSparkeStore();
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    topic: CONTACT_TOPICS[0],
    message: "",
  });
  const [errorMsg, setErrorMsg] = useState("");
  const [sentInfo, setSentInfo] = useState(null);

  useEffect(() => {
    if (!authUser) return;
    setFormData((prev) => ({
      ...prev,
      name: prev.name || authUser.nickname || authUser.name || "",
      email: prev.email || authUser.email || "",
    }));
  }, [authUser]);

  const handleSubmit = (e) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanEmail = formData.email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Please enter a valid email address so we can reply to you.");
      return;
    }

    const cleanMessage = formData.message.trim();
    if (!cleanMessage || cleanMessage.length < 10) {
      setErrorMsg("Please write a brief message (at least 10 characters).");
      return;
    }

    const cleanName = formData.name.trim() || "RoseSparke User";
    const subject = `[RoseSparke Support] ${formData.topic}`;
    const body = [
      `Name: ${cleanName}`,
      `Reply Email: ${cleanEmail}`,
      `Topic: ${formData.topic}`,
      "",
      cleanMessage,
    ].join("\n");

    const mailtoHref = `mailto:${COMPLIANCE_INFO.supportEmail}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;

    window.location.href = mailtoHref;
    setSentInfo({ mailtoHref, topic: formData.topic });
  };

  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        {/* Header */}
        <div className="text-center space-y-3 max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-xs font-semibold text-cyan-300">
            <Mail className="w-3.5 h-3.5" />
            <span>Contact &amp; Customer Support</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
            Get in Touch with RoseSparke
          </h1>
          <p className="text-xs sm:text-sm text-gray-400 leading-relaxed">
            Have a question about coin recharges, payments, refunds, or account safety? Reach out to our Indian customer care team below.
          </p>
        </div>

        {/* Customer Support Card */}
        <div className="p-6 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-4">
          <div className="flex items-center gap-2.5 text-cyan-300 font-bold text-sm">
            <Building2 className="w-5 h-5" />
            <span>Customer Care &amp; Business Details</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-gray-300">
            <div className="flex items-start gap-2.5">
              <Mail className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-gray-400 block text-[11px]">Support Email</span>
                <a
                  href={`mailto:${COMPLIANCE_INFO.supportEmail}`}
                  className="font-mono font-semibold text-cyan-300 hover:underline"
                >
                  {COMPLIANCE_INFO.supportEmail}
                </a>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-gray-400 block text-[11px]">Support Hours</span>
                <span className="font-semibold text-white">
                  {COMPLIANCE_INFO.supportHours}
                </span>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
              <div>
                <span className="text-gray-400 block text-[11px]">Legal Entity</span>
                <span className="font-semibold text-white">
                  {COMPLIANCE_INFO.legalEntityName}
                </span>
              </div>
            </div>

            {COMPLIANCE_INFO.companyAddress && (
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-gray-400 block text-[11px]">
                    Registered Indian Physical Address
                  </span>
                  <span className="text-gray-200 leading-relaxed">
                    {COMPLIANCE_INFO.companyAddress}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Contact Form */}
        {sentInfo ? (
          <div className="p-8 rounded-3xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 mx-auto flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold text-white">Email Draft Ready</h2>
            <p className="text-xs sm:text-sm text-gray-300 max-w-lg mx-auto leading-relaxed">
              Your email client should open with a prefilled support message to{" "}
              <a
                href={sentInfo.mailtoHref}
                className="font-mono text-cyan-300 underline"
              >
                {COMPLIANCE_INFO.supportEmail}
              </a>
              . Our support team responds during support hours ({COMPLIANCE_INFO.supportHours}).
            </p>
            <button
              type="button"
              onClick={() => {
                setSentInfo(null);
                setFormData((prev) => ({ ...prev, message: "" }));
              }}
              className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
            >
              Send Another Message
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="p-6 sm:p-8 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-5 shadow-2xl"
          >
            <div className="border-b border-white/10 pb-4">
              <h2 className="text-lg font-bold text-white">Send Us a Message</h2>
              <p className="text-xs text-gray-400 mt-1">
                For payment or refund inquiries, please include your Cashfree Order ID or payment date in your message.
              </p>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="contact-name" className="text-xs font-medium text-gray-300">
                  Full Name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Your name"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="contact-email" className="text-xs font-medium text-gray-300">
                  Email Address <span className="text-rose-400">*</span>
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="you@example.com"
                  className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="contact-topic" className="text-xs font-medium text-gray-300">
                Inquiry Topic
              </label>
              <select
                id="contact-topic"
                value={formData.topic}
                onChange={(e) => setFormData({ ...formData, topic: e.target.value })}
                className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-500"
              >
                {CONTACT_TOPICS.map((topic) => (
                  <option key={topic} value={topic} className="bg-[#0c0c1d] text-white">
                    {topic}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="contact-message" className="text-xs font-medium text-gray-300">
                Message <span className="text-rose-400">*</span>
              </label>
              <textarea
                id="contact-message"
                required
                rows={4}
                value={formData.message}
                onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                placeholder="Describe your question, Order ID, or issue..."
                className="w-full px-4 py-2.5 rounded-xl bg-black/40 border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-500 resize-none"
              />
            </div>

            <button
              type="submit"
              className="w-full sm:w-auto px-7 py-3 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <Send className="w-4 h-4" />
              <span>Compose Support Email</span>
            </button>
          </form>
        )}
      </div>
    </PublicLayout>
  );
}
