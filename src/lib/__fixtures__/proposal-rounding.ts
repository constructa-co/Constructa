// Synthetic refusal cases shared only by tests and the guarded offline fixture.
import { representativeInput } from "./proposal";
export function roundingInput(count:12|55,kind:"gap"|"sign") {
 const input=representativeInput();
 const work=kind==="sign"?count-3:1;
 input.estimate={...input.estimate,prelims_pct:0,overhead_pct:0,risk_pct:0,profit_pct:0,discount_pct:kind==="sign"?50:0,
  estimate_lines:Array.from({length:count},(_,i)=>({id:`line-${i}`,description:`Synthetic item ${i+1}`,quantity:i+1,unit:"m2",line_total:i<work?0.01:1.006,line_type:i<work?"general":"pc_sum",trade_section:"General"}))};
 return input;
}
