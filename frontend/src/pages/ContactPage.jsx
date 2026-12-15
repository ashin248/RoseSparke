import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Mail,
  Phone,
  MapPin,
  Clock,
  Scale,
  Send,
  CheckCircle2,
  AlertTriangle,
  User,
  Building2,
} from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { COMPLIANCE_INFO } from "../config/compliance";
import { fetchApi } from "../utils/apiClient";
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
    phone: "",
    topic: CONTACT_TOPICS[0],
    message: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [ticketInfo, setTicketInfo] = useState(null);

  useEffect(() => {
    if (!authUser) return;
    setFormData((prev) => ({
      ...prev,
      name: prev.name || authUser.nickname || authUser.name || "",
      email: prev.email || authUser.email || "",
    }));
  }, [authUser]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanEmail = formData.email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Please enter a valid email address so we can reply to you.");
      return;
    }

    if (!formData.message.trim() || formData.message.trim().length < 10) {
      setErrorMsg("Please write a brief message (at least 10 characters).");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetchApi("/auth/grievance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          complainantName: formData.name.trim(),
          complainantEmail: cleanEmail,
          phone: formData.phone.trim(),
          incidentType: `Contact: ${formData.topic}`,
          reportedUserId: "support-inquiry",
          description: formData.message.trim(),
          declaration: true,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setTicketInfo(data);
      } else {
        setErrorMsg(
          data?.message ||
            `Unable to send your message right now. Please email ${COMPLIANCE_INFO.supportEmail}.`
        );
      }
    } catch {
      setErrorMsg(
        `Unable to reach the server right now. Please email ${COMPLIANCE_INFO.supportEmail}.`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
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
            Have a question about coin recharges, payments, refunds, or account safety? Reach out to our Indian customer care and statutory compliance team below.
          </p>
        </div>

        {/* Contact & Statutory Grievance Info Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Customer Support Card */}
          <div className="p-6 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-4">
            <div className="flex items-center gap-2.5 text-cyan-300 font-bold text-sm">
              <Building2 className="w-5 h-5" />
              <span>Customer Care &amp; Business Details</span>
            </div>

            <div className="space-y-3 text-xs text-gray-300">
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

              {COMPLIANCE_INFO.grievanceOfficer.address && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-gray-400 block text-[11px]">
                      Registered Indian Physical Address
                    </span>
                    <span className="text-gray-200 leading-relaxed">
                      {COMPLIANCE_INFO.grievanceOfficer.address}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Statutory Grievance Officer Card */}
          <div className="p-6 rounded-3xl bg-[#0a0b1a] border border-violet-500/30 space-y-4">
            <div className="flex items-center gap-2.5 text-violet-300 font-bold text-sm">
              <Scale className="w-5 h-5" />
              <span>Grievance Officer (IT Rules 2021)</span>
            </div>

            <div className="space-y-3 text-xs text-gray-300">
              <div className="flex items-start gap-2.5">
                <User className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-gray-400 block text-[11px]">Officer Name</span>
                  <span className="font-semibold text-white">
                    {COMPLIANCE_INFO.grievanceOfficer.name}
                  </span>
                </div>
              </div>

              {COMPLIANCE_INFO.grievanceOfficer.phone && (
                <div className="flex items-start gap-2.5">
                  <Phone className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="text-gray-400 block text-[11px]">Contact Phone</span>
                    <span className="font-mono font-semibold text-white">
                      {COMPLIANCE_INFO.grievanceOfficer.phone}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <span className="text-gray-400 block text-[11px]">Grievance Email</span>
                  <a
                    href={`mailto:${COMPLIANCE_INFO.grievanceOfficer.email}`}
                    className="font-mono font-semibold text-rose-300 hover:underline"
                  >
                    {COMPLIANCE_INFO.grievanceOfficer.email}
                  </a>
                  <span className="text-[11px] text-gray-500 block">
                    CC: {COMPLIANCE_INFO.legalEmail}
                  </span>
                </div>
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/10">
                <span className="text-[11px] text-emerald-300 font-medium">
                  SLA: Ack &le; 24h • Resolution &le; 15 Days
                </span>
                <Link
                  to="/grievance"
                  className="text-xs font-semibold text-rose-400 hover:text-rose-300 underline"
                >
                  File Formal Grievance &rarr;
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Contact Form */}
        {ticketInfo ? (
          <div className="p-8 rounded-3xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-500/40 mx-auto flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-bold text-white">Message Received</h2>
            <div className="inline-block px-4 py-2 rounded-xl bg-black/50 border border-white/10 font-mono text-sm text-emerald-300">
              Reference Ticket: <strong>{ticketInfo.ticketNumber}</strong>
            </div>
            <p className="text-xs sm:text-sm text-gray-300 max-w-lg mx-auto leading-relaxed">
              Thank you for contacting RoseSparke. Our support team will respond within 24 hours during support hours ({COMPLIANCE_INFO.supportHours}).
            </p>
            <button
              type="button"
              onClick={() => {
                setTicketInfo(null);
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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

              <div className="space-y-1.5">
                <label htmlFor="contact-phone" className="text-xs font-medium text-gray-300">
                  Phone Number (Optional)
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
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
              disabled={isSubmitting}
              className="w-full sm:w-auto px-7 py-3 rounded-2xl bg-gradient-to-r from-[#00C2FF] via-[#6366F1] to-[#EC4899] hover:opacity-95 text-white font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-lg"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? "Sending..." : "Submit Inquiry"}</span>
            </button>
          </form>
        )}
      </div>
    </PublicLayout>
  );
}
