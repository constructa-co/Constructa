import { beforeEach, expect, it, vi } from "vitest";
import { orderedClientRows } from "@/lib/client-row-order";
const mock=vi.hoisted(()=>({auth:vi.fn(),capability:vi.fn()}));
vi.mock("@/lib/supabase/auth-utils",()=>({requireAuth:mock.auth}));
vi.mock("@/lib/launch-profile",()=>({requireLaunchCapability:mock.capability}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
import {addMeasurementsToEstimateAction} from "./measure-actions";
beforeEach(()=>vi.clearAllMocks());
function setup(client:boolean,count:number){
    const inserted:Record<string,unknown>[]=[];
    const selections:string[]=[];
    const db={from:(table:string)=>{
        let writing=false;
        const q:Record<string,unknown>={select:(columns:string)=>{if(table==="estimates")selections.push(columns);return q;},eq:()=>q,order:()=>q,limit:()=>q,
            insert:(rows:Record<string,unknown>[])=>{inserted.push(...rows);writing=true;return q;},
            then:(resolve:(v:unknown)=>unknown)=>Promise.resolve(resolve(table==="estimates"?{data:[{id:"e",is_client_boq:client}]}:writing?{data:inserted.map((_,i)=>({id:`new${i}`})),error:null}:{count,error:null}))};return q;
    }};
    mock.auth.mockResolvedValue({user:{id:"owner"},supabase:db});
    return {inserted,selections};
}
for(const count of [12,55]){
    for(const shape of ["legacy","ranked","deleted"]){
        it(`${count} ${shape} client rows: drawing additions remain unranked and cannot precede the existing bill`,async()=>{
            const db=setup(true,shape==="deleted"?count-2:count);
            await addMeasurementsToEstimateAction("project",[{label:"Measured addition",value:7,unit:"m",tradeSection:"Measured"}]);
            expect(db.inserted.map(r=>r.sort_order)).toEqual([null]);
            expect(db.selections).toContain("id, is_client_boq");
            const original=Array.from({length:count},(_,i)=>({id:`old${i}`,sort_order:shape==="legacy"?null:i}));
            const existing=shape==="deleted"?original.filter((_,i)=>i!==1&&i!==3):original;
            const added={...db.inserted[0],id:"new"};
            expect(orderedClientRows([...existing,added]).map(r=>r.id)).toEqual([...existing.map(r=>r.id),"new"]);
        });
    }
    it(`${count} ordinary rows retain their existing count-based drawing order`,async()=>{
        const db=setup(false,count);
        await addMeasurementsToEstimateAction("project",[{label:"A",value:1,unit:"m",tradeSection:"Work"},{label:"B",value:2,unit:"m",tradeSection:"Work"}]);
        expect(db.inserted.map(r=>r.sort_order)).toEqual([count,count+1]);
    });
}
it.each([[2,0,2],[2,-1,0]])("explicit ambiguous ranks with an unranked row preserve the entire loaded array %j",(...ranks)=>{
    const rows=[{id:"u",sort_order:null},...ranks.map((sort_order,i)=>({id:`r${i}`,sort_order}))];
    expect(orderedClientRows(rows).map(r=>r.id)).toEqual(rows.map(r=>r.id));
});
