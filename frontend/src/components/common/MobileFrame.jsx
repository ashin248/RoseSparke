import React, { createContext, useContext, useState } from "react";

const MobileFrameContext = createContext(null);

export function useMobileFrameContainer() {
  return useContext(MobileFrameContext);
}

/**
 * RoseSparke Canonical Mobile Frame Shell
 *
 * - On mobile viewports (<640px): fills 100% edge-to-edge native viewport.
 * - On tablet/desktop viewports (>=640px): renders a centered 430px mobile frame
 *   with `transform: translateZ(0)` so `position: fixed` modals, sheets, toasts,
 *   and loaders stay strictly contained inside the mobile screen.
 */
export default function MobileFrame({ children }) {
  const [frameElement, setFrameElement] = useState(null);

  return (
    <div className="fixed inset-0 flex w-full flex-col overflow-hidden bg-[#030308] sm:static sm:min-h-screen sm:items-center sm:justify-center sm:p-4">
      <div
        ref={setFrameElement}
        data-mobile-frame="true"
        className="relative flex h-full w-full flex-col overflow-hidden bg-[#070712] sm:h-[880px] sm:max-h-[95vh] sm:max-w-[430px] sm:rounded-3xl sm:border sm:border-white/10 sm:shadow-[0_24px_80px_rgba(0,0,0,0.85)] sm:[transform:translateZ(0)]"
      >
        <MobileFrameContext.Provider value={frameElement}>
          {children}
        </MobileFrameContext.Provider>
      </div>
    </div>
  );
}
