import { createContext, useContext } from "react";

export const HostWorkspaceContext = createContext(null);

export function useHostWorkspace() {
  const ctx = useContext(HostWorkspaceContext);
  if (!ctx) {
    throw new Error("useHostWorkspace must be used within <HostWorkspaceLayout>");
  }
  return ctx;
}

export default useHostWorkspace;
