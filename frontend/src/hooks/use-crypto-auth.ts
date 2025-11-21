import { useContext } from "react"
import { CryptoAuthContext } from "@/context/CryptoAuthContext"

export function useCryptoAuth() {
  const context = useContext(CryptoAuthContext);
  if (context === undefined) {
    throw new Error("useCryptoAuth must be used within a CryptoAuthProvider");
  }
  return context;
}