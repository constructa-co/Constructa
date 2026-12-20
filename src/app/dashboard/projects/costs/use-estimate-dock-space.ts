"use client";

import { useEffect, useRef } from "react";

/** Reserve the actual total height; no estimate state or disclosure state is changed. */
export function useEstimateDockSpace() {
    const rootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const root = rootRef.current;
        const dock = root?.querySelector<HTMLElement>("[data-running-total]");
        if (!root || !dock) return;
        const measure = () => {
            if (window.matchMedia("screen and (max-width: 540px)").matches) {
                root.style.setProperty("--estimate-dock-height", `${Math.ceil(dock.getBoundingClientRect().height)}px`);
            } else root.style.removeProperty("--estimate-dock-height");
        };
        measure();
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
        observer?.observe(dock);
        window.addEventListener("resize", measure);
        root.addEventListener("toggle", measure, true);
        return () => {
            observer?.disconnect();
            window.removeEventListener("resize", measure);
            root.removeEventListener("toggle", measure, true);
            root.style.removeProperty("--estimate-dock-height");
        };
    }, []);
    return rootRef;
}
