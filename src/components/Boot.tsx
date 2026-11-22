"use client";
import { useEffect } from "react";

export default function Boot() {
  useEffect(() => {
    import("@/client/app.js").then(m => m.start());
  }, []);
  return null;
}
