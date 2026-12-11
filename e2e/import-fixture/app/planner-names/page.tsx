// TEST ONLY: synthetic saved programme, no account or persistence proof.
import { notFound } from "next/navigation";
import ClientSchedulePage from "@/app/dashboard/projects/schedule/client-page";
export const dynamic="force-dynamic";
export default async function PlannerNames(props:{searchParams:Promise<{scenario?:string}>}) {
    if(process.env.CONSTRUCTA_IMPORT_FIXTURE!=="1") notFound();
    const commercial=(await props.searchParams).scenario==="commercial";
    const phases=Array.from({length:commercial?16:6},(_,i)=>({name:`Shared long activity prefix - distinct stage ${i+1}`,startOffset:i*7,calculatedDays:5,manualDays:5,manhours:40}));
    const lines=Array.from({length:commercial?55:12},()=>({trade_section:"Sample",quantity:1,estimate_line_components:[{component_type:"labour",total_manhours:1}]}));
    const id=commercial?"sample-commercial-names":"sample-domestic-names";
    return <main className="min-h-screen bg-slate-950 text-slate-100 p-3 sm:p-8"><p>TEST DATA — no account, save or publication tested.</p><ClientSchedulePage project={{id,name:"Sample programme",start_date:"2027-01-04",programme_phases:phases}} projectId={id} plannerDraftViewerScope="offline" estimate={{id:"sample-estimate",version_name:"Sample",estimate_lines:lines}}/></main>;
}
