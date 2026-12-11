"use client";
import { useState } from "react";
import BriefClient from "@/app/dashboard/projects/brief/brief-client";

// Client-local stand-ins: no Server Action, request, persistence or successful save.
export default function BriefReviewHost({ scenario }: { scenario: "domestic" | "commercial" }) {
    const [saves, setSaves] = useState(0);
    const [asks, setAsks] = useState(0);
    const commercial = scenario === "commercial";
    const project = {
        id: `synthetic-brief-review-${scenario}`,
        name: commercial ? "TEST DATA commercial fit-out" : "TEST DATA domestic extension",
        client_name: commercial ? "TEST DATA business" : "TEST DATA homeowner",
        site_address: "TEST DATA site — no real address", postcode: "",
        brief_scope: commercial ? "TEST DATA: fit out a commercial unit with partitions, ceilings and finishes." : "TEST DATA: build a small rear extension with foundations, walls and roof.",
        brief_trade_sections: commercial ? ["Drylining & Partitions", "Ceilings", "Painting & Decorating"] : ["Groundworks & Civils", "Masonry / Brickwork / Blockwork", "Roofing"],
        client_type: scenario, potential_value: null, start_date: "2027-01-04",
        lat: null, lng: null, region: "", brief_completed: false,
    };
    return <>
        <p data-brief-fixture-calls>Local refused saves: {saves}; local AI requests: {asks}</p>
        <BriefClient project={project} briefAssistantEnabled={false}
            save={async () => { setSaves(value => value + 1); return { success: false, error: "TEST DATA: save refused. No data was written." }; }}
            ask={async () => { setAsks(value => value + 1); return { ok: false, error: "TEST DATA: AI unavailable." }; }} />
    </>;
}
