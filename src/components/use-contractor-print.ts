"use client";

import { useEffect, useRef } from "react";
import "./contractor-print.css";

/** Read current working values only when printing. Never dispatches or saves. */
export function useContractorPrint() {
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (typeof window === "undefined" || typeof document === "undefined" || typeof window.addEventListener !== "function") return;
        const media = typeof window.matchMedia === "function" ? window.matchMedia("print") : null;
        const mirrors: { field: HTMLElement; text: HTMLElement }[] = [];
        const clear = () => {
            for (const { field, text } of mirrors) { field.removeAttribute("data-contractor-print-mirrored"); text.remove(); }
            mirrors.length = 0;
        };
        const capture = () => {
            clear();
            for (const field of root.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select") ?? []) {
                // Frozen/client documents and non-content pickers are deliberately outside this view.
                if (field.closest("[data-document-reader],[data-proposal-document],dialog,details:not([open])") ||
                    (field instanceof HTMLInputElement && ["hidden", "password", "file", "button", "submit", "reset"].includes(field.type)) ||
                    !field.getClientRects().length || getComputedStyle(field).visibility === "hidden") continue;
                const text = document.createElement("span");
                text.setAttribute("data-contractor-print-value", "");
                text.textContent = field instanceof HTMLSelectElement ? [...field.selectedOptions].map(option => option.textContent).join(", ") :
                    field instanceof HTMLInputElement && ["checkbox", "radio"].includes(field.type) ? (field.checked ? "Selected" : "Not selected") : field.value;
                field.after(text); field.setAttribute("data-contractor-print-mirrored", ""); mirrors.push({ field, text });
            }
        };
        const change = () => { if (media?.matches) capture(); else clear(); };
        media?.addEventListener?.("change", change);
        window.addEventListener("beforeprint", capture); window.addEventListener("afterprint", clear);
        if (media?.matches) capture();
        return () => { clear(); media?.removeEventListener?.("change", change); window.removeEventListener("beforeprint", capture); window.removeEventListener("afterprint", clear); };
    }, []);
    return root;
}
