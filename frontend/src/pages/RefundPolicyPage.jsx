import React from "react";
import { Link } from "react-router-dom";
import {
  RefreshCw,
  Zap,
  ShieldCheck,
  Clock,
  AlertCircle,
  Mail,
} from "lucide-react";
import PublicLayout from "../components/common/PublicLayout";
import { COMPLIANCE_INFO } from "../config/compliance";

export default function RefundPolicyPage() {
  return (
    <PublicLayout>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
        {/* Header */}
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs font-semibold text-emerald-300">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refund, Cancellation &amp; Digital Delivery Policy</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
            Refund &amp; Cancellation Policy
          </h1>
          <p className="text-xs text-gray-400">
            Effective Date: {COMPLIANCE_INFO.effectiveDate} • Operated by{" "}
            {COMPLIANCE_INFO.legalEntityName}
          </p>
        </div>

        {/* 1. Digital Delivery Policy */}
        <section className="p-6 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-400" />
            <span>1. Instant Digital Delivery (No Physical Shipping)</span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
            RoseSparke provides purely digital in-app calling credits (&ldquo;Coins&rdquo;). No physical goods are shipped. Once your INR payment is successfully verified by Cashfree Payment Gateway, purchased coins are delivered{" "}
            <strong className="text-white">instantly</strong> to your RoseSparke wallet balance.
          </p>
        </section>

        {/* 2. Cancellation Policy */}
        <section className="p-6 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-cyan-400" />
            <span>2. Order Cancellation Policy</span>
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-gray-300 leading-relaxed">
            <li>
              Because digital coin packs are fulfilled instantaneously upon payment verification, completed coin purchase orders cannot be cancelled once coins have been credited to your account.
            </li>
            <li>
              If you close or abandon the Cashfree payment window before completing payment, no coins are credited and the unpaid order automatically expires with zero cancellation fee.
            </li>
          </ul>
        </section>

        {/* 3. Refund Eligibility */}
        <section className="p-6 rounded-3xl bg-[#0a0b1a] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>3. Refund Eligibility Criteria</span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
            Purchased coins are non-transferable virtual credits for calling and are generally non-refundable once credited and available for use. However, you are eligible for a{" "}
            <strong className="text-white">full refund</strong> in the following verified scenarios:
          </p>
          <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-gray-300 leading-relaxed">
            <li>
              <strong className="text-white">Duplicate Payment:</strong> Your bank, UPI app, or card was charged twice for the same coin recharge order.
            </li>
            <li>
              <strong className="text-white">Failed / Unsettled Payment with Debit:</strong> Funds were debited from your payment account, but the payment failed at the gateway or coins were not credited to your wallet after server reconciliation.
            </li>
            <li>
              <strong className="text-white">Verified Technical Billing Error:</strong> A confirmed platform billing discrepancy verified against RoseSparke&apos;s server-authoritative transaction logs.
            </li>
          </ul>
          <p className="text-xs text-gray-400 leading-relaxed pt-1">
            Note: Promotional/bonus scratch card coins carry no cash value and are not eligible for cash refunds. Accounts permanently banned for violating our{" "}
            <Link to="/terms" className="text-rose-400 underline">
              Community Guidelines
            </Link>{" "}
            forfeit access to unused credits in accordance with our Terms of Service.
          </p>
        </section>

        {/* 4. Refund Timeline */}
        <section className="p-6 rounded-3xl bg-[#0a0b1a] border border-emerald-500/30 space-y-3">
          <h2 className="text-base font-bold text-emerald-300 flex items-center gap-2">
            <Clock className="w-5 h-5 text-emerald-400" />
            <span>4. Refund Processing Timeline (5–7 Business Days)</span>
          </h2>
          <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-gray-300 leading-relaxed">
            <li>
              Refund requests must be submitted within <strong className="text-white">7 days</strong> of the transaction date with your Cashfree Order ID / UPI Reference (UTR) and registered email address.
            </li>
            <li>
              Our billing team verifies requests against Cashfree settlement records within <strong className="text-white">24–48 business hours</strong>.
            </li>
            <li>
              Once approved, refunds are initiated via Cashfree back to your{" "}
              <strong className="text-white">original payment method</strong> (UPI, Debit/Credit Card, or NetBanking) and reflect in your account within{" "}
              <strong className="text-emerald-300">5–7 working days</strong>, depending on your bank&apos;s settlement cycle.
            </li>
          </ul>
        </section>

        {/* 5. Contact for Refunds */}
        <section className="p-6 rounded-3xl bg-white/[0.03] border border-white/10 space-y-3">
          <h2 className="text-base font-bold text-rose-300 flex items-center gap-2">
            <Mail className="w-5 h-5 text-rose-400" />
            <span>How to Request a Refund</span>
          </h2>
          <p className="text-xs sm:text-sm text-gray-300 leading-relaxed">
            Please contact our billing support desk with your registered email, transaction date, amount, and Order ID / UPI UTR:
          </p>
          <div className="text-xs font-mono text-gray-300 bg-black/40 p-4 rounded-2xl border border-white/10 space-y-1">
            <p>
              Support Email:{" "}
              <a
                href={`mailto:${COMPLIANCE_INFO.supportEmail}`}
                className="text-cyan-300 underline"
              >
                {COMPLIANCE_INFO.supportEmail}
              </a>
            </p>
            <p>
              Grievance Desk:{" "}
              <a
                href={`mailto:${COMPLIANCE_INFO.grievanceEmail}`}
                className="text-rose-300 underline"
              >
                {COMPLIANCE_INFO.grievanceEmail}
              </a>
            </p>
            <p>Support Hours: {COMPLIANCE_INFO.supportHours}</p>
          </div>
          <div className="pt-1 flex flex-wrap gap-4 text-xs">
            <Link to="/contact" className="text-cyan-300 hover:underline font-semibold">
              Submit Request via Contact Page &rarr;
            </Link>
            <Link to="/terms" className="text-gray-300 hover:text-white underline font-semibold">
              Terms of Service
            </Link>
            <Link to="/privacy" className="text-gray-300 hover:text-white underline font-semibold">
              Privacy Policy
            </Link>
          </div>
        </section>
      </div>
    </PublicLayout>
  );
}
